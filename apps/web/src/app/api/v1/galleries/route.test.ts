import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isActiveGallery, type GalleryStatus } from "@frameselect/contracts";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { resetDriveAuthCache } from "@frameselect/core/google-drive";
import { galleries, galleryEvents, planLimits, tenants } from "@frameselect/db/schema";

// Security review H4: gallery creation requires (A) this studio's Drive verification marker in the
// folder or its direct parent and (B) that no other studio already uses the folder.
const mocks = vi.hoisted(() => ({ withTenant: vi.fn(), claimed: vi.fn(), session: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.withTenant, driveFolderClaimedByOtherTenant: mocks.claimed }));
vi.mock("@/lib/session", () => ({ requireTenantContext: mocks.session }));
vi.mock("@/lib/drive", async () => await import("../../../../lib/drive"));
vi.mock("@/lib/api", async () => await import("../../../../lib/api"));
vi.mock("@/lib/gallery-usage", async () => await import("../../../../lib/gallery-usage"));
vi.mock("@/lib/gallery", async () => await import("../../../../lib/gallery"));
import { POST } from "./route";

const CODE = "K7Q2XMPA";
const FOLDER = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let markerIn: "folder" | "parent" | "none" | "other-studio";
let driveCalls: URL[];
let inserted: unknown[];
let transactions: number;
let activeRows: { status: GalleryStatus; deletedAt: Date | null }[];
let usageQuery: ReturnType<PgDialect["sqlToQuery"]> | undefined;

function setupDb() {
  mocks.withTenant.mockImplementation(async (_tenantId: string, operation: (tx: unknown) => unknown) => {
    transactions += 1;
    const tx = {
      select: () => ({ from: (table: unknown) => ({ where: (condition: SQL) => {
        if (table === galleries) usageQuery = new PgDialect().sqlToQuery(condition);
        const result = table === tenants ? [{ code: CODE }] : table === planLimits ? [{ activeGalleryLimit: 10 }] : [{ active: activeRows.filter(isActiveGallery).length }];
        return Object.assign(Promise.resolve(result), { limit: async () => result });
      } }) }),
      insert: (table: unknown) => ({ values: (values: Record<string, unknown>) => {
        inserted.push({ table: table === galleries ? "galleries" : table === galleryEvents ? "gallery_events" : "other", values });
        return Object.assign(Promise.resolve([]), { returning: async () => [{ ...values, status: "DRAFT", photoCount: 0, processedCount: 0, failedCount: 0, revision: 0, createdAt: new Date() }] });
      } }),
    };
    return operation(tx);
  });
}

const create = () => POST(new Request("http://localhost/api/v1/galleries", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ title: "Wedding", clientName: "Client", driveFolderUrl: `https://drive.google.com/drive/folders/${FOLDER}`, pin: "123456", maxSelections: 5 }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  resetDriveAuthCache();
  driveCalls = [];
  inserted = [];
  transactions = 0;
  activeRows = [];
  usageQuery = undefined;
  markerIn = "folder";
  vi.stubEnv("CLIENT_SESSION_SECRET", "test-client-session-secret-test-client-session");
  vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_KEY_B64", "");
  vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_KEY_FILE", "");
  vi.stubEnv("GOOGLE_DRIVE_API_KEY", "AIza-test");
  mocks.session.mockResolvedValue({ session: { user: { id: "studio-user" } }, membership: { tenantId: "tenant-b" } });
  mocks.claimed.mockResolvedValue(false);
  setupDb();
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = new URL(String(input));
    driveCalls.push(url);
    if (url.pathname === `/drive/v3/files/${FOLDER}`) {
      return url.searchParams.get("fields") === "parents" ? json({ parents: ["parent-folder"] }) : json({ id: FOLDER, name: "Wedding", mimeType: "application/vnd.google-apps.folder" });
    }
    if (url.pathname === "/drive/v3/files") {
      const q = url.searchParams.get("q") ?? "";
      const name = markerIn === "other-studio" ? "frameselect-ZZ9988WW" : `frameselect-${CODE}.txt`;
      const inFolder = q.startsWith(`'${FOLDER}'`) && (markerIn === "folder" || markerIn === "other-studio");
      const inParent = q.startsWith("'parent-folder'") && markerIn === "parent";
      return json({ files: inFolder || inParent ? [{ id: "m", name, trashed: false }] : [] });
    }
    throw new Error(`unexpected fetch ${url.href}`);
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetDriveAuthCache();
});

describe("POST /galleries Drive folder verification (security review H4)", () => {
  it.each(["folder", "parent"] as const)("creates the gallery when the marker is in the %s", async (where) => {
    markerIn = where;
    const response = await create();
    expect(response.status).toBe(201);
    expect(inserted).toContainEqual(expect.objectContaining({ table: "galleries", values: expect.objectContaining({ driveFolderId: FOLDER, tenantId: "tenant-b" }) }));
    // Tripwire runs before Drive (own committed transaction) and again inside the insert transaction.
    expect(mocks.claimed).toHaveBeenCalledTimes(2);
    expect(mocks.claimed).toHaveBeenCalledWith(expect.anything(), FOLDER, "studio-user");
  });

  it.each(["none", "other-studio"] as const)("rejects with 422 DRIVE_FOLDER_NOT_VERIFIED when the marker is %s, naming the exact file", async (where) => {
    markerIn = where;
    const response = await create();
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error.code).toBe("DRIVE_FOLDER_NOT_VERIFIED");
    expect(body.error.message).toContain(`“frameselect-${CODE}”`);
    expect(body.error.details).toEqual({ markerName: `frameselect-${CODE}` });
    expect(inserted).toEqual([]);
  });

  it("rejects with 409 DRIVE_FOLDER_CLAIMED before touching Drive when another studio uses the folder", async () => {
    mocks.claimed.mockResolvedValue(true);
    const response = await create();
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error.code).toBe("DRIVE_FOLDER_CLAIMED");
    expect(body.error.message).toMatch(/studio lain/);
    expect(JSON.stringify(body)).not.toMatch(/tenant-a|tenantId/);
    expect(driveCalls).toEqual([]);
    expect(inserted).toEqual([]);
    // The check's transaction resolved normally (no throw inside it), so its audit row commits.
    expect(transactions).toBe(1);
    await expect(mocks.withTenant.mock.results[0]!.value).resolves.toBeNull();
  });

  it("rejects with 409 when another studio claims the folder between the Drive check and the insert", async () => {
    mocks.claimed.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const response = await create();
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("DRIVE_FOLDER_CLAIMED");
    expect(inserted).toEqual([]);
    await expect(mocks.withTenant.mock.results[1]!.value).resolves.toBe("claimed");
  });

  it("lets a studio reuse its own folder for another gallery (the claim function ignores the caller's tenant)", async () => {
    mocks.claimed.mockResolvedValue(false);
    expect((await create()).status).toBe(201);
    expect((await create()).status).toBe(201);
  });

  it("skips Drive checks only in development without any Drive credentials", async () => {
    vi.stubEnv("GOOGLE_DRIVE_API_KEY", "");
    resetDriveAuthCache();
    markerIn = "none";
    expect((await create()).status).toBe(201);
    expect(driveCalls).toEqual([]);
    vi.stubEnv("NODE_ENV", "production");
    resetDriveAuthCache();
    const response = await create();
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("DRIVE_NOT_CONFIGURED");
  });
});


it("counts 2 FAILED + 8 READY as the active limit and rejects creation with 409", async () => {
  activeRows = [...Array.from({ length: 2 }, () => ({ status: "FAILED" as const, deletedAt: null })),
    ...Array.from({ length: 8 }, () => ({ status: "READY" as const, deletedAt: null }))];
  const response = await create();
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatchObject({ code: "ACTIVE_GALLERY_LIMIT", details: { limit: 10 } });
  expect(inserted).toEqual([]);
  expect(usageQuery?.params).toEqual(["tenant-b", "DRAFT", "PROCESSING", "READY", "OPEN", "FAILED"]);
  expect(usageQuery?.sql).toContain('"galleries"."deleted_at" is null');
});
