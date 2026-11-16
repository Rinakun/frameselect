const statusLabels: Record<string, string> = {
  DRAFT: "Draf",
  PROCESSING: "Diproses",
  READY: "Siap dibuka",
  OPEN: "Terbuka",
  SUBMITTED: "Dikirim final",
  EXPIRED: "Kedaluwarsa",
  FAILED: "Gagal diproses",
  DELETED: "Dihapus",
};

const eventLabels: Record<string, string> = {
  GALLERY_CREATED: "Galeri dibuat",
  GALLERY_UPDATED: "Galeri diperbarui",
  GALLERY_PUBLISHED: "Galeri dibuka",
  GALLERY_REOPENED: "Pilihan dibuka kembali",
  GALLERY_DELETED: "Galeri dihapus",
  GALLERY_EXPIRED: "Galeri kedaluwarsa",
  IMPORT_REQUESTED: "Impor diminta",
  RESYNC_REQUESTED: "Sinkronisasi diminta",
  IMPORT_COMPLETED: "Impor selesai",
  IMPORT_FAILED: "Impor gagal",
  IMPORT_WARNING: "Peringatan impor",
  IMPORT_THROTTLED: "Impor menunggu batas Drive",
  IMPORT_RECOVERED: "Impor dipulihkan",
  DERIVATIVES_PURGED: "Pratinjau foto dihapus",
  PIN_VERIFIED: "PIN terverifikasi",
  PIN_BRUTE_FORCE_SUSPECTED: "Percobaan PIN mencurigakan",
  FEEDBACK_SAVED: "Pilihan dan catatan disimpan",
  SELECTION_SUBMITTED: "Pilihan final dikirim",
};

export function displayedGalleryStatus(gallery: { status: string; lockedAt: Date | string | null; submittedAt: Date | string | null }) {
  if (gallery.status === "DELETED" || gallery.status === "EXPIRED") return gallery.status;
  return gallery.lockedAt || gallery.submittedAt ? "SUBMITTED" : gallery.status;
}

export function galleryStatusLabel(status: string) {
  return statusLabels[status] ?? "Status lainnya";
}

// More specific labels for an event type, keyed by `metadata.code` (e.g. IMPORT_FAILED codes).
const eventCodeLabels: Record<string, Record<string, string>> = {
  IMPORT_FAILED: {
    DRIVE_FOLDER_NOT_VERIFIED: "Impor gagal: folder belum terverifikasi",
    DRIVE_NOT_SHARED: "Impor gagal: folder belum dibagikan",
  },
};

export function galleryEventLabel(type: string, metadata?: unknown) {
  const code = metadata && typeof metadata === "object" ? (metadata as { code?: unknown }).code : undefined;
  return (typeof code === "string" ? eventCodeLabels[type]?.[code] : undefined) ?? eventLabels[type] ?? "Aktivitas lainnya";
}
