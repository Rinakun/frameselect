import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@frameselect/db", () => ({ db: { execute: vi.fn(async () => undefined) } }));
vi.mock("@/lib/redis", () => ({ getRedis: () => ({ ping: async () => "PONG" }) }));
import { GET } from "./route";

const call = (authorization?: string) => GET(new Request("http://localhost/health/dependencies", { headers: authorization ? { authorization } : {} }));

beforeEach(() => { vi.stubEnv("HEALTH_TOKEN", ""); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("/health/dependencies (security review H2)", () => {
  it("fails closed in production when HEALTH_TOKEN is not configured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await call()).status).toBe(404);
    expect((await call("Bearer ")).status).toBe(404);
  });

  it("rejects a missing or wrong token and accepts the right one", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("HEALTH_TOKEN", "health-token-value");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    const response = await call("Bearer health-token-value");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", checks: { database: "ok", redis: "ok" } });
  });

  it("stays open without a token outside production for local development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect((await call()).status).toBe(200);
  });
});
