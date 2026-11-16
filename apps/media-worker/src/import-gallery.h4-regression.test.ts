import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDriveAuthCache } from "@frameselect/core/google-drive";
import { galleries, galleryEvents, galleryPhotos, outboxEvents, tenants } from "@frameselect/db/schema";

// Regression for security review H4 / proof P1 ("confused deputy"): two studios point a gallery
// at the SAME Drive folder, which the single service account can read. Before the fix studio B's
// import downloaded studio A's photos. Real code: importGallery, drive.ts, core Drive auth + marker
// check (service-account JWT path). Faked: Google's HTTP endpoints, the database, image processing.

const mocks = vi.hoisted(() => ({ withTenant: vi.fn(), process: vi.fn() }));
vi.mock("@frameselect/db", () => ({ withTenant: mocks.withTenant }));
vi.mock("./media", () => ({ processPhoto: mocks.process }));
import { importGallery } from "./import-gallery";
import { downloadDriveFile } from "./drive";

const TENANT_A = { id: "tenant-a", code: "AAAA2222" };
const TENANT_B = { id: "tenant-b", code: "BBBB3333" };
const FOLDER_A = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456"; // studio A's folder, shared with the service account
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type GalleryRow = { id: string; tenantId: string; status: string; deletedAt: Date | null; driveFolderId: string; driveResourceKey: string | null; lastImportError?: string | null };
let rows: Map<string, GalleryRow>;
let events: { tenantId: string; type: string; metadata: unknown }[];
let downloads: string[];

function fakeDb() {
  // Enough of Drizzle's query builder for importGallery; every write targets the job's gallery.
  mocks.withTenant.mockImplementation(async (tenantId: string, operation: (tx: unknown) => unknown) => {
    const gallery = [...rows.values()].find((row) => row.tenantId === tenantId)!;
    const tenant = tenantId === TENANT_A.id ? TENANT_A : TENANT_B;
    const tx = {
      select: () => ({ from: (table: unknown) => ({ where: () => {
        const result = table === tenants ? [{ status: "active", driveVerificationCode: tenant.code }]
          : table === galleries ? (gallery.status === "PROCESSING" || gallery.status === "FAILED" ? [{ ...gallery }] : [])
            : [{ value: 0 }];
        return Object.assign(Promise.resolve(result), { limit: async () => result });
      } }) }),
      update: (table: unknown) => ({ set: (values: Partial<GalleryRow>) => ({ where: () => {
        if (table === galleries) Object.assign(gallery, values);
        return Object.assign(Promise.resolve([]), { returning: async () => [{ id: gallery.id }] });
      } }) }),
      insert: (table: unknown) => ({ values: (values: { type?: string; metadata?: unknown }) => {
        if (table === galleryPhotos) return { onConflictDoUpdate: () => ({ returning: async () => [{ id: `photo-${Math.random()}` }] }) };
        if (table === galleryEvents) events.push({ tenantId, type: values.type!, metadata: values.metadata });
        if (table === outboxEvents) throw new Error("no outbox writes expected");
        return Promise.resolve([]);
      } }),
    };
    return operation(tx);
  });
}

beforeEach(() => {
  rows = new Map();
  events = [];
  downloads = [];
  resetDriveAuthCache();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("DRIVE_DOWNLOAD_PACE_MS", "0");
  vi.stubEnv("GOOGLE_DRIVE_API_KEY", "");
  vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_KEY_FILE", "");
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_KEY_B64", Buffer.from(JSON.stringify({ type: "service_account", client_email: "importer@proof.iam.gserviceaccount.com", private_key: privateKey })).toString("base64"));
  const photos = [1, 2].map((n) => ({ id: `file-${n}`, name: `IMG_000${n}.jpg`, mimeType: "image/jpeg", size: "100", modifiedTime: "2026-10-01T00:00:00Z", md5Checksum: `md5-${n}`, imageMediaMetadata: { width: 64, height: 48 } }));
  const marker = { id: "marker-a", name: `frameselect-${TENANT_A.code}`, mimeType: "application/vnd.google-apps.document", modifiedTime: "2026-10-01T00:00:00Z", trashed: false };
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = new URL(String(input));
    if (url.hostname === "oauth2.googleapis.com") return json({ access_token: "proof-token", expires_in: 3600 });
    // The shared service account reads FOLDER_A no matter which studio asks: Drive knows nothing about tenants.
    if (url.pathname === `/drive/v3/files/${FOLDER_A}`) return json(url.searchParams.get("fields") === "parents" ? { parents: ["root-of-studio-a"] } : { id: FOLDER_A, mimeType: "application/vnd.google-apps.folder" });
    if (url.pathname === "/drive/v3/files") {
      const q = url.searchParams.get("q") ?? "";
      if (!q.startsWith(`'${FOLDER_A}' in parents`)) return json({ files: [] });
      return json({ files: q.includes("name contains 'frameselect'") ? [marker] : [...photos, marker] });
    }
    if (url.searchParams.get("alt") === "media") {
      downloads.push(url.pathname);
      return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { status: 200 });
    }
    throw new Error(`unexpected fetch: ${url.href}`);
  });
  mocks.process.mockImplementation(async ({ file }: { file: { id: string } }) => { await (await downloadDriveFile(file.id)).arrayBuffer(); });
  fakeDb();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetDriveAuthCache();
});

describe("H4 / P1 regression: one service account, two studios, one folder", () => {
  it("studio A (marker owner) imports its folder; studio B is refused before any download", async () => {
    rows.set("gallery-a", { id: "gallery-a", tenantId: TENANT_A.id, status: "PROCESSING", deletedAt: null, driveFolderId: FOLDER_A, driveResourceKey: null });
    await importGallery({ tenantId: TENANT_A.id, galleryId: "gallery-a" });
    expect(rows.get("gallery-a")!.status).toBe("READY");
    expect(downloads).toHaveLength(2);
    expect(mocks.process.mock.calls.map(([input]) => input.file.name)).toEqual(["IMG_0001.jpg", "IMG_0002.jpg"]); // the marker is not a photo

    rows.clear();
    downloads.length = 0;
    mocks.process.mockClear();
    rows.set("gallery-b", { id: "gallery-b", tenantId: TENANT_B.id, status: "PROCESSING", deletedAt: null, driveFolderId: FOLDER_A, driveResourceKey: null });
    expect(await importGallery({ tenantId: TENANT_B.id, galleryId: "gallery-b" })).toEqual({ failed: true, code: "DRIVE_FOLDER_NOT_VERIFIED" });
    const galleryB = rows.get("gallery-b")!;
    expect(galleryB.status).toBe("FAILED");
    expect(galleryB.lastImportError).toContain(`frameselect-${TENANT_B.code}`);
    expect(downloads).toEqual([]);
    expect(mocks.process).not.toHaveBeenCalled();
    expect(events.filter((event) => event.tenantId === TENANT_B.id)).toEqual([{ tenantId: TENANT_B.id, type: "IMPORT_FAILED", metadata: { code: "DRIVE_FOLDER_NOT_VERIFIED" } }]);
  });
});
