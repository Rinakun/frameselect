import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@frameselect/core";
import { galleryEvents } from "@frameselect/db/schema";

// In-memory stand-in for ioredis that counts how many clients (= TCP connections) get created.
const mocks = vi.hoisted(() => {
  const store = new Map<string, { value: string; ttl: number }>();
  class FakeRedis {
    static instances = 0;
    constructor() { FakeRedis.instances += 1; }
    async get(key: string) { return store.get(key)?.value ?? null; }
    async mget(...keys: string[]) { return keys.map((key) => store.get(key)?.value ?? null); }
    async del(key: string) { return store.delete(key) ? 1 : 0; }
    async set(key: string, value: string, _ex: "EX", seconds: number, nx?: "NX") {
      if (nx && store.has(key)) return null;
      store.set(key, { value, ttl: seconds });
      return "OK";
    }
    // Mirrors FIXED_WINDOW_SCRIPT: INCR, and set the TTL when the key has none.
    async eval(_script: string, _keys: number, key: string, windowSeconds: number) {
      const entry = store.get(key) ?? { value: "0", ttl: -1 };
      entry.value = String(Number(entry.value) + 1);
      if (entry.ttl < 0) entry.ttl = windowSeconds;
      store.set(key, entry);
      return [Number(entry.value), entry.ttl];
    }
  }
  return { store, FakeRedis, withTenant: vi.fn(), verifyTurnstile: vi.fn(), verifySecret: vi.fn(), setClientCookies: vi.fn() };
});
vi.mock("ioredis", () => ({ default: mocks.FakeRedis }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.withTenant }));
vi.mock("@frameselect/core", async (importOriginal) => ({ ...(await importOriginal<typeof import("@frameselect/core")>()), verifySecret: mocks.verifySecret }));
vi.mock("@/lib/client-session", () => ({
  getPublicScope: async () => ({ galleryId: GALLERY_ID, tenantId: "tenant" }),
  requestIp: (request: Request) => request.headers.get("cf-connecting-ip") ?? "0.0.0.0",
  setClientCookies: mocks.setClientCookies,
}));
vi.mock("@/lib/turnstile", () => ({ verifyTurnstile: mocks.verifyTurnstile }));
vi.mock("@/lib/redis", async () => await import("../../../../../../../lib/redis"));
vi.mock("@/lib/api", async () => await import("../../../../../../../lib/api"));
import { POST } from "./route";

const GALLERY_ID = "3c9a7d1e-2b4f-4a6c-8d0e-1f2a3b4c5d6e";
const events: { type: string; metadata: unknown }[] = [];

function attempt(ip: string, options: { pin?: string; turnstileToken?: string } = {}) {
  return POST(
    new Request("http://localhost/api/v1/public/galleries/tok/verify-pin", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip },
      body: JSON.stringify({ pin: options.pin ?? "000000", turnstileToken: options.turnstileToken }),
    }),
    { params: Promise.resolve({ token: "tok" }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.store.clear();
  mocks.FakeRedis.instances = 0;
  delete (globalThis as { frameselectRedis?: unknown }).frameselectRedis;
  events.length = 0;
  vi.stubEnv("REDIS_URL", "redis://fake:6379");
  vi.stubEnv("IP_HASH_SECRET", "test-ip-hash-secret-test-ip-hash-secret");
  const gallery = { id: GALLERY_ID, status: "OPEN", lockedAt: null, pinHash: "hash", revision: 1 };
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [gallery] }) }) }),
    insert: (table: unknown) => ({ values: async (values: { type: string; metadata: unknown }) => { if (table === galleryEvents) events.push(values); } }),
  };
  mocks.withTenant.mockImplementation(async (_tenant: string, operation: (t: typeof tx) => unknown) => operation(tx));
  mocks.verifySecret.mockImplementation(async (_hash: string, pin: string) => pin === "123456");
  // Same contract as the real helper: a missing token is TURNSTILE_REQUIRED.
  mocks.verifyTurnstile.mockImplementation(async (token?: string) => {
    if (!token) throw new AppError("TURNSTILE_REQUIRED", "Selesaikan verifikasi keamanan", 403);
  });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("verify-pin Redis connections (security review H2)", () => {
  it("reuses one Redis client for every PIN attempt in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (let i = 0; i < 40; i += 1) await attempt(`203.0.113.${i}`, { turnstileToken: "solved" });
    expect((await attempt("198.51.100.1", { pin: "123456", turnstileToken: "solved" })).status).toBe(429);
    expect(mocks.FakeRedis.instances).toBe(1);
  });
});

describe("verify-pin brute-force controls (security review M2)", () => {
  it("requires Turnstile from the 11th attempt on a gallery even when every attempt comes from a new IP", async () => {
    for (let i = 0; i < 10; i += 1) {
      const response = await attempt(`203.0.113.${i}`);
      expect(response.status).toBe(401);
      if (i === 9) expect((await response.json()).error.details.turnstileRequired).toBe(true);
    }
    expect(mocks.verifyTurnstile).not.toHaveBeenCalled();
    const fresh = await attempt("198.51.100.7");
    expect(fresh.status).toBe(403);
    expect((await fresh.json()).error.code).toBe("TURNSTILE_REQUIRED");
    // Requests without a solved challenge are rejected before they count, so they cannot lock the client out.
    expect(mocks.store.get(`pin-gallery:${GALLERY_ID}`)?.value).toBe("10");
    expect((await attempt("198.51.100.7", { turnstileToken: "solved" })).status).toBe(401);
  });

  it("caps a gallery at 30 attempts per window across all IPs", async () => {
    for (let i = 0; i < 30; i += 1) expect((await attempt(`203.0.113.${i}`, { turnstileToken: "solved" })).status).toBe(401);
    const blocked = await attempt("198.51.100.9", { pin: "123456", turnstileToken: "solved" });
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("PIN_RATE_LIMITED");
  });

  it("records PIN_BRUTE_FORCE_SUSPECTED once per window", async () => {
    for (let i = 0; i < 25; i += 1) await attempt(`203.0.113.${i}`, { turnstileToken: "solved" });
    const alerts = events.filter((event) => event.type === "PIN_BRUTE_FORCE_SUSPECTED");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.metadata).toEqual({ attempts: 10, windowSeconds: 900 });
  });

  it("keeps the per-IP limits: Turnstile from the 4th attempt, 429 after the 5th", async () => {
    for (let i = 0; i < 3; i += 1) expect((await attempt("203.0.113.50")).status).toBe(401);
    expect((await attempt("203.0.113.50")).status).toBe(403);
    expect((await attempt("203.0.113.50", { turnstileToken: "solved" })).status).toBe(401);
    expect((await attempt("203.0.113.50", { turnstileToken: "solved" })).status).toBe(401);
    expect((await attempt("203.0.113.50", { turnstileToken: "solved" })).status).toBe(429);
  });

  it("opens the gallery with the correct PIN below the thresholds", async () => {
    const response = await attempt("203.0.113.60", { pin: "123456" });
    expect(response.status).toBe(200);
    expect(mocks.setClientCookies).toHaveBeenCalledWith(expect.objectContaining({ galleryId: GALLERY_ID }));
    expect(events.map((event) => event.type)).toEqual(["PIN_VERIFIED"]);
  });
});
