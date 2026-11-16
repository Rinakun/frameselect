import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { DrizzleQueryError } from "drizzle-orm";
import { GENERIC_DATABASE_ERROR_MESSAGE } from "@frameselect/core";
import { galleries, galleryEvents, galleryPhotos, outboxEvents, tenants } from "@frameselect/db/schema";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), list: vi.fn(), process: vi.fn(), marker: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.tenant }));
vi.mock("./drive", () => ({ listFolder: mocks.list, checkFolderMarker: mocks.marker }));
vi.mock("./media", () => ({ processPhoto: mocks.process }));
import { importGallery } from "./import-gallery";
import { DriveCircuitOpenError, DriveThrottledError } from "./drive-throttle";

const data = { tenantId: "tenant", galleryId: "gallery" };
const file = { id: "file", name: "photo.jpg", mimeType: "image/jpeg", modifiedTime: "2026-01-01", size: "100", md5Checksum: "checksum" };
const listing = { images: [file, { ...file, id: "file-2" }], ignoredFolders: 0, ignoredFiles: 0 };

function setup(overrides: Partial<typeof galleries.$inferSelect> = {}, tenantStatus = "active") {
  const gallery = { id: data.galleryId, status: "PROCESSING", deletedAt: null, ...overrides };
  const predicates: ReturnType<PgDialect["sqlToQuery"]>[] = [];
  const events: unknown[] = [];
  const retries: unknown[] = [];
  const dialect = new PgDialect();
  let beforeUpdate = () => {};
  const matches = (predicate: SQL) => {
    const query = dialect.sqlToQuery(predicate);
    return (!query.sql.includes('"deleted_at" is null') || !gallery.deletedAt)
      && (!query.sql.includes('"status" =') || query.params.includes(gallery.status));
  };
  const tx = {
    select: vi.fn((fields?: unknown) => ({ from: (table: unknown) => ({ where: (predicate: SQL) => {
      const rows = table === tenants ? [{ status: tenantStatus, driveVerificationCode: "K7Q2XMPA" }]
        : table === galleries ? (matches(predicate) ? [{ ...gallery }] : [])
          : fields ? [{ value: 1 }] : [];
      return Object.assign(Promise.resolve(rows), { limit: async () => rows });
    } }) })),
    update: vi.fn((table: unknown) => ({ set: (values: Partial<typeof galleries.$inferInsert>) => ({ where: (predicate: SQL) => {
      if (table !== galleries) return Promise.resolve([]);
      beforeUpdate();
      predicates.push(dialect.sqlToQuery(predicate));
      const rows = matches(predicate) ? [{ id: gallery.id }] : [];
      if (rows.length) Object.assign(gallery, values);
      return { returning: async () => rows };
    } }) })),
    insert: vi.fn((table: unknown) => ({ values: (values: unknown) => {
      if (table === galleryPhotos) return { onConflictDoUpdate: () => ({ returning: async () => [{ id: "photo" }] }) };
      if (table === galleryEvents) events.push(values);
      if (table === outboxEvents) retries.push(values);
      return Promise.resolve([]);
    } })),
  };
  mocks.tenant.mockImplementation(async (_tenant, operation) => operation(tx));
  mocks.list.mockResolvedValue(listing);
  mocks.marker.mockResolvedValue(true);
  mocks.process.mockResolvedValue(undefined);
  const remove = () => { gallery.status = "DELETED"; gallery.deletedAt = new Date(); };
  return { gallery, tx, predicates, events, retries, remove, beforeUpdate: (callback: () => void) => { beforeUpdate = callback; } };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DRIVE_DOWNLOAD_PACE_MS", "0");
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("import lifecycle guards", () => {
  it.each(["DRAFT", "READY", "OPEN", "FAILED", "EXPIRED", "DELETED"] as const)("ignores an ordinary job in %s without writes or Drive calls", async status => {
    const { tx } = setup({ status });
    expect(await importGallery(data)).toEqual({ skipped: true });
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it.each([0, 1])("does not resume soft-deleted work (autoRetry=%s)", async autoRetry => {
    const { tx } = setup({ status: autoRetry ? "FAILED" : "PROCESSING", deletedAt: new Date() });
    expect(await importGallery({ ...data, autoRetry })).toEqual({ skipped: true });
    expect(tx.update).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("skips suspended tenants without writes or Drive calls", async () => {
    const { tx } = setup({}, "suspended");
    expect(await importGallery(data)).toEqual({ skipped: true });
    expect(tx.update).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining("import_tenant_skipped"));
  });

  it("allows throttle-deferred FAILED work and guards every subsequent update", async () => {
    const state = setup({ status: "FAILED" });
    await importGallery({ ...data, autoRetry: 1 });
    expect(state.gallery.status).toBe("READY");
    expect(mocks.process).toHaveBeenCalledTimes(2);
    for (const [index, query] of state.predicates.entries()) {
      expect(query.sql).toContain('"galleries"."deleted_at" is null');
      expect(query.sql).toContain('"galleries"."status" =');
      expect(query.params).toEqual([data.galleryId, index === 0 ? "FAILED" : "PROCESSING"]);
    }
  });

  it("skips a throttle retry superseded by a manual import", async () => {
    const { tx } = setup();
    expect(await importGallery({ ...data, autoRetry: 1 })).toEqual({ skipped: true });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("stops when deletion wins the throttle-retry claim", async () => {
    const state = setup({ status: "FAILED" });
    state.beforeUpdate(state.remove);
    expect(await importGallery({ ...data, autoRetry: 1 })).toEqual({ skipped: true });
    expect(mocks.list).not.toHaveBeenCalled();
    expect(state.gallery.status).toBe("DELETED");
  });

  it("stops when deletion happens during listing", async () => {
    const state = setup();
    mocks.list.mockImplementation(async () => { state.remove(); return listing; });
    expect(await importGallery(data)).toEqual({ skipped: true });
    expect(state.gallery.status).toBe("DELETED");
    expect(mocks.process).not.toHaveBeenCalled();
    expect(state.tx.insert).not.toHaveBeenCalled();
  });

  it("stops after an in-flight photo completes without uploading the next photo", async () => {
    const state = setup();
    mocks.process.mockImplementation(async () => state.remove());
    expect(await importGallery(data)).toEqual({ skipped: true });
    expect(mocks.process).toHaveBeenCalledTimes(1);
    expect(state.gallery.status).toBe("DELETED");
    expect(state.events).toEqual([]);
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining("import_stopped"));
  });

  it("does not retry a photo after deletion during Drive backoff", async () => {
    vi.useFakeTimers();
    const state = setup();
    mocks.process.mockImplementation(async () => { state.remove(); throw new DriveThrottledError(429, "rateLimitExceeded"); });
    const pending = importGallery(data);
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ skipped: true });
    expect(mocks.process).toHaveBeenCalledTimes(1);
    expect(state.retries).toEqual([]);
  });

  it.each([new Error("listing failed"), new DriveCircuitOpenError(6)])("never overwrites deletion on failure: %s", async error => {
    const state = setup();
    mocks.list.mockImplementation(async () => { state.remove(); throw error; });
    expect(await importGallery(data)).toEqual({ skipped: true });
    expect(state.gallery.status).toBe("DELETED");
    expect(state.events).toEqual([]);
    expect(state.retries).toEqual([]);
  });

  it("does not emit completion when deletion wins the final update", async () => {
    const state = setup();
    mocks.list.mockResolvedValue({ ...listing, images: [] });
    let updates = 0;
    state.beforeUpdate(() => { if (++updates === 2) state.remove(); });
    expect(await importGallery(data)).toEqual({ skipped: true });
    expect(state.events).toEqual([]);
    expect(state.gallery.status).toBe("DELETED");
  });

  it.each([0, 1, 2, 3])("preserves bounded throttle scheduling at autoRetry=%s", async autoRetry => {
    const state = setup({ status: autoRetry ? "FAILED" : "PROCESSING" });
    mocks.list.mockRejectedValue(new DriveCircuitOpenError(6));
    expect(await importGallery({ ...data, autoRetry })).toEqual({ throttled: true });
    expect(state.gallery.status).toBe("FAILED");
    expect(state.retries).toHaveLength(autoRetry < 3 ? 1 : 0);
    if (autoRetry < 3) expect(state.retries[0]).toMatchObject({ payload: { ...data, autoRetry: autoRetry + 1 } });
    expect(state.events).toHaveLength(1);
  });

  it("marks ordinary failures FAILED and skips the BullMQ redelivery", async () => {
    const state = setup();
    mocks.list.mockRejectedValue(new Error("listing failed"));
    await expect(importGallery(data)).rejects.toThrow("listing failed");
    expect(state.gallery.status).toBe("FAILED");
    expect(await importGallery(data)).toEqual({ skipped: true });
    expect(mocks.list).toHaveBeenCalledTimes(1);
  });
});

describe("Drive folder verification marker (security review H4)", () => {
  it("checks the studio's marker before listing and imports a verified folder", async () => {
    const state = setup();
    await importGallery(data);
    expect(mocks.marker).toHaveBeenCalledWith(state.gallery.driveFolderId, state.gallery.driveResourceKey, "K7Q2XMPA", expect.anything());
    expect(mocks.marker.mock.invocationCallOrder[0]).toBeLessThan(mocks.list.mock.invocationCallOrder[0]!);
    expect(state.gallery.status).toBe("READY");
  });

  it.each([0, 1])("refuses an unverified folder without listing or downloading (autoRetry=%s)", async autoRetry => {
    const state = setup({ status: autoRetry ? "FAILED" : "PROCESSING" });
    mocks.marker.mockResolvedValue(false);
    expect(await importGallery({ ...data, autoRetry })).toEqual({ failed: true, code: "DRIVE_FOLDER_NOT_VERIFIED" });
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.process).not.toHaveBeenCalled();
    expect(state.gallery.status).toBe("FAILED");
    expect(state.gallery.lastImportError).toContain("“frameselect-K7Q2XMPA”");
    expect(state.events).toEqual([expect.objectContaining({ type: "IMPORT_FAILED", metadata: { code: "DRIVE_FOLDER_NOT_VERIFIED" } })]);
    expect(state.retries).toEqual([]);
    // The FAILED write is conditional on the gallery still being PROCESSING and not deleted.
    const last = state.predicates.at(-1)!;
    expect(last.sql).toContain('"galleries"."deleted_at" is null');
    expect(last.params).toEqual([data.galleryId, "PROCESSING"]);
    // A redelivered job does nothing more.
    expect(await importGallery(data)).toEqual({ skipped: true });
    expect(mocks.marker).toHaveBeenCalledTimes(1);
  });

  it("does not overwrite a deletion that happens during verification", async () => {
    const state = setup();
    mocks.marker.mockImplementation(async () => { state.remove(); return false; });
    expect(await importGallery(data)).toEqual({ skipped: true });
    expect(state.gallery.status).toBe("DELETED");
    expect(state.events).toEqual([]);
  });

  it("keeps the throttle-retry path when Drive throttles the verification itself", async () => {
    const state = setup();
    mocks.marker.mockRejectedValue(new DriveCircuitOpenError(6));
    expect(await importGallery(data)).toEqual({ throttled: true });
    expect(mocks.list).not.toHaveBeenCalled();
    expect(state.gallery.status).toBe("FAILED");
    expect(state.retries).toHaveLength(1);
    expect(state.retries[0]).toMatchObject({ payload: { ...data, autoRetry: 1 } });
  });
});

describe("import error sanitization (security review L1)", () => {
  it("keeps Drizzle query text and bound parameters out of last_import_error, logs and the rethrown error", async () => {
    const state = setup();
    const logged: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: unknown) => void logged.push(String(line)));
    const cause = Object.assign(new Error("deadlock detected"), { code: "40P01", severity: "ERROR" });
    let thrown = false;
    state.beforeUpdate(() => {
      if (thrown) return;
      thrown = true;
      throw new DrizzleQueryError('update "galleries" set "photo_count" = $1 where "drive_folder_id" = $2', [2, "drive-folder-secret-id"], cause);
    });
    const failure = await importGallery(data).then(() => null, (error: unknown) => error as Error);
    expect(failure?.message).toBe("Database error 40P01: deadlock detected");
    expect(state.gallery.status).toBe("FAILED");
    expect(state.gallery.lastImportError).toBe(GENERIC_DATABASE_ERROR_MESSAGE);
    const output = logged.join("\n");
    expect(output).toContain("40P01");
    for (const leaked of ["Failed query", "drive-folder-secret-id"]) {
      expect(output).not.toContain(leaked);
      expect(failure?.message).not.toContain(leaked);
    }
  });
});
