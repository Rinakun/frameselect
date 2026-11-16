import { describe, expect, it } from "vitest";
import { displayedGalleryStatus, galleryEventLabel, galleryStatusLabel } from "../../lib/gallery-labels";

describe("studio gallery labels", () => {
  it.each(["lockedAt", "submittedAt"])("shows final submission from %s instead of OPEN", marker => {
    const status = displayedGalleryStatus({ status: "OPEN", lockedAt: null, submittedAt: null, [marker]: new Date() });
    expect(galleryStatusLabel(status)).toBe("Dikirim final");
  });

  it.each(["EXPIRED", "DELETED"])("keeps %s visible even when a lock marker exists", status => {
    expect(displayedGalleryStatus({ status, lockedAt: new Date(), submittedAt: new Date() })).toBe(status);
  });

  it("labels active status and security/import events in Indonesian", () => {
    expect(galleryStatusLabel(displayedGalleryStatus({ status: "READY", lockedAt: null, submittedAt: null }))).toBe("Siap dibuka");
    expect(galleryStatusLabel("OPEN")).toBe("Terbuka");
    expect(galleryEventLabel("PIN_VERIFIED")).toBe("PIN terverifikasi");
    expect(galleryEventLabel("IMPORT_THROTTLED")).toBe("Impor menunggu batas Drive");
    expect(galleryEventLabel("PIN_BRUTE_FORCE_SUSPECTED")).toBe("Percobaan PIN mencurigakan");
    expect(galleryEventLabel("FUTURE_EVENT")).toBe("Aktivitas lainnya");
  });

  it("labels Drive verification import failures from the event code (security review H4)", () => {
    expect(galleryEventLabel("IMPORT_FAILED", { code: "DRIVE_FOLDER_NOT_VERIFIED" })).toBe("Impor gagal: folder belum terverifikasi");
    expect(galleryEventLabel("IMPORT_FAILED", { code: "UNKNOWN" })).toBe("Impor gagal");
    expect(galleryEventLabel("IMPORT_FAILED", null)).toBe("Impor gagal");
    expect(galleryEventLabel("IMPORT_COMPLETED", { code: "DRIVE_FOLDER_NOT_VERIFIED" })).toBe("Impor selesai");
  });
});
