import { beforeEach, describe, expect, it, vi } from "vitest";
import { GALLERY_STATUSES } from "@frameselect/contracts";

const mocks = vi.hoisted(() => ({ withTenant: vi.fn(), session: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.withTenant }));
vi.mock("@/lib/session", () => ({ requireTenantContext: mocks.session }));
vi.mock("@/lib/api", async () => await import("../../../../../../lib/api"));
vi.mock("@/lib/gallery", async () => await import("../../../../../../lib/gallery"));
import { POST } from "./route";

const GALLERY_ID = "0b6a1f53-5d1e-4c55-8a9f-2f0c1d2e3a4b";
const publishedAt = new Date("2026-01-01");
function setup(overrides: Record<string, unknown> = {}) {
  const gallery = { id: GALLERY_ID, tenantId: "tenant", status: "OPEN", revision: 4, publishedAt, lockedAt: null, submittedAt: null, deletedAt: null, expiresAt: new Date(Date.now() + 86_400_000), ...overrides };
  const lock = vi.fn().mockResolvedValue([gallery]);
  const returning = vi.fn().mockResolvedValue([{ ...gallery, revision: 5 }]);
  const set = vi.fn(() => ({ where: vi.fn(() => ({ returning })) }));
  const values = vi.fn().mockResolvedValue(undefined);
  const tx = {
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(() => ({ for: lock })) })) })) })),
    update: vi.fn(() => ({ set })), insert: vi.fn(() => ({ values })),
  };
  mocks.withTenant.mockImplementation(async (_tenant, operation) => operation(tx));
  return { tx, lock, set, values };
}
const requestAction = (id = GALLERY_ID) => POST(new Request(`http://localhost/api/v1/galleries/${id}/publish`, { method: "POST" }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ session: { user: { id: "studio" } }, membership: { tenantId: "tenant" } });
});

describe("publish lifecycle guards (L5)", () => {
  it.each(GALLERY_STATUSES)("checks %s under the tenant row lock", async status => {
    const { tx, lock, set, values } = setup({ status });
    const response = await requestAction();
    expect(mocks.withTenant).toHaveBeenCalledWith("tenant", expect.any(Function));
    expect(lock).toHaveBeenCalledWith("update");
    if (["READY", "OPEN"].includes(status)) {
      expect(response.status).toBe(200);
      expect(lock.mock.invocationCallOrder[0]).toBeLessThan(tx.update.mock.invocationCallOrder[0]!);
      expect(set).toHaveBeenCalledWith({ status: "OPEN", publishedAt });
      expect(values).toHaveBeenCalledWith(expect.objectContaining({ type: "GALLERY_PUBLISHED" }));
    } else {
      expect(response.status).toBe(409);
      expect((await response.json()).error.code).toBe(["DELETED", "EXPIRED"].includes(status) ? "GALLERY_NOT_EDITABLE" : "GALLERY_NOT_READY");
      expect(tx.update).not.toHaveBeenCalled();
      expect(tx.insert).not.toHaveBeenCalled();
    }
  });

  it.each(["READY", "OPEN"])("rejects final/deleted/expired %s even before lifecycle cleanup", async status => {
    for (const overrides of [{ lockedAt: new Date() }, { submittedAt: new Date() }, { deletedAt: new Date() }, { expiresAt: new Date(0) }]) {
      const { tx } = setup({ status, ...overrides });
      const response = await requestAction();
      expect(response.status).toBe(409);
      expect((await response.json()).error.code).toBe("GALLERY_NOT_EDITABLE");
      expect(tx.update).not.toHaveBeenCalled();
      expect(tx.insert).not.toHaveBeenCalled();
    }
  });

  it("sets the first publication date", async () => {
    const { set } = setup({ status: "READY", publishedAt: null });
    expect((await requestAction()).status).toBe(200);
    expect(set).toHaveBeenCalledWith({ status: "OPEN", publishedAt: expect.any(Date) });
  });

  it("returns 404 without mutation when the tenant cannot see the gallery", async () => {
    const { tx, lock } = setup();
    lock.mockResolvedValue([]);
    expect((await requestAction()).status).toBe(404);
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it("rejects a non-UUID before querying the database", async () => {
    expect((await requestAction("invalid")).status).toBe(404);
    expect(mocks.withTenant).not.toHaveBeenCalled();
  });
});
