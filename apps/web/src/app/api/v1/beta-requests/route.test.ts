import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@frameselect/core";

const mocks = vi.hoisted(() => ({ sendEmail: vi.fn(), verifyTurnstile: vi.fn(), counts: new Map<string, number>() }));
vi.mock("@/lib/email", async () => ({ ...(await import("../../../../lib/email")), sendEmail: mocks.sendEmail }));
vi.mock("@/lib/client-session", () => ({ requestIp: (request: Request) => request.headers.get("cf-connecting-ip") ?? "0.0.0.0" }));
vi.mock("@/lib/redis", () => ({
  fixedWindowLimit: async (key: string, limit: number) => {
    const count = (mocks.counts.get(key) ?? 0) + 1;
    mocks.counts.set(key, count);
    return { allowed: count <= limit, count, remaining: Math.max(0, limit - count), retryAfter: 60 };
  },
}));
vi.mock("@/lib/turnstile", () => ({ verifyTurnstile: mocks.verifyTurnstile }));
vi.mock("@/lib/api", async () => await import("../../../../lib/api"));
import { POST } from "./route";

const valid = { name: "Rina", studio: "Studio Senja", email: "rina@example.com", monthlyGalleries: 12, workflow: "Lewat Drive", turnstileToken: "solved" };
const send = (body: unknown, ip = "203.0.113.1") =>
  POST(new Request("http://localhost/api/v1/beta-requests", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.counts.clear();
  vi.stubEnv("IP_HASH_SECRET", "test-ip-hash-secret-test-ip-hash-secret");
  vi.stubEnv("BETA_INBOX_EMAIL", "ops@example.com");
  mocks.sendEmail.mockResolvedValue(undefined);
  mocks.verifyTurnstile.mockImplementation(async (token?: string) => {
    if (!token) throw new AppError("TURNSTILE_REQUIRED", "Selesaikan verifikasi keamanan", 403);
  });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("POST /beta-requests (security review M5)", () => {
  it("HTML-escapes every interpolated field in the operator e-mail", async () => {
    const response = await send({ ...valid, name: '<a href="https://evil.example">Klik</a>', studio: "<b>Studio</b>", workflow: "<img src=x onerror=alert(1)>" });
    expect(response.status).toBe(202);
    const html = String(mocks.sendEmail.mock.calls[0]?.[0]?.html);
    expect(html).not.toMatch(/<a |<b>|<img/);
    expect(html).toContain("&lt;a href=&quot;https://evil.example&quot;&gt;Klik&lt;/a&gt;");
    expect(html).not.toContain("solved");
  });

  it("requires Turnstile before sending anything", async () => {
    const response = await send({ ...valid, turnstileToken: undefined });
    expect(response.status).toBe(403);
    expect(mocks.verifyTurnstile).toHaveBeenCalledWith(undefined, "203.0.113.1");
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("rate-limits per IP (5 per hour) and does not mail once limited", async () => {
    for (let i = 0; i < 5; i += 1) expect((await send(valid)).status).toBe(202);
    const limited = await send(valid);
    expect(limited.status).toBe(429);
    expect((await limited.json()).error.code).toBe("RATE_LIMITED");
    expect(mocks.sendEmail).toHaveBeenCalledTimes(5);
    expect((await send(valid, "203.0.113.2")).status).toBe(202);
  });

  it("rejects an oversized body with 413", async () => {
    const response = await send({ ...valid, workflow: "x".repeat(200 * 1024) });
    expect(response.status).toBe(413);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });
});
