import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), send: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.tenant }));
vi.mock("./r2", () => ({ mediaBucket: "test", r2: { send: mocks.send } }));
import { purgeGallery } from "./purge";

function setup(gallery: { status: string; deletedAt: Date | null } | undefined) {
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => gallery ? [gallery] : [] }) }) }),
    update: vi.fn(() => ({ set: () => ({ where: async () => [] }) })),
    delete: vi.fn(() => ({ where: async () => [] })),
    insert: vi.fn(() => ({ values: async () => [] })),
  };
  mocks.tenant.mockImplementation(async (_tenant, operation) => operation(tx));
  mocks.send.mockResolvedValue({ Contents: [{ Key: "test/photo" }], IsTruncated: false });
  return tx;
}

beforeEach(() => { vi.resetAllMocks(); vi.spyOn(console, "info").mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

it.each(["DRAFT", "PROCESSING", "READY", "OPEN", "FAILED"])("does not purge a %s gallery", async status => {
  const tx = setup({ status, deletedAt: null });
  expect(await purgeGallery({ tenantId: "tenant", galleryId: "gallery" })).toEqual({ skipped: true });
  expect(mocks.send).not.toHaveBeenCalled();
  expect(tx.delete).not.toHaveBeenCalled();
  expect(tx.update).not.toHaveBeenCalled();
  expect(tx.insert).not.toHaveBeenCalled();
});

it("does not purge an unknown gallery", async () => {
  setup(undefined);
  expect(await purgeGallery({ tenantId: "tenant", galleryId: "gallery" })).toEqual({ skipped: true });
  expect(mocks.send).not.toHaveBeenCalled();
});

it.each([
  { status: "DELETED", deletedAt: null },
  { status: "EXPIRED", deletedAt: null },
  { status: "READY", deletedAt: new Date() },
])("purges only deleted or expired galleries: %o", async gallery => {
  const tx = setup(gallery);
  expect(await purgeGallery({ tenantId: "tenant", galleryId: "gallery" })).toEqual({ deleted: 1 });
  expect(mocks.send).toHaveBeenNthCalledWith(1, expect.any(ListObjectsV2Command));
  expect(mocks.send).toHaveBeenNthCalledWith(2, expect.any(DeleteObjectsCommand));
  expect(tx.delete).toHaveBeenCalledTimes(1);
  expect(tx.update).toHaveBeenCalledTimes(1);
});
