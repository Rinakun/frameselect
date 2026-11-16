import { createVerify, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "./errors";
import {
  classifyDriveResponse,
  createServiceAccountAssertion,
  DRIVE_READONLY_SCOPE,
  driveFetch,
  driveNotSharedMessage,
  GOOGLE_TOKEN_URL,
  getDriveAuth,
  loadServiceAccountFromEnv,
  parseRetryAfter,
  parseServiceAccountJson,
  resetDriveAuthCache,
  ServiceAccountTokenProvider,
  type DriveAuth,
} from "./google-drive";

// Throwaway key generated per test run; never a real credential.
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const keyJson = JSON.stringify({ type: "service_account", client_email: "importer@test-project.iam.gserviceaccount.com", private_key: privateKey, private_key_id: "kid-123" });
const credentials = parseServiceAccountJson(keyJson, "test");
const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
const tempDir = mkdtempSync(join(tmpdir(), "frameselect-sa-"));
afterAll(() => rmSync(tempDir, { recursive: true, force: true }));
afterEach(() => resetDriveAuthCache());

const tokenResponse = (token: string, expiresIn = 3600) => new Response(JSON.stringify({ access_token: token, expires_in: expiresIn, token_type: "Bearer" }), { status: 200, headers: { "Content-Type": "application/json" } });
const jsonError = (status: number, reason: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { code: status, message: "x", errors: [{ reason }] } }), { status, headers: { "Content-Type": "application/json", ...headers } });

describe("Drive authentication environment", () => {
  it.each([undefined, "development-key"])("requires a service account in production even with API key %s", apiKey => {
    expect(() => getDriveAuth({ NODE_ENV: "production", GOOGLE_DRIVE_API_KEY: apiKey })).toThrow(/Service account.*GOOGLE_SERVICE_ACCOUNT_KEY_B64/);
  });

  it("keeps the API key fallback for development", () => {
    expect(getDriveAuth({ NODE_ENV: "development", GOOGLE_DRIVE_API_KEY: "development-key" })).toEqual({ kind: "api_key", apiKey: "development-key" });
  });

  it("prefers service-account credentials in production", () => {
    const auth = getDriveAuth({ NODE_ENV: "production", GOOGLE_DRIVE_API_KEY: "ignored", GOOGLE_SERVICE_ACCOUNT_KEY_B64: Buffer.from(keyJson).toString("base64") });
    expect(auth?.kind).toBe("service_account");
  });

  it("never recommends public sharing in production", () => {
    expect(driveNotSharedMessage(null, { NODE_ENV: "production" })).toContain("Hubungi operator");
    expect(driveNotSharedMessage(null, { NODE_ENV: "production" })).not.toContain("Anyone with the link");
    expect(driveNotSharedMessage(credentials.clientEmail, { NODE_ENV: "production" })).toContain(credentials.clientEmail);
  });
});

describe("service account JWT", () => {
  it("builds an RS256 assertion that verifies with the public key", () => {
    const jwt = createServiceAccountAssertion(credentials, { nowSeconds: 1_700_000_000 });
    const [header, payload, signature] = jwt.split(".");
    expect(decode(header!)).toEqual({ alg: "RS256", typ: "JWT", kid: "kid-123" });
    expect(decode(payload!)).toEqual({
      iss: "importer@test-project.iam.gserviceaccount.com",
      scope: DRIVE_READONLY_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    const valid = createVerify("RSA-SHA256").update(`${header}.${payload}`).verify(publicKey, Buffer.from(signature!, "base64url"));
    expect(valid).toBe(true);
  });

  it("rejects malformed key JSON without echoing its contents", () => {
    expect(() => parseServiceAccountJson("not json SECRET", "GOOGLE_SERVICE_ACCOUNT_KEY_B64")).toThrow(/bukan JSON/);
    try { parseServiceAccountJson(JSON.stringify({ type: "authorized_user", private_key: "SECRET" }), "X"); } catch (error) {
      expect(String(error)).not.toContain("SECRET");
    }
  });
});

describe("loadServiceAccountFromEnv", () => {
  const file = join(tempDir, "key.json");
  writeFileSync(file, keyJson);

  it("returns null when nothing is configured", () => {
    expect(loadServiceAccountFromEnv({})).toBeNull();
  });

  it("reads the key file path", () => {
    expect(loadServiceAccountFromEnv({ GOOGLE_SERVICE_ACCOUNT_KEY_FILE: file })?.clientEmail).toBe("importer@test-project.iam.gserviceaccount.com");
  });

  it("reads base64 and prefers it over the file", () => {
    const other = JSON.stringify({ ...JSON.parse(keyJson), client_email: "b64@test.iam.gserviceaccount.com" });
    const env = { GOOGLE_SERVICE_ACCOUNT_KEY_B64: Buffer.from(other).toString("base64"), GOOGLE_SERVICE_ACCOUNT_KEY_FILE: file };
    expect(loadServiceAccountFromEnv(env)?.clientEmail).toBe("b64@test.iam.gserviceaccount.com");
  });

  it("fails clearly for an unreadable file", () => {
    expect(() => loadServiceAccountFromEnv({ GOOGLE_SERVICE_ACCOUNT_KEY_FILE: join(tempDir, "missing.json") })).toThrow("GOOGLE_SERVICE_ACCOUNT_KEY_FILE tidak dapat dibaca");
  });
});

describe("ServiceAccountTokenProvider", () => {
  it("exchanges a JWT bearer assertion and caches the token until shortly before expiry", async () => {
    let now = 1_700_000_000_000;
    const fetch = vi.fn(async (_url: string | URL, _init?: RequestInit) => tokenResponse(`token-${fetch.mock.calls.length}`));
    const provider = new ServiceAccountTokenProvider(credentials, { fetch, now: () => now });

    expect(await provider.getToken()).toBe("token-1");
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(GOOGLE_TOKEN_URL);
    const body = new URLSearchParams(String(init?.body));
    expect(body.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    expect(decode(body.get("assertion")!.split(".")[1]!).iss).toBe(credentials.clientEmail);

    now += 58 * 60_000; // still > 60 s before expiry
    expect(await provider.getToken()).toBe("token-1");
    expect(fetch).toHaveBeenCalledTimes(1);

    now += 90_000; // inside refresh margin
    expect(await provider.getToken()).toBe("token-2");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("shares one in-flight refresh between concurrent callers", async () => {
    const fetch = vi.fn(async () => tokenResponse("shared"));
    const provider = new ServiceAccountTokenProvider(credentials, { fetch });
    expect(await Promise.all([provider.getToken(), provider.getToken(), provider.getToken()])).toEqual(["shared", "shared", "shared"]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("raises DRIVE_AUTH_FAILED without leaking the key", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
    const provider = new ServiceAccountTokenProvider(credentials, { fetch });
    const error = await provider.getToken().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("DRIVE_AUTH_FAILED");
    expect((error as AppError).details).toEqual({ status: 400, error: "invalid_grant" });
    expect(JSON.stringify(error) + String(error)).not.toContain("PRIVATE KEY");
  });
});

describe("driveFetch", () => {
  const url = new URL("https://www.googleapis.com/drive/v3/files/abc?fields=id");

  it("sends a bearer token and refreshes exactly once on 401", async () => {
    let tokens = 0;
    const tokenFetch = vi.fn(async () => tokenResponse(`t${++tokens}`));
    const auth: DriveAuth = { kind: "service_account", provider: new ServiceAccountTokenProvider(credentials, { fetch: tokenFetch }) };
    const api = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      const header = (init?.headers as Record<string, string>).Authorization;
      return header === "Bearer t2" ? new Response("{}", { status: 200 }) : new Response("{}", { status: 401 });
    });
    const response = await driveFetch(url, auth, { fetch: api, headers: { "X-Goog-Drive-Resource-Keys": "abc/rk" } });
    expect(response.status).toBe(200);
    expect(api).toHaveBeenCalledTimes(2);
    expect(tokenFetch).toHaveBeenCalledTimes(2);
    const [target, init] = api.mock.calls[1]!;
    expect(new URL(String(target)).searchParams.has("key")).toBe(false);
    expect((init?.headers as Record<string, string>)["X-Goog-Drive-Resource-Keys"]).toBe("abc/rk");
  });

  it("does not loop when the refreshed token is also rejected", async () => {
    const auth: DriveAuth = { kind: "service_account", provider: new ServiceAccountTokenProvider(credentials, { fetch: async () => tokenResponse("t") }) };
    const api = vi.fn(async () => new Response("{}", { status: 401 }));
    expect((await driveFetch(url, auth, { fetch: api })).status).toBe(401);
    expect(api).toHaveBeenCalledTimes(2);
  });

  it("falls back to the API key without an Authorization header", async () => {
    const api = vi.fn(async (_url: string | URL, _init?: RequestInit) => new Response("{}", { status: 200 }));
    await driveFetch(url, { kind: "api_key", apiKey: "AIza-test" }, { fetch: api });
    const [target, init] = api.mock.calls[0]!;
    expect(new URL(String(target)).searchParams.get("key")).toBe("AIza-test");
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
  });
});

describe("classifyDriveResponse", () => {
  it("treats 429 as throttling and honours Retry-After seconds", async () => {
    expect(await classifyDriveResponse(new Response("", { status: 429, headers: { "Retry-After": "7" } }))).toMatchObject({ kind: "throttled", status: 429, retryAfterMs: 7000 });
  });

  it.each(["rateLimitExceeded", "userRateLimitExceeded", "downloadQuotaExceeded"])("treats 403 %s as throttling", async (reason) => {
    expect(await classifyDriveResponse(jsonError(403, reason))).toMatchObject({ kind: "throttled", reason });
  });

  it("detects the HTML anti-abuse page", async () => {
    const html = "<html><body>Our systems have detected unusual traffic from your computer network. ... automated queries ...</body></html>";
    expect(await classifyDriveResponse(new Response(html, { status: 403, headers: { "Content-Type": "text/html" } }))).toMatchObject({ kind: "throttled", reason: "automatedQueries" });
  });

  it("classifies a folder/file the service account cannot see as not shared", async () => {
    expect(await classifyDriveResponse(jsonError(404, "notFound"))).toMatchObject({ kind: "not_shared", status: 404 });
    expect(await classifyDriveResponse(jsonError(403, "insufficientFilePermissions"))).toMatchObject({ kind: "not_shared", status: 403 });
  });

  it("keeps other failures separate", async () => {
    expect(await classifyDriveResponse(jsonError(401, "authError"))).toMatchObject({ kind: "auth" });
    expect(await classifyDriveResponse(jsonError(403, "cannotDownloadFile"))).toMatchObject({ kind: "other", reason: "cannotDownloadFile" });
    expect(await classifyDriveResponse(new Response("oops", { status: 500 }))).toMatchObject({ kind: "other", status: 500 });
  });

  it("parses an HTTP-date Retry-After", () => {
    const now = Date.parse("2026-11-16T10:00:00Z");
    expect(parseRetryAfter("Mon, 16 Nov 2026 10:02:00 GMT", now)).toBe(120_000);
    expect(parseRetryAfter("garbage", now)).toBeUndefined();
  });

  it("names the service-account email in the not-shared message", () => {
    expect(driveNotSharedMessage("importer@test.iam.gserviceaccount.com")).toContain("importer@test.iam.gserviceaccount.com");
    expect(driveNotSharedMessage("importer@test.iam.gserviceaccount.com")).toContain("Viewer");
    expect(driveNotSharedMessage(null)).toContain("Anyone with the link");
  });
});
