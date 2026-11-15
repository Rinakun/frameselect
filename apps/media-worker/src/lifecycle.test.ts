import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import type { Queue } from "bullmq";
import { galleries, galleryEvents } from "@frameselect/db/schema";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), tenant: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withPlatformAdmin: mocks.admin, withTenant: mocks.tenant }));
import { readImportStaleMs, recoverStaleImports } from "./lifecycle";

const now = new Date("2026-11-16T12:00:00Z");
const stale = new Date(now.getTime() - 31 * 60_000);
const publishedAt = new Date(now.getTime() - 60 * 60_000);
function setup(overrides: Record<string, unknown> = {}, imports = [{ id: "event", publishedAt: publishedAt as Date | null }]) {
  const gallery = { id: "gallery", tenantId: "tenant", status: "PROCESSING", updatedAt: stale, deletedAt: null, ...overrides };
  const adminWhere = vi.fn<(predicate: SQL) => { limit: ReturnType<typeof vi.fn> }>(() => ({ limit: vi.fn().mockResolvedValue([{ id: "gallery", tenantId: "tenant" }]) }));
  const adminTx = { select: vi.fn(() => ({ from: vi.fn(() => ({ where: adminWhere })) })) };
  const lock = vi.fn().mockResolvedValue([gallery]);
  const set = vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) }));
  const values = vi.fn().mockResolvedValue([]);
  const tx = {
    select: vi.fn((fields?: unknown) => fields
      ? { from: vi.fn(() => ({ where: vi.fn().mockResolvedValue(imports) })) }
      : { from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(() => ({ for: lock })) })) })) }),
    update: vi.fn(() => ({ set })), insert: vi.fn(() => ({ values })),
  };
  mocks.admin.mockImplementation(async (_actor, operation) => operation(adminTx));
  mocks.tenant.mockImplementation(async (_tenant, operation) => operation(tx));
  const getJob = vi.fn().mockResolvedValue(undefined);
  const queue = { getJob } as unknown as Pick<Queue, "getJob">;
  return { queue, getJob, tx, lock, set, values, adminWhere };
}

beforeEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe("import inactivity configuration", () => {
  it("defaults to 30 min and validates the configured range", () => {
    expect(readImportStaleMs({})).toBe(30 * 60_000);
    expect(readImportStaleMs({ IMPORT_STALE_MINUTES: "45" })).toBe(45 * 60_000);
    for (const value of ["", "0", "-1", "NaN", "Infinity", "1441"]) {
      expect(readImportStaleMs({ IMPORT_STALE_MINUTES: value })).toBe(30 * 60_000);
    }
  });
});

describe("stale import recovery", () => {
  it("discovers only stale, nondeleted PROCESSING rows in an admin context", async () => {
    vi.stubEnv("IMPORT_STALE_MINUTES", "45");
    const { queue, adminWhere } = setup();
    await recoverStaleImports(queue, now);
    expect(mocks.admin).toHaveBeenCalledWith("import-recovery-worker", expect.any(Function));
    const predicate = new PgDialect().sqlToQuery(adminWhere.mock.calls[0]?.[0] as SQL);
    expect(predicate.sql).toContain('"galleries"."status" =');
    expect(predicate.sql).toContain('"galleries"."updated_at" <');
    expect(predicate.sql).toContain('"galleries"."deleted_at" is null');
    expect(predicate.params).toEqual(["PROCESSING", new Date(now.getTime() - 45 * 60_000).toISOString()]);
  });

  it("fails an orphan once with a tenant-scoped event and an Indonesian retry message", async () => {
    const { queue, tx, lock, set, values } = setup();
    expect(await recoverStaleImports(queue, now)).toBe(1);
    expect(mocks.tenant).toHaveBeenCalledWith("tenant", expect.any(Function));
    expect(lock).toHaveBeenCalledWith("update");
    expect(tx.update).toHaveBeenCalledWith(galleries);
    expect(set).toHaveBeenCalledWith({ status: "FAILED", lastImportError: expect.stringContaining("Silakan sinkronkan ulang") });
    expect(tx.insert).toHaveBeenCalledExactlyOnceWith(galleryEvents);
    expect(values).toHaveBeenCalledWith({ tenantId: "tenant", galleryId: "gallery", type: "IMPORT_RECOVERED", actor: "system", metadata: { reason: "stale_import", lastProgressAt: stale.toISOString(), staleMinutes: 30 } });
    // A second recovery/worker that acquires the row lock sees FAILED and does nothing.
    lock.mockResolvedValue([{ id: "gallery", status: "FAILED", updatedAt: now, deletedAt: null }]);
    expect(await recoverStaleImports(queue, now)).toBe(0);
    expect(tx.update).toHaveBeenCalledTimes(1);
  });

  it.each([
    { updatedAt: now },
    { updatedAt: new Date(now.getTime() - 30 * 60_000) },
    { status: "READY" }, { status: "FAILED" }, { status: "OPEN" }, { status: "EXPIRED" }, { status: "DELETED" },
    { deletedAt: now },
  ])("rechecks a progressing/changed row after discovery: %o", async overrides => {
    const { queue, tx, getJob } = setup(overrides);
    expect(await recoverStaleImports(queue, now)).toBe(0);
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(getJob).not.toHaveBeenCalled();
  });

  it("leaves throttle-deferred FAILED galleries alone", async () => {
    const { queue, getJob, tx } = setup({ status: "FAILED" }, [{ id: "throttle", publishedAt: null }]);
    expect(await recoverStaleImports(queue, now)).toBe(0);
    expect(getJob).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("does not bypass unpublished outbox work, including a future throttle retry", async () => {
    const { queue, getJob, tx } = setup({}, [{ id: "throttle", publishedAt: null }]);
    expect(await recoverStaleImports(queue, now)).toBe(0);
    expect(getJob).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it.each(["active", "waiting", "delayed", "paused", "prioritized", "waiting-children", "unknown"])("does not race a %s BullMQ job even without recent DB progress", async state => {
    const { queue, getJob, tx } = setup();
    getJob.mockResolvedValue({ getState: vi.fn().mockResolvedValue(state) });
    expect(await recoverStaleImports(queue, now)).toBe(0);
    expect(getJob).toHaveBeenCalledWith("event");
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it.each(["completed", "failed"])("recovers after BullMQ job is %s", async state => {
    const { queue, getJob } = setup();
    getJob.mockResolvedValue({ getState: vi.fn().mockResolvedValue(state) });
    expect(await recoverStaleImports(queue, now)).toBe(1);
  });

  it("checks older outstanding jobs too, not only the latest import event", async () => {
    const { queue, getJob, tx } = setup({}, [{ id: "new-complete", publishedAt }, { id: "old-active", publishedAt }]);
    getJob.mockResolvedValueOnce({ getState: vi.fn().mockResolvedValue("completed") }).mockResolvedValueOnce({ getState: vi.fn().mockResolvedValue("active") });
    expect(await recoverStaleImports(queue, now)).toBe(0);
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("recovers an orphan without any remaining outbox records", async () => {
    const { queue, getJob } = setup({}, []);
    expect(await recoverStaleImports(queue, now)).toBe(1);
    expect(getJob).not.toHaveBeenCalled();
  });

  it("leaves the gallery unchanged when Redis cannot confirm job state", async () => {
    const { queue, getJob, tx } = setup();
    getJob.mockRejectedValue(new Error("Redis unavailable"));
    await expect(recoverStaleImports(queue, now)).rejects.toThrow("Redis unavailable");
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });
});
