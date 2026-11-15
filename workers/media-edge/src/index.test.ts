import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signMediaCookie } from "../../../packages/core/src/index";
import worker from "./index";

const secret = "test-media-secret-only";
const origin = "https://app.example.com";
const key = "tenant/tenant-a/gallery/gallery-a/photo-a/checksum/grid.webp";
const privateCache = "private, max-age=31536000, immutable";
const publicCache = "public, max-age=31536000, immutable";
const now = 1_800_000_000;
const get = vi.fn();
const match = vi.fn();
const put = vi.fn();
let pending: Promise<unknown>[];
const env = { MEDIA_BUCKET: { get } as unknown as R2Bucket, MEDIA_COOKIE_SECRET: secret, ALLOWED_ORIGIN: origin };
const context = { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); }, passThroughOnException: vi.fn(), props: {} } satisfies ExecutionContext;
function cookie(payload: unknown = { galleryId: "gallery-a", expiresAt: now + 60 }) {
  return signMediaCookie(payload as Parameters<typeof signMediaCookie>[0], secret);
}
async function fetchMedia(options: { path?: string; method?: string; cookie?: string | null; origin?: string } = {}) {
  const headers = new Headers();
  if (options.cookie !== null) headers.set("Cookie", `other=value; fs_media_auth=${options.cookie ?? cookie()}; another=value`);
  if (options.origin) headers.set("Origin", options.origin);
  const response = await worker.fetch(new Request(`https://media.example.com/${options.path ?? key}`, { method: options.method ?? "GET", headers }), env, context);
  await Promise.all(pending);
  return response;
}
function expectPrivate(response: Response) {
  expect(response.headers.get("Cache-Control")).toBe(privateCache);
  expect(response.headers.get("Content-Type")).toBe("image/webp");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-site");
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  expect(response.headers.get("Vary")).toBe("Origin");
  expect(response.headers.get("ETag")).toBe('"test-etag"');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now * 1000);
  pending = [];
  get.mockReset().mockImplementation(async () => ({ body: new Response("webp-bytes").body, httpEtag: '"test-etag"' }));
  match.mockReset().mockResolvedValue(undefined);
  // Model the Cache API rule that private responses cannot be stored.
  put.mockReset().mockImplementation(async (_request: Request, response: Response) => {
    if (response.headers.get("Cache-Control")?.includes("private")) throw new Error("private cache entry");
  });
  vi.stubGlobal("caches", { default: { match, put } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("private media Worker", () => {
  it("serves health without authentication or storage", async () => {
    const response = await fetchMedia({ path: "health", cookie: null });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(get).not.toHaveBeenCalled();
    expect(match).not.toHaveBeenCalled();
  });
  it("rejects POST", async () => { expect((await fetchMedia({ method: "POST" })).status).toBe(405); });
  it.each(["other/photo.webp", "tenant//gallery/gallery-a/photo/checksum/grid.webp", "tenant/t/gallery/gallery-a", "tenant/t/gallery/gallery-a/photo/checksum/original.jpg", "tenant/t/gallery/gallery-a/photo/checksum/grid.webp/extra", "tenant/t/gallery/gallery-a/photo/%2F/grid.webp"])("rejects non-derivative key %s", async path => {
    expect((await fetchMedia({ path })).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });
  it.each([
    ["missing", null],
    ["wrong signature", () => signMediaCookie({ galleryId: "gallery-a", expiresAt: now + 60 }, "wrong-secret")],
    ["expired", () => cookie({ galleryId: "gallery-a", expiresAt: now - 1 })],
    ["expiry boundary", () => cookie({ galleryId: "gallery-a", expiresAt: now })],
    ["wrong gallery", () => cookie({ galleryId: "gallery-b", expiresAt: now + 60 })],
    ["missing expiry", () => cookie({ galleryId: "gallery-a" })],
    ["string expiry", () => cookie({ galleryId: "gallery-a", expiresAt: String(now + 60) })],
    ["extra cookie segment", () => `${cookie()}.extra`],
  ] as const)("rejects %s cookie before cache access", async (_name, value) => {
    const response = await fetchMedia({ cookie: value === null ? null : value() });
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(match).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
  it.each(["thumb", "grid", "preview"])("accepts the %s derivative variant", async variant => {
    expect((await fetchMedia({ path: key.replace("grid.webp", `${variant}.webp`) })).status).toBe(200);
  });
  it("rejects a bad Origin before cache access", async () => {
    match.mockResolvedValue(new Response("cached-webp"));
    expect((await fetchMedia({ origin: "https://evil.example" })).status).toBe(403);
    expect(match).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
  it("accepts the real core signer and returns private GET headers", async () => {
    const response = await fetchMedia({ origin });
    expect(response.status).toBe(200);
    expectPrivate(response);
    expect(await response.text()).toBe("webp-bytes");
    expect(get).toHaveBeenCalledWith(key);
    expect(put).toHaveBeenCalledOnce();
    const [cacheKey, stored] = put.mock.calls[0]! as [Request, Response];
    expect(cacheKey.method).toBe("GET");
    expect(stored.headers.get("Cache-Control")).toBe(publicCache);
    expect(await stored.text()).toBe("webp-bytes");
  });
  it("rejects a one-byte signature tamper", async () => {
    const signed = cookie();
    const separator = signed.indexOf(".") + 1;
    const tampered = signed.slice(0, separator) + (signed[separator] === "A" ? "B" : "A") + signed.slice(separator + 1);
    expect((await fetchMedia({ cookie: tampered })).status).toBe(401);
    expect(match).not.toHaveBeenCalled();
  });
  it("returns HEAD without a body or poisoning GET cache", async () => {
    const response = await fetchMedia({ method: "HEAD" });
    expect(response.status).toBe(200);
    expectPrivate(response);
    expect(await response.text()).toBe("");
    expect(put).not.toHaveBeenCalled();
  });
  it.each(["GET", "HEAD"])("returns private headers on cached %s", async method => {
    const cached = new Response("cached-webp", { headers: { "Cache-Control": publicCache, ETag: '"test-etag"', "Access-Control-Allow-Origin": "https://old.example" } });
    match.mockResolvedValue(cached);
    const response = await fetchMedia({ method });
    expect(response.status).toBe(200);
    expectPrivate(response);
    expect(await response.text()).toBe(method === "HEAD" ? "" : "cached-webp");
    expect(cached.headers.get("Cache-Control")).toBe(publicCache);
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });
  it("does not expose a cached object without authentication", async () => {
    match.mockResolvedValue(new Response("cached-webp"));
    expect((await fetchMedia({ cookie: null })).status).toBe(401);
    expect(match).not.toHaveBeenCalled();
  });
  it("returns 404 for missing R2 object", async () => {
    get.mockResolvedValue(null);
    expect((await fetchMedia()).status).toBe(404);
    expect(put).not.toHaveBeenCalled();
  });
  it("returns 400 for malformed percent encoding", async () => {
    expect((await fetchMedia({ path: "%E0%A4%A" })).status).toBe(400);
    expect(match).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});
