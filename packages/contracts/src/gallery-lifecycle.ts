export const GALLERY_STATUSES = [
  "DRAFT", "PROCESSING", "READY", "OPEN", "EXPIRED", "FAILED", "DELETED",
] as const;

export type GalleryStatus = typeof GALLERY_STATUSES[number];

/** FAILED retains its active slot until deletion or expiry; final markers do not free it. */
export const ACTIVE_GALLERY_STATUSES = ["DRAFT", "PROCESSING", "READY", "OPEN", "FAILED"] as const;
export const IMPORTABLE_STATUSES = ["DRAFT", "READY", "FAILED", "OPEN"] as const;
// PROCESSING is deliberately left to import recovery, rather than expiry cleanup.
export const EXPIRABLE_STATUSES = IMPORTABLE_STATUSES;
export const PURGE_DELAY_DAYS = 30;
export const DEFAULT_ACTIVE_GALLERY_LIMIT = 10;

export type GalleryLifecycle = {
  status: GalleryStatus;
  deletedAt: Date | null;
  lockedAt: Date | null;
  submittedAt: Date | null;
  expiresAt: Date;
};

export function isGone(gallery: Pick<GalleryLifecycle, "status" | "deletedAt">): boolean {
  return gallery.deletedAt !== null || gallery.status === "DELETED" || gallery.status === "EXPIRED";
}

export function isActiveGallery(gallery: Pick<GalleryLifecycle, "status" | "deletedAt">): boolean {
  return gallery.deletedAt === null && ACTIVE_GALLERY_STATUSES.some(status => status === gallery.status);
}

/** Lifecycle writes (import/publish) require a live gallery without either final marker.
 * Metadata PATCH intentionally uses only isGone, preserving edits to quotas and PINs after final.
 */
export function canEdit(gallery: GalleryLifecycle, now: Date): boolean {
  return !isGone(gallery) && gallery.expiresAt > now && gallery.lockedAt === null && gallery.submittedAt === null;
}

export function canImport(gallery: GalleryLifecycle, now: Date): boolean {
  return canEdit(gallery, now) && IMPORTABLE_STATUSES.some(status => status === gallery.status);
}

export function canPublish(gallery: GalleryLifecycle, now: Date): boolean {
  return canEdit(gallery, now) && (gallery.status === "READY" || gallery.status === "OPEN");
}

export function canUnlock(gallery: GalleryLifecycle, now: Date): boolean {
  return !isGone(gallery) && gallery.expiresAt > now && (gallery.lockedAt !== null || gallery.submittedAt !== null);
}
