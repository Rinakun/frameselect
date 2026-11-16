import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ withTenant: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.withTenant }));
vi.mock("@/lib/client-session", () => ({ requireClientGallery: async () => ({ galleryId: "gallery", tenantId: "tenant", sessionId: "session" }) }));
vi.mock("@/lib/api", async () => await import("../../../../../../../lib/api"));
import { GET } from "./route";

const list = (cursor: string) => GET(new Request(`http://localhost/api/v1/public/galleries/tok/photos?cursor=${encodeURIComponent(cursor)}`), { params: Promise.resolve({ token: "tok" }) });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

beforeEach(() => { vi.clearAllMocks(); });

describe("photos cursor validation (security review L6)", () => {
  it.each([
    ["not base64 json", "%%%"],
    ["wrong shape", encode({ sortOrder: "1; drop", id: 5 })],
    ["non-uuid id", encode({ sortOrder: 3, id: "x" })],
    ["JSON null", encode(null)],
  ])("answers 422 INVALID_CURSOR for %s instead of a 500", async (_label, cursor) => {
    const response = await list(cursor);
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("INVALID_CURSOR");
    expect(mocks.withTenant).not.toHaveBeenCalled();
  });
});
