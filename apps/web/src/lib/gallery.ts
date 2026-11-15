const PRIVATE_GALLERY_FIELDS = new Set([
  "pinHash",
  "publicTokenHash",
  "driveFolderId",
  "driveResourceKey",
]);

export function safeGallery<T extends Record<string, unknown>>(gallery: T) {
  return Object.fromEntries(
    Object.entries(gallery).filter(([key]) => !PRIVATE_GALLERY_FIELDS.has(key)),
  ) as Omit<T, "pinHash" | "publicTokenHash" | "driveFolderId" | "driveResourceKey">;
}
