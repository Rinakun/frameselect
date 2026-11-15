import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@frameselect/core";
import {
  autoRetryDelayMs,
  DEFAULT_DRIVE_RETRY_POLICY,
  DriveCircuitBreaker,
  DriveCircuitOpenError,
  DriveThrottledError,
  MAX_AUTO_RETRIES,
  readDriveRetryPolicy,
  throttledImportMessage,
} from "./drive-throttle";

const throttled = (retryAfterMs?: number) => new DriveThrottledError(429, "rateLimitExceeded", retryAfterMs);

function breakerWithRecordedSleeps(policy = DEFAULT_DRIVE_RETRY_POLICY) {
  const sleeps: number[] = [];
  const breaker = new DriveCircuitBreaker(policy, { sleep: async (ms) => { sleeps.push(ms); }, random: () => 0.5 });
  return { breaker, sleeps };
}

afterEach(() => { vi.useRealTimers(); });

describe("DriveCircuitBreaker backoff", () => {
  it("returns immediately on success", async () => {
    const { breaker, sleeps } = breakerWithRecordedSleeps();
    expect(await breaker.execute(async () => "ok")).toBe("ok");
    expect(sleeps).toEqual([]);
  });

  it("backs off exponentially with jitter on throttling and then succeeds", async () => {
    const { breaker, sleeps } = breakerWithRecordedSleeps();
    const operation = vi.fn<() => Promise<string>>().mockRejectedValueOnce(throttled()).mockRejectedValueOnce(throttled()).mockResolvedValue("ok");
    expect(await breaker.execute(operation)).toBe("ok");
    // base 4 s, then 8 s, each scaled by jitter 0.5 + 0.5*0.5 = 0.75
    expect(sleeps).toEqual([3000, 6000]);
    expect(breaker.throttleEvents).toBe(2);
    expect(breaker.isOpen).toBe(false);
  });

  it("keeps jitter between 50% and 100% of the step", () => {
    const low = new DriveCircuitBreaker(DEFAULT_DRIVE_RETRY_POLICY, { random: () => 0 });
    const high = new DriveCircuitBreaker(DEFAULT_DRIVE_RETRY_POLICY, { random: () => 0.999_999 });
    expect(low.backoffMs(3, true)).toBe(8000);
    expect(high.backoffMs(3, true)).toBe(16_000);
    expect(high.backoffMs(20, true)).toBe(DEFAULT_DRIVE_RETRY_POLICY.maxDelayMs);
  });

  it("never waits less than Retry-After", async () => {
    const { breaker, sleeps } = breakerWithRecordedSleeps();
    const operation = vi.fn<() => Promise<string>>().mockRejectedValueOnce(throttled(20_000)).mockResolvedValue("ok");
    await breaker.execute(operation);
    expect(sleeps).toEqual([20_000]);
  });

  it("gives up on one request after maxAttempts without opening the breaker", async () => {
    const { breaker, sleeps } = breakerWithRecordedSleeps();
    const operation = vi.fn(async () => { throw throttled(); });
    await expect(breaker.execute(operation)).rejects.toBeInstanceOf(DriveThrottledError);
    expect(operation).toHaveBeenCalledTimes(3);
    expect(sleeps).toHaveLength(2);
    expect(breaker.isOpen).toBe(false);
  });

  it("retries other transient errors with the short backoff", async () => {
    const { breaker, sleeps } = breakerWithRecordedSleeps();
    const operation = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error("socket hang up")).mockResolvedValue("ok");
    expect(await breaker.execute(operation)).toBe("ok");
    expect(sleeps).toEqual([375]);
    expect(breaker.throttleEvents).toBe(0);
  });

  it("does not retry permanent errors (not shared, validation, missing config)", async () => {
    for (const error of [
      new AppError("DRIVE_NOT_SHARED", "Folder belum dibagikan", 422),
      new AppError("FILE_TOO_LARGE", "File melebihi 25 MB", 422),
      new AppError("DRIVE_NOT_CONFIGURED", "Google Drive belum dikonfigurasi", 500),
    ]) {
      const { breaker, sleeps } = breakerWithRecordedSleeps();
      const operation = vi.fn(async () => { throw error; });
      await expect(breaker.execute(operation)).rejects.toBe(error);
      expect(operation).toHaveBeenCalledTimes(1);
      expect(sleeps).toEqual([]);
    }
  });

  it("works with real timers faked by vitest", async () => {
    vi.useFakeTimers();
    const breaker = new DriveCircuitBreaker(DEFAULT_DRIVE_RETRY_POLICY, { random: () => 0 });
    const operation = vi.fn<() => Promise<string>>().mockRejectedValueOnce(throttled()).mockResolvedValue("ok");
    const pending = breaker.execute(operation);
    await vi.advanceTimersByTimeAsync(1999);
    expect(operation).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toBe("ok");
    expect(operation).toHaveBeenCalledTimes(2);
  });
});

describe("DriveCircuitBreaker circuit", () => {
  it("opens after consecutive throttling across requests and then refuses to call Drive", async () => {
    const { breaker } = breakerWithRecordedSleeps();
    const photoA = vi.fn(async () => { throw throttled(); });
    const photoB = vi.fn(async () => { throw throttled(); });
    await expect(breaker.execute(photoA)).rejects.toBeInstanceOf(DriveThrottledError); // 3 throttles
    const error = await breaker.execute(photoB).catch((caught: unknown) => caught); // 3 more -> threshold 6
    expect(error).toBeInstanceOf(DriveCircuitOpenError);
    expect((error as DriveCircuitOpenError).throttleEvents).toBe(6);
    expect(photoB).toHaveBeenCalledTimes(3);
    expect(breaker.isOpen).toBe(true);

    const photoC = vi.fn(async () => "never");
    await expect(breaker.execute(photoC)).rejects.toBeInstanceOf(DriveCircuitOpenError);
    expect(photoC).not.toHaveBeenCalled();
  });

  it("resets the consecutive count after a success", async () => {
    const { breaker } = breakerWithRecordedSleeps();
    for (let round = 0; round < 4; round += 1) {
      const operation = vi.fn<() => Promise<string>>().mockRejectedValueOnce(throttled()).mockRejectedValueOnce(throttled()).mockResolvedValue("ok");
      await breaker.execute(operation);
    }
    expect(breaker.throttleEvents).toBe(8);
    expect(breaker.isOpen).toBe(false);
  });

  it("opens immediately when Retry-After exceeds the maximum backoff", async () => {
    const { breaker, sleeps } = breakerWithRecordedSleeps();
    const error = await breaker.execute(async () => { throw throttled(30 * 60_000); }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DriveCircuitOpenError);
    expect((error as DriveCircuitOpenError).retryAfterMs).toBe(30 * 60_000);
    expect(sleeps).toEqual([]);
  });
});

describe("pacing and policy", () => {
  it("reads DRIVE_DOWNLOAD_PACE_MS with sane bounds", () => {
    expect(readDriveRetryPolicy({}).paceMs).toBe(DEFAULT_DRIVE_RETRY_POLICY.paceMs);
    expect(readDriveRetryPolicy({ DRIVE_DOWNLOAD_PACE_MS: "0" }).paceMs).toBe(0);
    expect(readDriveRetryPolicy({ DRIVE_DOWNLOAD_PACE_MS: "750" }).paceMs).toBe(750);
    expect(readDriveRetryPolicy({ DRIVE_DOWNLOAD_PACE_MS: "-5" }).paceMs).toBe(DEFAULT_DRIVE_RETRY_POLICY.paceMs);
    expect(readDriveRetryPolicy({ DRIVE_DOWNLOAD_PACE_MS: "999999" }).paceMs).toBe(10_000);
  });

  it("sleeps only when pacing is enabled", async () => {
    const enabled = breakerWithRecordedSleeps({ ...DEFAULT_DRIVE_RETRY_POLICY, paceMs: 250 });
    await enabled.breaker.pace();
    expect(enabled.sleeps).toEqual([250]);
    const disabled = breakerWithRecordedSleeps({ ...DEFAULT_DRIVE_RETRY_POLICY, paceMs: 0 });
    await disabled.breaker.pace();
    expect(disabled.sleeps).toEqual([]);
  });
});

describe("automatic re-import scheduling", () => {
  it("doubles the cooldown from 15 minutes and respects Retry-After", () => {
    expect(autoRetryDelayMs(0)).toBe(15 * 60_000);
    expect(autoRetryDelayMs(1)).toBe(30 * 60_000);
    expect(autoRetryDelayMs(2)).toBe(60 * 60_000);
    expect(autoRetryDelayMs(0, 40 * 60_000)).toBe(40 * 60_000);
    expect(MAX_AUTO_RETRIES).toBe(3);
  });

  it("explains the state to the photographer in Indonesian", () => {
    expect(throttledImportMessage(true, 15 * 60_000)).toMatch(/Google membatasi unduhan.*tetap tersimpan.*dicoba lagi otomatis dalam ±15 menit/);
    expect(throttledImportMessage(false, 0)).toMatch(/sinkronkan ulang/);
  });
});
