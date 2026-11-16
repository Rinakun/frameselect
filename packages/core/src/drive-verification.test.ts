import { describe, expect, it } from "vitest";
import { AppError } from "./errors";
import {
  checkFolderVerification,
  DRIVE_VERIFICATION_ALPHABET,
  driveFolderNotVerifiedMessage,
  driveQueryLiteral,
  driveVerificationMarkerName,
  generateDriveVerificationCode,
  isDriveVerificationCode,
  isDriveVerificationMarker,
  looksLikeDriveVerificationMarker,
  type DriveAuth,
} from "./google-drive";

// Security review H4: a folder is verified for a studio only when the folder itself or its
// direct parent contains a non-trashed `frameselect-<code>` file. Drive is a fetch stub.
const CODE = "K7Q2XMPA";
const OTHER_CODE = "ZZ9988WW";
const FOLDER = "folderClient01";
const PARENT = "folderKlien2026";
const GRANDPARENT = "folderRoot";
const auth: DriveAuth = { kind: "api_key", apiKey: "test-key" };

type DriveFile = { name: string; trashed?: boolean; mimeType?: string };
type Tree = Record<string, { parents?: string[]; children: DriveFile[]; hidden?: boolean }>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Minimal Drive: files.list with `'<id>' in parents and trashed = false and name contains 'frameselect'`, files.get(fields=parents). */
function fakeDrive(tree: Tree) {
  const calls: URL[] = [];
  const fetch = async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname === "/drive/v3/files") {
      const q = url.searchParams.get("q") ?? "";
      const match = /^'([^']+)' in parents and trashed = false and name contains 'frameselect'$/.exec(q);
      if (!match) return json({ error: { code: 400, message: "bad query", errors: [{ reason: "invalid" }] } }, 400);
      const node = tree[match[1]!];
      if (!node || node.hidden) return json({ files: [] }); // Drive returns an empty list for a folder the caller cannot see
      const files = node.children.filter((file) => !file.trashed && file.name.toLowerCase().startsWith("frameselect"));
      return json({ files: files.map((file, index) => ({ id: `f${index}`, name: file.name, trashed: false })) });
    }
    const id = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    const node = tree[id];
    if (!node || node.hidden) return json({ error: { code: 404, message: "File not found", errors: [{ reason: "notFound" }] } }, 404);
    return json(url.searchParams.get("fields") === "parents" ? (node.parents ? { parents: node.parents } : {}) : { id });
  };
  return { fetch, calls };
}

const tree = (folderChildren: DriveFile[], parentChildren: DriveFile[] = [], grandparentChildren: DriveFile[] = []): Tree => ({
  [FOLDER]: { parents: [PARENT], children: [{ name: "IMG_0001.jpg", mimeType: "image/jpeg" }, ...folderChildren] },
  [PARENT]: { parents: [GRANDPARENT], children: parentChildren },
  [GRANDPARENT]: { children: grandparentChildren },
});

describe("verification codes and marker names", () => {
  it("generates 8 characters from the unambiguous alphabet", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateDriveVerificationCode();
      expect(code).toHaveLength(8);
      expect(isDriveVerificationCode(code)).toBe(true);
      expect(code).not.toMatch(/[01OIL]/);
    }
    expect(DRIVE_VERIFICATION_ALPHABET).toHaveLength(31);
    expect(generateDriveVerificationCode(() => 0)).toBe("AAAAAAAA");
    expect(generateDriveVerificationCode((max) => max - 1)).toBe("99999999");
  });

  it("matches the marker case-insensitively with or without one extension", () => {
    expect(driveVerificationMarkerName("k7q2xmpa")).toBe("frameselect-K7Q2XMPA");
    for (const name of ["frameselect-K7Q2XMPA", "FrameSelect-k7q2xmpa.txt", "frameselect-K7Q2XMPA.docx", "  frameselect-K7Q2XMPA  "]) {
      expect(isDriveVerificationMarker(name, CODE), name).toBe(true);
    }
    for (const name of ["frameselect-K7Q2XMP", "frameselect-K7Q2XMPA-old", "frameselect-K7Q2XMPA.tar.gz", "xframeselect-K7Q2XMPA", "frameselect-ZZ9988WW", "frameselect K7Q2XMPA"]) {
      expect(isDriveVerificationMarker(name, CODE), name).toBe(false);
    }
    expect(isDriveVerificationMarker("frameselect-", "")).toBe(false);
  });

  it("recognises any studio's marker shape so it is never imported as a photo", () => {
    expect(looksLikeDriveVerificationMarker("frameselect-K7Q2XMPA.jpg")).toBe(true);
    expect(looksLikeDriveVerificationMarker("FRAMESELECT-zz9988ww")).toBe(true);
    expect(looksLikeDriveVerificationMarker("frameselect-wedding.jpg")).toBe(false);
    expect(looksLikeDriveVerificationMarker("IMG_0001.jpg")).toBe(false);
  });

  it("names the exact marker in the Indonesian guidance", () => {
    expect(driveFolderNotVerifiedMessage(CODE)).toContain("“frameselect-K7Q2XMPA”");
    expect(driveFolderNotVerifiedMessage(CODE)).toMatch(/folder induk/);
  });

  it("escapes Drive query literals", () => {
    expect(driveQueryLiteral("a'b\\c")).toBe("'a\\'b\\\\c'");
  });
});

describe("checkFolderVerification", () => {
  it("accepts a marker in the folder itself with a single listing request", async () => {
    const drive = fakeDrive(tree([{ name: "frameselect-K7Q2XMPA" }]));
    expect(await checkFolderVerification(FOLDER, CODE, auth, { fetch: drive.fetch })).toEqual({ verified: true, via: "folder" });
    expect(drive.calls).toHaveLength(1);
    const query = drive.calls[0]!;
    expect(query.searchParams.get("supportsAllDrives")).toBe("true");
    expect(query.searchParams.get("includeItemsFromAllDrives")).toBe("true");
    expect(query.searchParams.get("key")).toBe("test-key");
  });

  it("accepts a marker in the direct parent (one marker covers every client sub-folder)", async () => {
    const drive = fakeDrive(tree([], [{ name: "FrameSelect-k7q2xmpa.txt" }]));
    expect(await checkFolderVerification(FOLDER, CODE, auth, { fetch: drive.fetch })).toEqual({ verified: true, via: "parent" });
  });

  it("accepts a Google Doc titled with the marker (no extension)", async () => {
    const drive = fakeDrive(tree([{ name: "frameselect-K7Q2XMPA", mimeType: "application/vnd.google-apps.document" }]));
    expect((await checkFolderVerification(FOLDER, CODE, auth, { fetch: drive.fetch })).verified).toBe(true);
  });

  it("ignores a marker in a grandparent", async () => {
    const drive = fakeDrive(tree([], [], [{ name: "frameselect-K7Q2XMPA" }]));
    expect(await checkFolderVerification(FOLDER, CODE, auth, { fetch: drive.fetch })).toEqual({ verified: false });
  });

  it("rejects a folder that only carries another studio's marker (the confused-deputy case)", async () => {
    const drive = fakeDrive(tree([{ name: "frameselect-ZZ9988WW" }], [{ name: `frameselect-${OTHER_CODE}.txt` }]));
    expect(await checkFolderVerification(FOLDER, CODE, auth, { fetch: drive.fetch })).toEqual({ verified: false });
    expect(await checkFolderVerification(FOLDER, OTHER_CODE, auth, { fetch: drive.fetch })).toEqual({ verified: true, via: "folder" });
  });

  it("rejects a wrong or near-miss code", async () => {
    const drive = fakeDrive(tree([{ name: "frameselect-K7Q2XMPB" }, { name: "frameselect-K7Q2XMPA-copy" }]));
    expect((await checkFolderVerification(FOLDER, CODE, auth, { fetch: drive.fetch })).verified).toBe(false);
  });

  it("rejects a trashed or absent marker", async () => {
    expect((await checkFolderVerification(FOLDER, CODE, auth, { fetch: fakeDrive(tree([{ name: "frameselect-K7Q2XMPA", trashed: true }])).fetch })).verified).toBe(false);
    expect((await checkFolderVerification(FOLDER, CODE, auth, { fetch: fakeDrive(tree([])).fetch })).verified).toBe(false);
  });

  it("does not trust a listing entry Drive marks as trashed", async () => {
    const fetch = async (input: string | URL) => {
      const url = new URL(String(input));
      return url.pathname === "/drive/v3/files" ? json({ files: [{ id: "x", name: "frameselect-K7Q2XMPA", trashed: true }] }) : json({});
    };
    expect((await checkFolderVerification(FOLDER, CODE, auth, { fetch })).verified).toBe(false);
  });

  it("treats a parent the service account cannot see as having no marker", async () => {
    const hidden = tree([], [{ name: "frameselect-K7Q2XMPA" }]);
    hidden[PARENT]!.hidden = true;
    expect((await checkFolderVerification(FOLDER, CODE, auth, { fetch: fakeDrive(hidden).fetch })).verified).toBe(false);
    const parentless = tree([]);
    delete parentless[FOLDER]!.parents;
    expect((await checkFolderVerification(FOLDER, CODE, auth, { fetch: fakeDrive(parentless).fetch })).verified).toBe(false);
  });

  it("follows pagination of the folder listing", async () => {
    const fetch = async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.pathname !== "/drive/v3/files") return json({ parents: [] });
      return url.searchParams.get("pageToken") === "p2"
        ? json({ files: [{ id: "m", name: "frameselect-K7Q2XMPA" }] })
        : json({ files: [{ id: "n", name: "frameselect-notes" }], nextPageToken: "p2" });
    };
    expect(await checkFolderVerification(FOLDER, CODE, auth, { fetch })).toEqual({ verified: true, via: "folder" });
  });

  it("sends the folder resource key only for the folder's own requests", async () => {
    const drive = fakeDrive(tree([], [{ name: "frameselect-K7Q2XMPA" }]));
    const seen: { url: URL; headers: Record<string, string> }[] = [];
    const fetch = async (input: string | URL, init?: RequestInit) => {
      seen.push({ url: new URL(String(input)), headers: (init?.headers ?? {}) as Record<string, string> });
      return drive.fetch(input);
    };
    await checkFolderVerification(FOLDER, CODE, auth, { fetch, resourceKey: "rk1" });
    expect(seen).toHaveLength(3);
    expect(seen[0]!.headers["X-Goog-Drive-Resource-Keys"]).toBe(`${FOLDER}/rk1`);
    expect(seen[1]!.headers["X-Goog-Drive-Resource-Keys"]).toBe(`${FOLDER}/rk1`);
    expect(seen[2]!.headers["X-Goog-Drive-Resource-Keys"]).toBeUndefined();
  });

  it("hands non-OK folder responses to onError and maps throttling by default", async () => {
    const throttled = async () => json({ error: { code: 403, message: "x", errors: [{ reason: "rateLimitExceeded" }] } }, 403);
    const error = await checkFolderVerification(FOLDER, CODE, auth, { fetch: throttled }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "DRIVE_THROTTLED", status: 503 });
    const custom = await checkFolderVerification(FOLDER, CODE, auth, { fetch: throttled, onError: async (response) => { throw new Error(`custom ${response.status}`); } }).catch((caught: unknown) => caught);
    expect(custom).toEqual(new Error("custom 403"));
  });

  it("propagates throttling on the parent listing instead of reporting 'not verified'", async () => {
    const fetch = async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.pathname !== "/drive/v3/files") return json({ parents: [PARENT] });
      return (url.searchParams.get("q") ?? "").startsWith(`'${PARENT}'`)
        ? json({ error: { code: 403, message: "x", errors: [{ reason: "userRateLimitExceeded" }] } }, 403)
        : json({ files: [] });
    };
    await expect(checkFolderVerification(FOLDER, CODE, auth, { fetch })).rejects.toMatchObject({ code: "DRIVE_THROTTLED" });
  });
});
