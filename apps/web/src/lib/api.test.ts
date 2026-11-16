import { afterEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { DrizzleQueryError } from "drizzle-orm";
import { apiError, MAX_BODY_BYTES, withApi } from "./api";

const GALLERY_ID = "6f1c2a4e-8b3d-4c5e-9f60-718293a4b5c6";
type Context = { params: Promise<{ id: string }> };

afterEach(() => { vi.restoreAllMocks(); });

function echoRoute() {
  const handler = vi.fn(async (_requestId: string, request: Request) => NextResponse.json({ received: (await request.json()) as unknown }));
  return { handler, route: withApi<[Request, Context?]>(handler) };
}

describe("withApi body limit", () => {
  it("rejects a declared Content-Length above the limit before the handler runs", async () => {
    const { handler, route } = echoRoute();
    const response = await route(new Request("http://localhost/api/v1/beta-requests", { method: "POST", headers: { "content-length": String(MAX_BODY_BYTES + 1) }, body: "{}" }));
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("PAYLOAD_TOO_LARGE");
    expect(handler).not.toHaveBeenCalled();
  });

  it("stops reading a streamed body without Content-Length once it passes the limit", async () => {
    const { handler, route } = echoRoute();
    let pulled = 0;
    const chunk = new Uint8Array(16 * 1024).fill(32);
    const body = new ReadableStream<Uint8Array>({ pull(controller) { pulled += 1; controller.enqueue(chunk); } }); // endless
    const response = await route(new Request("http://localhost/api/v1/beta-requests", { method: "POST", body, duplex: "half" } as RequestInit));
    expect(response.status).toBe(413);
    expect(handler).not.toHaveBeenCalled();
    expect(pulled * chunk.byteLength).toBeLessThanOrEqual(MAX_BODY_BYTES + 2 * chunk.byteLength);
  });

  it("passes a normal JSON body through unchanged", async () => {
    const { route } = echoRoute();
    const response = await route(new Request("http://localhost/api/v1/beta-requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Studio Ü" }) }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: { name: "Studio Ü" } });
  });
});

describe("withApi route id validation", () => {
  it("answers 404 for a non-UUID id instead of reaching the database", async () => {
    const { handler, route } = echoRoute();
    const response = await route(new Request("http://localhost/api/v1/galleries/not-a-uuid", { method: "PATCH", body: "{}" }), { params: Promise.resolve({ id: "not-a-uuid" }) });
    expect(response.status).toBe(404);
    expect(handler).not.toHaveBeenCalled();
  });

  it("lets a UUID id through", async () => {
    const { route } = echoRoute();
    const response = await route(new Request(`http://localhost/api/v1/galleries/${GALLERY_ID}`, { method: "PATCH", body: "{}" }), { params: Promise.resolve({ id: GALLERY_ID }) });
    expect(response.status).toBe(200);
  });
});

describe("apiError logging (security review L1)", () => {
  it("never logs the query text or bound parameters of a failed Drizzle query", async () => {
    const logged: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: unknown) => void logged.push(String(line)));
    const cause = Object.assign(new Error('invalid input syntax for type uuid: "x"'), { code: "22P02", severity: "ERROR" });
    const error = new DrizzleQueryError('update "galleries" set "client_email" = $1, "pin_hash" = $2', ["bride@example.com", "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA"], cause);
    const response = apiError(error, "request");
    const line = logged.join("\n");
    expect(response.status).toBe(500);
    expect((await response.json()).error.message).toBe("Terjadi gangguan pada server.");
    expect(line).toContain("22P02");
    expect(line).not.toContain("Failed query");
    expect(line).not.toContain("$argon2id$");
    expect(line).not.toContain("bride@example.com");
  });
});
