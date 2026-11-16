import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyMediaCookie } from "@frameselect/core";
import { unauthorized } from "@frameselect/core/errors";

const mocks = vi.hoisted(() => ({ withTenant: vi.fn(), session: vi.fn(), cookieSet: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: mocks.cookieSet, get: () => undefined }), headers: async () => new Headers() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.withTenant, lookupGalleryScope: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireTenantContext: mocks.session }));
vi.mock("@/lib/client-session", async () => await import("../../../../../../lib/client-session"));
vi.mock("@/lib/api", async () => await import("../../../../../../lib/api"));
import { POST } from "./route";

const GALLERY_ID = "5e8f0a1b-2c3d-4e5f-9a6b-7c8d9e0f1a2b";
const SECRET = "test-media-cookie-secret-test-media-cookie";
const mint = (id = GALLERY_ID) => POST(new Request(`http://localhost/api/v1/galleries/${id}/media-session`, { method: "POST" }), { params: Promise.resolve({ id }) });

function setup(rows: { id: string }[]) {
  const where = vi.fn(() => ({ limit: async () => rows }));
  mocks.withTenant.mockImplementation(async (_tenant: string, operation: (tx: unknown) => unknown) => operation({ select: () => ({ from: () => ({ where }) }) }));
  return { where };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("MEDIA_COOKIE_SECRET", SECRET);
  vi.stubEnv("MEDIA_COOKIE_DOMAIN", ".example.com");
  mocks.session.mockResolvedValue({ session: { user: { id: "studio" } }, membership: { tenantId: "tenant" } });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("POST /galleries/:id/media-session (security review M4)", () => {
  it("mints a short-lived media cookie for this gallery that the edge signer accepts", async () => {
    setup([{ id: GALLERY_ID }]);
    const before = Math.floor(Date.now() / 1000);
    const response = await mint();
    expect(response.status).toBe(200);
    expect(mocks.withTenant).toHaveBeenCalledWith("tenant", expect.any(Function));
    const [name, value, options] = mocks.cookieSet.mock.calls[0] as [string, string, Record<string, unknown>];
    expect(name).toBe("fs_media_auth");
    expect(options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", domain: ".example.com" });
    const payload = verifyMediaCookie(value, SECRET);
    expect(payload?.galleryId).toBe(GALLERY_ID);
    expect(payload!.expiresAt - before).toBeGreaterThan(55 * 60);
    expect(payload!.expiresAt - before).toBeLessThanOrEqual(60 * 60 + 1);
    expect(verifyMediaCookie(value, "another-secret")).toBeNull();
  });

  it("refuses galleries outside the tenant (or deleted) without setting a cookie", async () => {
    setup([]);
    expect((await mint()).status).toBe(404);
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  it("requires a studio session", async () => {
    mocks.session.mockRejectedValue(unauthorized());
    expect((await mint()).status).toBe(401);
    expect(mocks.withTenant).not.toHaveBeenCalled();
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });
});
