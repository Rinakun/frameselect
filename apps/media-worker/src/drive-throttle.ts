import { AppError } from "@frameselect/core";

// Per-request retry with exponential backoff + jitter, and an import-wide circuit
// breaker that stops calling Drive after repeated throttling so an anti-abuse block
// is not prolonged by hammering. Pure logic (no DB/R2) so it can be unit-tested.

export type DriveRetryPolicy = {
  /** Attempts per request (first try included). */
  maxAttempts: number;
  /** Backoff base for throttled responses. */
  baseDelayMs: number;
  /** Backoff base for other transient errors (network, 5xx, R2, Sharp). */
  otherBaseDelayMs: number;
  maxDelayMs: number;
  /** Consecutive throttled responses (across photos) that open the breaker. */
  breakerThreshold: number;
  /** Pause between photo downloads. */
  paceMs: number;
};

export const DEFAULT_DRIVE_RETRY_POLICY: DriveRetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 4_000,
  otherBaseDelayMs: 500,
  maxDelayMs: 60_000,
  breakerThreshold: 6,
  paceMs: 200,
};

export function readDriveRetryPolicy(env: NodeJS.ProcessEnv = process.env): DriveRetryPolicy {
  const pace = Number(env.DRIVE_DOWNLOAD_PACE_MS);
  return {
    ...DEFAULT_DRIVE_RETRY_POLICY,
    paceMs: Number.isFinite(pace) && pace >= 0 ? Math.min(pace, 10_000) : DEFAULT_DRIVE_RETRY_POLICY.paceMs,
  };
}

/** Thrown by drive.ts for throttling/abuse responses (429, rate-limit 403, HTML block page). */
export class DriveThrottledError extends AppError {
  constructor(readonly httpStatus: number, readonly reason: string, readonly retryAfterMs?: number) {
    super("DRIVE_THROTTLED", `Google Drive membatasi permintaan (${httpStatus} ${reason})`, 429, { status: httpStatus, reason });
  }
}

/** Thrown once the breaker is open: the import must stop and be retried later. */
export class DriveCircuitOpenError extends AppError {
  constructor(readonly throttleEvents: number, readonly retryAfterMs?: number) {
    super("DRIVE_CIRCUIT_OPEN", "Google membatasi unduhan dari Google Drive untuk sementara", 429, { throttleEvents });
  }
}

/** Errors that will not change on retry (validation, permission, not found). */
function isPermanent(error: unknown) {
  if (!(error instanceof AppError) || error instanceof DriveThrottledError) return false;
  return (error.status >= 400 && error.status < 500) || error.code === "DRIVE_NOT_CONFIGURED";
}

export type BreakerDeps = { sleep?: (ms: number) => Promise<void>; random?: () => number };

export class DriveCircuitBreaker {
  throttleEvents = 0;
  private consecutiveThrottles = 0;
  private open = false;
  private lastRetryAfterMs: number | undefined;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;

  constructor(readonly policy: DriveRetryPolicy = DEFAULT_DRIVE_RETRY_POLICY, deps: BreakerDeps = {}) {
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = deps.random ?? Math.random;
  }

  get isOpen() {
    return this.open;
  }

  /** Exponential backoff with jitter in [50%, 100%] of the step, never below Retry-After. */
  backoffMs(attempt: number, throttled: boolean, retryAfterMs?: number) {
    const base = throttled ? this.policy.baseDelayMs : this.policy.otherBaseDelayMs;
    const step = Math.min(this.policy.maxDelayMs, base * 2 ** (attempt - 1));
    const jittered = Math.round(step * (0.5 + this.random() * 0.5));
    return Math.max(jittered, retryAfterMs ?? 0);
  }

  async execute<T>(operation: () => Promise<T>, onRetry?: (attempt: number, error: unknown, delayMs: number) => Promise<void> | void): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      if (this.open) throw new DriveCircuitOpenError(this.throttleEvents, this.lastRetryAfterMs);
      try {
        const result = await operation();
        this.consecutiveThrottles = 0;
        return result;
      } catch (error) {
        let retryAfterMs: number | undefined;
        if (error instanceof DriveThrottledError) {
          this.throttleEvents += 1;
          this.consecutiveThrottles += 1;
          retryAfterMs = error.retryAfterMs;
          if (retryAfterMs !== undefined) this.lastRetryAfterMs = retryAfterMs;
          // Trip on repeated throttling, or when Google asks us to wait longer than we would back off.
          if (this.consecutiveThrottles >= this.policy.breakerThreshold || (retryAfterMs ?? 0) > this.policy.maxDelayMs) {
            this.open = true;
            throw new DriveCircuitOpenError(this.throttleEvents, this.lastRetryAfterMs);
          }
        } else if (isPermanent(error)) {
          throw error;
        }
        if (attempt >= this.policy.maxAttempts) throw error;
        const delayMs = this.backoffMs(attempt, error instanceof DriveThrottledError, retryAfterMs);
        await onRetry?.(attempt, error, delayMs);
        await this.sleep(delayMs);
      }
    }
  }

  /** Pacing pause between downloads; skipped when disabled. */
  async pace() {
    if (this.policy.paceMs > 0) await this.sleep(this.policy.paceMs);
  }
}

// Automatic re-import after the breaker opens: 15, 30, 60 minutes, then manual only.
export const MAX_AUTO_RETRIES = 3;
const AUTO_RETRY_BASE_MS = 15 * 60_000;

export function autoRetryDelayMs(previousAutoRetries: number, retryAfterMs?: number) {
  return Math.max(AUTO_RETRY_BASE_MS * 2 ** previousAutoRetries, retryAfterMs ?? 0);
}

export function throttledImportMessage(willAutoRetry: boolean, delayMs: number) {
  const base = "Google membatasi unduhan dari Google Drive untuk sementara. Foto yang sudah diproses tetap tersimpan.";
  return willAutoRetry
    ? `${base} Impor akan dicoba lagi otomatis dalam ±${Math.max(1, Math.round(delayMs / 60_000))} menit.`
    : `${base} Silakan sinkronkan ulang beberapa saat lagi.`;
}
