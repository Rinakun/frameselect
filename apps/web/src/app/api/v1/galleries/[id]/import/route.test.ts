import { beforeEach, describe, expect, it, vi } from "vitest";
import { GALLERY_STATUSES } from "@frameselect/contracts";
import { galleries, outboxEvents, galleryEvents } from "@frameselect/db/schema";

const mocks = vi.hoisted(() => ({ withTenant: vi.fn(), session: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.withTenant }));
vi.mock("@/lib/session", () => ({ requireTenantContext: mocks.session }));
vi.mock("@/lib/api", async () => await import("../../../../../../lib/api"));
import { POST } from "./route";

// Route ids must be UUIDs: withApi answers 404 for anything else before the handler runs.
const GALLERY_ID = "0b6a1f53-5d1e-4c55-8a9f-2f0c1d2e3a4b";

function setup(overrides: Record<string, unknown> = {}) {
  const gallery = { id: GALLERY_ID, tenantId: "tenant", status: "DRAFT", photoCount: 0, lockedAt: null, submittedAt: null, deletedAt: null, expiresAt: new Date(Date.now() + 86_400_000), ...overrides };
  const lock = vi.fn().mockResolvedValue([gallery]);
  const updateWhere = vi.fn().mockResolvedValue([]);
  const set = vi.fn<(input: Record<string, unknown>) => { where: typeof updateWhere }>(() => ({ where: updateWhere }));
  const values = vi.fn(() => ({ returning: vi.fn().mockResolvedValue([{ id: "outbox" }]) }));
  const tx = {
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(() => ({ for: lock })) })) })) })),
    update: vi.fn(() => ({ set })), insert: vi.fn(() => ({ values })),
  };
  mocks.withTenant.mockImplementation(async (_tenant, operation) => operation(tx));
  return { tx, lock, set, values };
}
const requestImport = () => POST(new Request(`http://localhost/api/v1/galleries/${GALLERY_ID}/import`, { method: "POST" }), { params: Promise.resolve({ id: GALLERY_ID }) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ session: { user: { id: "studio" } }, membership: { tenantId: "tenant" } });
});

describe("manual import lifecycle guard", () => {
  it.each(GALLERY_STATUSES)("checks %s against the lifecycle allowlist", async status => {
    const { tx, lock, set, values } = setup({ status });
    const response = await requestImport();
    const body = await response.json();
    expect(mocks.withTenant).toHaveBeenCalledWith("tenant", expect.any(Function));
    expect(lock).toHaveBeenCalledWith("update");
    if (["DRAFT", "READY", "FAILED", "OPEN"].includes(status)) {
      expect(response.status).toBe(202);
      expect(body.data).toEqual({ queued: true, eventId: "outbox" });
      expect(set).toHaveBeenCalledWith({ status: "PROCESSING", processedCount: 0, failedCount: 0, lastImportError: null });
      expect(tx.insert).toHaveBeenCalledWith(outboxEvents);
      expect(tx.insert).toHaveBeenCalledWith(galleryEvents);
      expect(values).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant", type: "gallery.import", payload: { galleryId: GALLERY_ID, tenantId: "tenant" } }));
    } else {
      expect(response.status).toBe(409);
      expect(body.error.code).toBe(status === "PROCESSING" ? "IMPORT_IN_PROGRESS" : "GALLERY_NOT_IMPORTABLE");
      expect(tx.update).not.toHaveBeenCalled();
      expect(tx.insert).not.toHaveBeenCalled();
    }
  });

  it.each(["DRAFT", "READY", "FAILED", "OPEN"])("rejects locked/submitted/deleted/expired %s galleries", async status => {
    for (const overrides of [{ lockedAt: new Date() }, { submittedAt: new Date() }, { deletedAt: new Date() }, { expiresAt: new Date(0) }]) {
      const { tx } = setup({ status, ...overrides });
      const response = await requestImport();
      expect(response.status).toBe(409);
      expect((await response.json()).error.code).toBe("GALLERY_NOT_IMPORTABLE");
      expect(tx.update).not.toHaveBeenCalled();
      expect(tx.insert).not.toHaveBeenCalled();
    }
  });

  it("returns 404 before any mutation for a gallery outside the tenant", async () => {
    const { tx, lock } = setup();
    lock.mockResolvedValue([]);
    const response = await requestImport();
    expect(response.status).toBe(404);
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("records OPEN resync without changing existing feedback or revision", async () => {
    const { tx, set, values } = setup({ status: "OPEN", photoCount: 12 });
    expect((await requestImport()).status).toBe(202);
    expect(tx.update).toHaveBeenCalledExactlyOnceWith(galleries);
    expect(set.mock.calls[0]?.[0]).not.toHaveProperty("revision");
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ type: "RESYNC_REQUESTED", actor: "photographer" }));
  });
});
