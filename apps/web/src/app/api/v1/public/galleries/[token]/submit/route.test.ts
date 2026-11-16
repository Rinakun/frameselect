import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ withTenant: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.withTenant }));
vi.mock("@/lib/client-session", () => ({ requireClientGallery: async () => ({ galleryId: "0b6a1f53-5d1e-4c55-8a9f-2f0c1d2e3a4b", tenantId: "tenant" }) }));
vi.mock("@/lib/api", async () => await import("../../../../../../../lib/api"));
import { POST } from "./route";

function setup(selectedCount: number, overrides: Record<string, unknown> = {}) {
  const execute = vi.fn()
    .mockResolvedValueOnce({ rows: [{ revision: 4, locked_at: null, max_selections: 2, ...overrides }] })
    .mockResolvedValueOnce({ rows: [{ count: selectedCount }] })
    .mockResolvedValueOnce({ rows: [{ revision: 5 }] });
  const values = vi.fn().mockResolvedValue(undefined);
  const insert = vi.fn(() => ({ values }));
  mocks.withTenant.mockImplementation(async (_tenant, operation) => operation({ execute, insert }));
  return { execute, insert, values };
}
const submit = () => POST(new Request("http://localhost/api/v1/public/galleries/tok/submit", { method: "POST", body: JSON.stringify({ revision: 4 }) }), { params: Promise.resolve({ token: "tok" }) });

beforeEach(() => { vi.clearAllMocks(); });

describe("submit current selection quota (L5)", () => {
  it("rejects a quota lowered below the saved selection count without locking final", async () => {
    const { execute, insert } = setup(3);
    const response = await submit();
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatchObject({ code: "SELECTION_LIMIT_EXCEEDED", details: { maxSelections: 2, selectedCount: 3 } });
    expect(mocks.withTenant).toHaveBeenCalledWith("tenant", expect.any(Function));
    expect(execute).toHaveBeenCalledTimes(2);
    expect(insert).not.toHaveBeenCalled();
  });

  it.each([1, 2])("submits %s selections within the current quota", async selectedCount => {
    const { execute, values } = setup(selectedCount);
    const response = await submit();
    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({ selectedCount, revision: 5 });
    expect(execute).toHaveBeenCalledTimes(3);
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ type: "SELECTION_SUBMITTED", metadata: { selectedCount, revision: 5 } }));
  });

  it("keeps a completed submission idempotent even if the quota was later lowered", async () => {
    const lockedAt = new Date();
    const { execute, insert } = setup(3, { locked_at: lockedAt });
    const response = await submit();
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ submittedAt: lockedAt.toISOString(), revision: 4 });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(insert).not.toHaveBeenCalled();
  });

  it("still rejects stale revisions before counting selections", async () => {
    const { execute, insert } = setup(1, { revision: 5 });
    const response = await submit();
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("STALE_REVISION");
    expect(execute).toHaveBeenCalledTimes(1);
    expect(insert).not.toHaveBeenCalled();
  });

  it("still requires at least one selection", async () => {
    const { execute, insert } = setup(0);
    const response = await submit();
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("NO_SELECTIONS");
    expect(execute).toHaveBeenCalledTimes(2);
    expect(insert).not.toHaveBeenCalled();
  });
});
