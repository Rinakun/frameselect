import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@frameselect/core";
import { resetDriveAuthCache } from "@frameselect/core/google-drive";
import { checkFolderMarker, downloadDriveFile, listFolder } from "./drive";
import { DriveCircuitBreaker, DriveThrottledError, DEFAULT_DRIVE_RETRY_POLICY } from "./drive-throttle";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const SA_EMAIL = "frameselect-test@example-project.iam.gserviceaccount.com";
const keyB64 = Buffer.from(JSON.stringify({ type: "service_account", client_email: SA_EMAIL, private_key: privateKey })).toString("base64");

type Handler = (url: URL, init?: RequestInit) => Response;
let driveHandler: Handler;
const calls: { url: URL; headers: Record<string, string> }[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const noSleepBreaker = () => new DriveCircuitBreaker(DEFAULT_DRIVE_RETRY_POLICY, { sleep: async () => undefined });

beforeEach(() => {
  calls.length = 0;
  resetDriveAuthCache();
  vi.stubEnv("GOOGLE_DRIVE_API_KEY", "AIza-dev-key");
  vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_KEY_FILE", "");
  vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_KEY_B64", keyB64);
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.href === "https://oauth2.googleapis.com/token") return json({ access_token: "sa-token", expires_in: 3600 });
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return driveHandler(url, init);
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetDriveAuthCache();
});

describe("listFolder", () => {
  it("prefers the service account and keeps resource-key headers", async () => {
    driveHandler = (url) => url.pathname.endsWith("/files")
      ? json({ files: [
        { id: "b", name: "IMG_10.jpg", mimeType: "image/jpeg", modifiedTime: "2026-01-01T00:00:00Z" },
        { id: "a", name: "IMG_2.jpg", mimeType: "image/jpeg", modifiedTime: "2026-01-01T00:00:00Z" },
        { id: "d", name: "sub", mimeType: "application/vnd.google-apps.folder", modifiedTime: "2026-01-01T00:00:00Z" },
        { id: "e", name: "notes.pdf", mimeType: "application/pdf", modifiedTime: "2026-01-01T00:00:00Z" },
      ] })
      : json({ id: "folder123", mimeType: "application/vnd.google-apps.folder" });
    const result = await listFolder("folder123", "rk1", noSleepBreaker());
    expect(result.images.map((file) => file.name)).toEqual(["IMG_2.jpg", "IMG_10.jpg"]);
    expect(result).toMatchObject({ ignoredFolders: 1, ignoredFiles: 1 });
    for (const call of calls) {
      expect(call.headers.Authorization).toBe("Bearer sa-token");
      expect(call.headers["X-Goog-Drive-Resource-Keys"]).toBe("folder123/rk1");
      expect(call.url.searchParams.has("key")).toBe(false);
    }
  });

  it("reports a folder that is not shared with the service account", async () => {
    driveHandler = () => json({ error: { code: 404, message: "File not found: folder123.", errors: [{ reason: "notFound" }] } }, 404);
    const error = await listFolder("folder123", null, noSleepBreaker()).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("DRIVE_NOT_SHARED");
    expect((error as AppError).message).toContain(SA_EMAIL);
    expect((error as AppError).message).toContain("Viewer");
    expect(calls).toHaveLength(1); // permanent: not retried
  });

  it("retries a throttled listing and then succeeds", async () => {
    let listCalls = 0;
    driveHandler = (url) => {
      if (!url.pathname.endsWith("/files")) return json({ id: "f", mimeType: "application/vnd.google-apps.folder" });
      listCalls += 1;
      return listCalls === 1 ? json({ error: { code: 403, errors: [{ reason: "userRateLimitExceeded" }] } }, 403) : json({ files: [] });
    };
    const breaker = noSleepBreaker();
    expect((await listFolder("folder123", null, breaker)).images).toEqual([]);
    expect(breaker.throttleEvents).toBe(1);
  });

  it("falls back to the API key when no service account is configured", async () => {
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_KEY_B64", "");
    resetDriveAuthCache();
    driveHandler = (url) => url.pathname.endsWith("/files") ? json({ files: [] }) : json({ id: "f", mimeType: "application/vnd.google-apps.folder" });
    await listFolder("folder123", null, noSleepBreaker());
    expect(calls[0]?.url.searchParams.get("key")).toBe("AIza-dev-key");
    expect(calls[0]?.headers.Authorization).toBeUndefined();
  });
});

describe("verification marker (security review H4)", () => {
  it("never treats a verification marker as a photo, whatever its MIME type, and does not count it as ignored", async () => {
    driveHandler = (url) => url.pathname.endsWith("/files")
      ? json({ files: [
        { id: "a", name: "IMG_1.jpg", mimeType: "image/jpeg", modifiedTime: "2026-01-01T00:00:00Z" },
        { id: "m1", name: "frameselect-K7Q2XMPA", mimeType: "application/vnd.google-apps.document", modifiedTime: "2026-01-01T00:00:00Z" },
        { id: "m2", name: "FrameSelect-K7Q2XMPA.txt", mimeType: "text/plain", modifiedTime: "2026-01-01T00:00:00Z" },
        { id: "m3", name: "frameselect-K7Q2XMPA.jpg", mimeType: "image/jpeg", modifiedTime: "2026-01-01T00:00:00Z" },
        { id: "e", name: "notes.pdf", mimeType: "application/pdf", modifiedTime: "2026-01-01T00:00:00Z" },
      ] })
      : json({ id: "folder123", mimeType: "application/vnd.google-apps.folder" });
    const result = await listFolder("folder123", null, noSleepBreaker());
    expect(result.images.map((file) => file.id)).toEqual(["a"]);
    expect(result).toMatchObject({ ignoredFolders: 0, ignoredFiles: 1 });
  });

  it("checks the folder with the service account and the studio code", async () => {
    driveHandler = (url) => url.pathname.endsWith("/files")
      ? json({ files: url.searchParams.get("q")?.startsWith("'folder123'") ? [{ id: "m", name: "frameselect-K7Q2XMPA" }] : [] })
      : json({ parents: ["parent1"] });
    expect(await checkFolderMarker("folder123", "rk1", "K7Q2XMPA", noSleepBreaker())).toBe(true);
    expect(calls[0]?.headers.Authorization).toBe("Bearer sa-token");
    expect(calls[0]?.headers["X-Goog-Drive-Resource-Keys"]).toBe("folder123/rk1");
    expect(await checkFolderMarker("folder123", "rk1", "ZZ9988WW", noSleepBreaker())).toBe(false);
  });

  it("retries a throttled verification through the circuit breaker", async () => {
    let listCalls = 0;
    driveHandler = (url) => {
      if (!url.pathname.endsWith("/files")) return json({ parents: [] });
      listCalls += 1;
      return listCalls === 1 ? json({ error: { code: 429, errors: [{ reason: "rateLimitExceeded" }] } }, 429) : json({ files: [{ id: "m", name: "frameselect-K7Q2XMPA" }] });
    };
    const breaker = noSleepBreaker();
    expect(await checkFolderMarker("folder123", null, "K7Q2XMPA", breaker)).toBe(true);
    expect(breaker.throttleEvents).toBe(1);
  });
});

describe("downloadDriveFile", () => {
  it("throws DriveThrottledError for Google's HTML anti-abuse page", async () => {
    driveHandler = () => new Response("<html>Our systems have detected unusual traffic from your computer network</html>", { status: 403, headers: { "Content-Type": "text/html" } });
    await expect(downloadDriveFile("file1")).rejects.toBeInstanceOf(DriveThrottledError);
  });

  it("passes Retry-After through on 429", async () => {
    driveHandler = () => new Response("", { status: 429, headers: { "Retry-After": "12" } });
    const error = await downloadDriveFile("file1").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DriveThrottledError);
    expect((error as DriveThrottledError).retryAfterMs).toBe(12_000);
  });

  it("requests alt=media with the bearer token", async () => {
    driveHandler = () => new Response(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), { status: 200 });
    const response = await downloadDriveFile("file1", "rk");
    expect(response.status).toBe(200);
    expect(calls[0]?.url.searchParams.get("alt")).toBe("media");
    expect(calls[0]?.url.searchParams.has("resourceKey")).toBe(false);
    expect(calls[0]?.headers.Authorization).toBe("Bearer sa-token");
    expect(calls[0]?.headers["X-Goog-Drive-Resource-Keys"]).toBe("file1/rk");
  });
});
