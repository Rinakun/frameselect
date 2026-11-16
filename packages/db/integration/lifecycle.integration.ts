import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { lookupGalleryScope } from "../src/index";
import { a, close, owner, seed } from "./fixtures";

// Exercise the real worker and runtime-role transactions. Only external Drive/media
// work is replaced; no database queries or gallery state transitions are mocked.
const mocks = vi.hoisted(() => ({ list: vi.fn(), process: vi.fn(), marker: vi.fn() }));
vi.mock("../../../apps/media-worker/src/drive", () => ({ listFolder: mocks.list, checkFolderMarker: mocks.marker }));
vi.mock("../../../apps/media-worker/src/media", () => ({ processPhoto: mocks.process }));
import { importGallery } from "../../../apps/media-worker/src/import-gallery";
import { DriveCircuitOpenError } from "../../../apps/media-worker/src/drive-throttle";

const file = { id: "new-drive-photo", name: "photo.jpg", mimeType: "image/jpeg", size: "100", modifiedTime: "2026-01-01", md5Checksum: "new-checksum" };
const listing = { images: [file, { ...file, id: "second-drive-photo" }], ignoredFolders: 0, ignoredFiles: 0 };
const run = (autoRetry?: number) => importGallery({ tenantId: a.tenant, galleryId: a.gallery, autoRetry });
const remove = () => owner.query("update galleries set status='DELETED', deleted_at=now(), locked_at=now() where id=$1", [a.gallery]);
const state = async () => (await owner.query("select status, deleted_at, processed_count from galleries where id=$1", [a.gallery])).rows[0];

beforeEach(async () => {
  vi.resetAllMocks();
  await seed();
  await owner.query("update galleries set status='PROCESSING' where id=$1", [a.gallery]);
  mocks.list.mockResolvedValue(listing);
  mocks.process.mockResolvedValue(undefined);
  mocks.marker.mockResolvedValue(true);
});

it("H4: refuses a folder without the studio marker using the tenant's stored code, with no photo rows", async () => {
  mocks.marker.mockResolvedValue(false);
  const photosBefore = (await owner.query("select count(*)::int as n from gallery_photos where gallery_id=$1", [a.gallery])).rows[0].n;
  expect(await run()).toEqual({ failed: true, code: "DRIVE_FOLDER_NOT_VERIFIED" });
  expect(mocks.marker).toHaveBeenCalledWith("fixture-drive-folder", null, "AAAAAAAA", expect.anything());
  expect(mocks.list).not.toHaveBeenCalled();
  expect(mocks.process).not.toHaveBeenCalled();
  const row = (await owner.query("select status, last_import_error from galleries where id=$1", [a.gallery])).rows[0];
  expect(row.status).toBe("FAILED");
  expect(row.last_import_error).toContain("frameselect-AAAAAAAA");
  const events = (await owner.query("select metadata from gallery_events where gallery_id=$1 and type='IMPORT_FAILED'", [a.gallery])).rows;
  expect(events).toEqual([{ metadata: { code: "DRIVE_FOLDER_NOT_VERIFIED" } }]);
  expect((await owner.query("select count(*)::int as n from gallery_photos where gallery_id=$1", [a.gallery])).rows[0].n).toBe(photosBefore);
});
afterAll(close);

it("P2 regression: resync queued, gallery deleted, worker delivered; deletion remains private", async () => {
  await owner.query("insert into outbox_events(tenant_id,aggregate_id,type,payload) values($1,$2,'gallery.import','{}')", [a.tenant, a.gallery]);
  await remove();
  expect(await lookupGalleryScope(a.tokenHash)).toBeNull();
  expect(await run()).toEqual({ skipped: true });
  expect(await state()).toMatchObject({ status: "DELETED", deleted_at: expect.any(Date) });
  expect(await lookupGalleryScope(a.tokenHash)).toBeNull();
  expect(mocks.list).not.toHaveBeenCalled();
  expect(mocks.process).not.toHaveBeenCalled();
});

it("stops an import deleted during listing without inserting photo rows", async () => {
  mocks.list.mockImplementation(async () => { await remove(); return listing; });
  expect(await run()).toEqual({ skipped: true });
  expect(await state()).toMatchObject({ status: "DELETED", processed_count: 0 });
  expect(mocks.process).not.toHaveBeenCalled();
  expect((await owner.query("select id from gallery_photos where drive_file_id=$1", [file.id])).rows).toEqual([]);
});

it("stops after the in-flight photo and leaves the next photo untouched", async () => {
  mocks.process.mockImplementation(async () => { await remove(); });
  expect(await run()).toEqual({ skipped: true });
  expect(mocks.process).toHaveBeenCalledTimes(1);
  expect(await state()).toMatchObject({ status: "DELETED", processed_count: 0 });
  expect(await lookupGalleryScope(a.tokenHash)).toBeNull();
});

it.each([new Error("Drive failed"), new DriveCircuitOpenError(6)])("does not fail or reschedule a deleted gallery on error: %s", async error => {
  mocks.list.mockImplementation(async () => { await remove(); throw error; });
  expect(await run()).toEqual({ skipped: true });
  expect(await state()).toMatchObject({ status: "DELETED" });
  expect((await owner.query("select id from outbox_events where type='gallery.import'")).rows).toEqual([]);
  expect((await owner.query("select id from gallery_events where type like 'IMPORT_%'")).rows).toEqual([]);
});

it("resumes a throttle-deferred FAILED gallery through PROCESSING to READY", async () => {
  await owner.query("update galleries set status='FAILED' where id=$1", [a.gallery]);
  mocks.list.mockImplementation(async () => {
    expect(await state()).toMatchObject({ status: "PROCESSING" });
    return listing;
  });
  await run(1);
  expect(await state()).toMatchObject({ status: "READY", processed_count: 2 });
  expect(mocks.process).toHaveBeenCalledTimes(2);
});

it("skips a suspended tenant's queued import", async () => {
  await owner.query("update tenants set status='suspended' where id=$1", [a.tenant]);
  expect(await run()).toEqual({ skipped: true });
  expect(await state()).toMatchObject({ status: "PROCESSING", processed_count: 0 });
  expect(mocks.list).not.toHaveBeenCalled();
});
