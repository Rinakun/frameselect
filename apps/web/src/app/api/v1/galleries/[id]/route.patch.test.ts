import { beforeEach, describe, expect, it, vi } from "vitest";
import { galleryEvents } from "@frameselect/db/schema";

const mocks = vi.hoisted(() => ({ withTenant: vi.fn(), session: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.withTenant }));
vi.mock("@/lib/session", () => ({ requireTenantContext: mocks.session }));
vi.mock("@/lib/api", async () => await import("../../../../../lib/api"));
vi.mock("@/lib/gallery", async () => await import("../../../../../lib/gallery"));
import { PATCH } from "./route";

const GALLERY_ID = "9d2e4f60-1a3b-4c5d-8e7f-0a1b2c3d4e5f";
const DAY = 86_400_000;

function setup(overrides: Record<string, unknown> = {}) {
  const gallery: Record<string, unknown> = { id: GALLERY_ID, tenantId: "tenant", title: "Wisuda", clientEmail: "bride@example.com", status: "OPEN", deletedAt: null, pinHash: "hash", publicTokenHash: "token-hash", driveFolderId: "folder", driveResourceKey: null, expiresAt: new Date(Date.now() + 10 * DAY), ...overrides };
  const lock = vi.fn(async () => (gallery.missing ? [] : [gallery]));
  const set = vi.fn((patch: Record<string, unknown>) => ({ where: () => ({ returning: async () => [{ ...gallery, ...patch }] }) }));
  const values = vi.fn(async () => undefined);
  const tx = {
    select: vi.fn(() => ({ from: () => ({ where: () => ({ limit: () => ({ for: lock }) }) }) })),
    update: vi.fn(() => ({ set })),
    insert: vi.fn(() => ({ values })),
  };
  mocks.withTenant.mockImplementation(async (_tenant: string, operation: (t: typeof tx) => unknown) => operation(tx));
  return { tx, lock, set, values };
}

const patch = (body: unknown, id = GALLERY_ID) =>
  PATCH(new Request(`http://localhost/api/v1/galleries/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ session: { user: { id: "studio" } }, membership: { tenantId: "tenant" } });
});

describe("PATCH /galleries/:id (security review M6)", () => {
  it("does not touch client_email when the field is absent", async () => {
    const { set, lock } = setup();
    const response = await patch({ title: "Wisuda 2026" });
    expect(response.status).toBe(200);
    expect(lock).toHaveBeenCalledWith("update");
    expect(set).toHaveBeenCalledWith({ title: "Wisuda 2026" });
    const body = await response.json();
    expect(body.data.clientEmail).toBe("bride@example.com");
    expect(body.data).not.toHaveProperty("pinHash");
  });

  it("clears client_email only when it is sent empty, and updates it when sent", async () => {
    const { set } = setup();
    await patch({ clientEmail: "" });
    expect(set).toHaveBeenLastCalledWith({ clientEmail: null });
    await patch({ clientEmail: "new@example.com" });
    expect(set).toHaveBeenLastCalledWith({ clientEmail: "new@example.com" });
  });

  it("enforces the same 90-day maximum as create, measured from now", async () => {
    const { tx } = setup();
    const tooLong = await patch({ expiresAt: new Date(Date.now() + 91 * DAY).toISOString() });
    expect(tooLong.status).toBe(422);
    expect((await tooLong.json()).error.code).toBe("EXPIRY_TOO_LONG");
    expect(tx.update).not.toHaveBeenCalled();
    expect((await patch({ expiresAt: new Date(Date.now() + 89 * DAY).toISOString() })).status).toBe(200);
  });

  it.each([{ status: "DELETED" }, { status: "EXPIRED" }, { status: "READY", deletedAt: new Date() }])("rejects edits of a deleted/expired gallery (%o) with 409", async (state) => {
    const { tx } = setup(state);
    const response = await patch({ title: "Wisuda 2026" });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("GALLERY_NOT_EDITABLE");
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it("hashes a new PIN and records the event without the PIN itself", async () => {
    const { set, tx, values } = setup();
    expect((await patch({ pin: "654321" })).status).toBe(200);
    const written = set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(written).not.toHaveProperty("pin");
    expect(String(written.pinHash)).toMatch(/^\$argon2id\$/);
    expect(tx.insert).toHaveBeenCalledWith(galleryEvents);
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ type: "GALLERY_UPDATED", metadata: { fields: ["pin"] } }));
  });

  it("returns 404 for a gallery outside the tenant and for a non-UUID id", async () => {
    setup({ missing: true });
    expect((await patch({ title: "Wisuda 2026" })).status).toBe(404);
    mocks.withTenant.mockClear();
    expect((await patch({ title: "x" }, "not-a-uuid")).status).toBe(404);
    expect(mocks.withTenant).not.toHaveBeenCalled();
  });
});
