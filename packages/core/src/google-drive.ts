import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { AppError } from "./errors";

// Google Drive access shared by the web app (folder validation) and the media
// worker (listing + download). Authenticates as a Google service account using a
// self-signed RS256 JWT (OAuth 2.0 JWT bearer grant) with node:crypto only, and
// falls back to an API key outside production when no service account is configured.
//
// Never log or embed the private key in errors. The client email is not secret.

export const DRIVE_READONLY_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const JWT_LIFETIME_SECONDS = 3600;
const TOKEN_REFRESH_MARGIN_MS = 60_000;

export type ServiceAccountCredentials = { clientEmail: string; privateKey: string; privateKeyId?: string };

export function parseServiceAccountJson(json: string, source: string): ServiceAccountCredentials {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error(`${source} bukan JSON service account yang valid`);
  }
  const value = parsed as { type?: unknown; client_email?: unknown; private_key?: unknown; private_key_id?: unknown };
  if (value.type !== "service_account" || typeof value.client_email !== "string" || typeof value.private_key !== "string" || !value.private_key.includes("PRIVATE KEY")) {
    throw new Error(`${source} harus berisi key JSON service account (type, client_email, private_key)`);
  }
  return {
    clientEmail: value.client_email,
    privateKey: value.private_key,
    privateKeyId: typeof value.private_key_id === "string" ? value.private_key_id : undefined,
  };
}

/**
 * Reads service-account credentials from the environment.
 * `GOOGLE_SERVICE_ACCOUNT_KEY_B64` (production, via env_file) wins over
 * `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` (local development). Returns null when neither is set.
 */
export function loadServiceAccountFromEnv(env: NodeJS.ProcessEnv = process.env): ServiceAccountCredentials | null {
  const encoded = env.GOOGLE_SERVICE_ACCOUNT_KEY_B64?.trim();
  if (encoded) return parseServiceAccountJson(Buffer.from(encoded, "base64").toString("utf8"), "GOOGLE_SERVICE_ACCOUNT_KEY_B64");
  const file = env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE?.trim();
  if (!file) return null;
  let contents: string;
  try {
    contents = readFileSync(file, "utf8");
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_KEY_FILE tidak dapat dibaca");
  }
  return parseServiceAccountJson(contents, "GOOGLE_SERVICE_ACCOUNT_KEY_FILE");
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** Builds the signed JWT assertion exchanged for an access token. */
export function createServiceAccountAssertion(
  credentials: ServiceAccountCredentials,
  options: { nowSeconds: number; scope?: string; audience?: string },
): string {
  const header = { alg: "RS256", typ: "JWT", ...(credentials.privateKeyId ? { kid: credentials.privateKeyId } : {}) };
  const payload = {
    iss: credentials.clientEmail,
    scope: options.scope ?? DRIVE_READONLY_SCOPE,
    aud: options.audience ?? GOOGLE_TOKEN_URL,
    iat: options.nowSeconds,
    exp: options.nowSeconds + JWT_LIFETIME_SECONDS,
  };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(credentials.privateKey);
  return `${unsigned}.${base64url(signature)}`;
}

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

/** Caches the access token until shortly before expiry and de-duplicates concurrent refreshes. */
export class ServiceAccountTokenProvider {
  private token: { value: string; expiresAt: number } | null = null;
  private inflight: Promise<string> | null = null;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly scope: string;

  constructor(
    readonly credentials: ServiceAccountCredentials,
    options: { fetch?: FetchLike; now?: () => number; scope?: string } = {},
  ) {
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    this.now = options.now ?? Date.now;
    this.scope = options.scope ?? DRIVE_READONLY_SCOPE;
  }

  get clientEmail() {
    return this.credentials.clientEmail;
  }

  async getToken(): Promise<string> {
    if (this.token && this.now() < this.token.expiresAt - TOKEN_REFRESH_MARGIN_MS) return this.token.value;
    this.inflight ??= this.requestToken().finally(() => { this.inflight = null; });
    return this.inflight;
  }

  invalidate() {
    this.token = null;
  }

  private async requestToken(): Promise<string> {
    const assertion = createServiceAccountAssertion(this.credentials, { nowSeconds: Math.floor(this.now() / 1000), scope: this.scope });
    const response = await this.fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    });
    if (!response.ok) {
      // Only the OAuth error code is kept; the body never contains the key, but stay terse.
      let code = "unknown";
      try { code = String(((await response.json()) as { error?: unknown }).error ?? "unknown"); } catch { /* non-JSON */ }
      throw new AppError("DRIVE_AUTH_FAILED", "Autentikasi service account Google gagal", 502, { status: response.status, error: code });
    }
    const body = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new AppError("DRIVE_AUTH_FAILED", "Google tidak mengembalikan access token", 502);
    this.token = { value: body.access_token, expiresAt: this.now() + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }
}

export type DriveAuth =
  | { kind: "service_account"; provider: ServiceAccountTokenProvider }
  | { kind: "api_key"; apiKey: string };

let cachedAuth: DriveAuth | null | undefined;

/** Process-wide Drive auth: service account preferred, API key as development fallback. */
export function getDriveAuth(env: NodeJS.ProcessEnv = process.env): DriveAuth | null {
  if (cachedAuth !== undefined) return cachedAuth;
  const credentials = loadServiceAccountFromEnv(env);
  if (credentials) cachedAuth = { kind: "service_account", provider: new ServiceAccountTokenProvider(credentials) };
  else if (env.NODE_ENV === "production") throw new AppError("DRIVE_NOT_CONFIGURED", "Service account Google Drive wajib dikonfigurasi di production: atur GOOGLE_SERVICE_ACCOUNT_KEY_B64 atau GOOGLE_SERVICE_ACCOUNT_KEY_FILE.", 500);
  else if (env.GOOGLE_DRIVE_API_KEY) cachedAuth = { kind: "api_key", apiKey: env.GOOGLE_DRIVE_API_KEY };
  else cachedAuth = null;
  return cachedAuth;
}

/** For tests only. */
export function resetDriveAuthCache() {
  cachedAuth = undefined;
}

export function getServiceAccountEmail(env: NodeJS.ProcessEnv = process.env): string | null {
  try {
    const auth = getDriveAuth(env);
    return auth?.kind === "service_account" ? auth.provider.clientEmail : null;
  } catch {
    return null;
  }
}

/**
 * Performs an authenticated Drive API request. With a service account a 401 invalidates
 * the cached token and the request is retried exactly once.
 */
export async function driveFetch(
  url: URL,
  auth: DriveAuth,
  init: { headers?: Record<string, string>; cache?: RequestCache; fetch?: FetchLike } = {},
): Promise<Response> {
  const fetchImpl = init.fetch ?? ((input: string | URL, options?: RequestInit) => fetch(input, options));
  const request = async () => {
    const target = new URL(url);
    const headers: Record<string, string> = { ...init.headers };
    if (auth.kind === "api_key") target.searchParams.set("key", auth.apiKey);
    else headers.Authorization = `Bearer ${await auth.provider.getToken()}`;
    return fetchImpl(target, { headers, ...(init.cache ? { cache: init.cache } : {}) });
  };
  const response = await request();
  if (response.status !== 401 || auth.kind !== "service_account") return response;
  await response.body?.cancel().catch(() => undefined);
  auth.provider.invalidate();
  return request();
}

export type DriveFailureKind = "throttled" | "not_shared" | "auth" | "other";
export type DriveFailure = { kind: DriveFailureKind; status: number; reason?: string; retryAfterMs?: number };

const THROTTLE_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded", "downloadQuotaExceeded", "RATE_LIMIT_EXCEEDED"]);
const NOT_SHARED_REASONS = new Set(["notFound", "insufficientFilePermissions"]);
const BLOCK_PAGE = /automated queries|unusual traffic|sorry\/index/i;

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/** Classifies a non-OK Drive response. Consumes the body. */
export async function classifyDriveResponse(response: Response, now = Date.now()): Promise<DriveFailure> {
  const status = response.status;
  const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"), now);
  let text = "";
  try { text = await response.text(); } catch { /* body unavailable */ }
  let reasons: string[] = [];
  try {
    const body = JSON.parse(text) as { error?: { status?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } };
    reasons = [
      ...(body.error?.errors ?? []).map((item) => item.reason),
      ...(body.error?.details ?? []).map((item) => item.reason),
    ].filter((item): item is string => typeof item === "string");
  } catch {
    if (BLOCK_PAGE.test(text)) return { kind: "throttled", status, reason: "automatedQueries", retryAfterMs };
  }
  const throttleReason = reasons.find((reason) => THROTTLE_REASONS.has(reason));
  if (status === 429 || throttleReason) return { kind: "throttled", status, reason: throttleReason ?? reasons[0] ?? "tooManyRequests", retryAfterMs };
  if (status === 401) return { kind: "auth", status, reason: reasons[0] };
  if (status === 404 || (status === 403 && reasons.some((reason) => NOT_SHARED_REASONS.has(reason)))) return { kind: "not_shared", status, reason: reasons[0] ?? "notFound" };
  return { kind: "other", status, reason: reasons[0] };
}

export const DRIVE_THROTTLED_MESSAGE = "Google membatasi unduhan dari Google Drive untuk sementara.";

export function driveNotSharedMessage(serviceAccountEmail: string | null, env: NodeJS.ProcessEnv = process.env): string {
  return serviceAccountEmail
    ? `Folder Google Drive belum dibagikan ke ${serviceAccountEmail}. Bagikan folder ke email tersebut sebagai Viewer, lalu coba lagi.`
    : env.NODE_ENV === "production"
      ? "Folder tidak dapat dibaca. Hubungi operator untuk memeriksa konfigurasi service account Google Drive."
    : "Folder tidak dapat dibaca. Atur akses menjadi ‘Anyone with the link’.";
}
