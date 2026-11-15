import { and, eq, notInArray } from "drizzle-orm";
import { MAX_FILE_BYTES, MAX_IMAGE_PIXELS } from "@frameselect/contracts";
import { AppError } from "@frameselect/core";
import { galleries, galleryEvents, galleryPhotos } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { listFolder } from "./drive";
import { processPhoto } from "./media";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function retry<T>(operation: () => Promise<T>, onRetry: (attempt: number, error: unknown) => Promise<void>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try { return await operation(); }
    catch (error) {
      lastError = error;
      if (attempt < 3) {
        await onRetry(attempt, error);
        await sleep(500 * 2 ** (attempt - 1) + Math.floor(Math.random() * 350));
      }
    }
  }
  throw lastError;
}

export async function importGallery(data: { tenantId: string; galleryId: string }) {
  const gallery = await withTenant(data.tenantId, async (tx) =>
    (await tx.select().from(galleries).where(and(eq(galleries.id, data.galleryId), eq(galleries.tenantId, data.tenantId))).limit(1))[0],
  );
  if (!gallery) throw new AppError("GALLERY_NOT_FOUND", "Galeri tidak ditemukan", 404);

  try {
    const listing = await listFolder(gallery.driveFolderId, gallery.driveResourceKey);
    const driveIds = listing.images.map((file) => file.id);

    await withTenant(data.tenantId, async (tx) => {
      await tx.update(galleries).set({ photoCount: listing.images.length, processedCount: 0, failedCount: 0, lastImportError: null, status: "PROCESSING" }).where(eq(galleries.id, gallery.id));
      const missing = driveIds.length
        ? and(eq(galleryPhotos.galleryId, gallery.id), notInArray(galleryPhotos.driveFileId, driveIds))
        : eq(galleryPhotos.galleryId, gallery.id);
      await tx.update(galleryPhotos).set({ available: false, status: "unavailable" }).where(missing);
      if (listing.ignoredFolders || listing.ignoredFiles) {
        await tx.insert(galleryEvents).values({ tenantId: data.tenantId, galleryId: data.galleryId, type: "IMPORT_WARNING", actor: "system", metadata: { ignoredFolders: listing.ignoredFolders, ignoredFiles: listing.ignoredFiles } });
      }
    });

    let processed = 0;
    let failed = 0;

    for (const [index, file] of listing.images.entries()) {
      const size = Number(file.size ?? 0);
      const pixels = (file.imageMediaMetadata?.width ?? 0) * (file.imageMediaMetadata?.height ?? 0);
      const checksum = file.md5Checksum ?? `${file.modifiedTime}-${size}`;

      const prepared = await withTenant(data.tenantId, async (tx) => {
        const existing = (await tx.select().from(galleryPhotos).where(and(eq(galleryPhotos.galleryId, gallery.id), eq(galleryPhotos.driveFileId, file.id))).limit(1))[0];
        const unchanged = existing?.md5Checksum === checksum && existing.status === "ready";
        const [photo] = await tx.insert(galleryPhotos).values({
          tenantId: data.tenantId, galleryId: gallery.id, driveFileId: file.id, fileName: file.name,
          mimeType: file.mimeType, byteSize: size, width: file.imageMediaMetadata?.width,
          height: file.imageMediaMetadata?.height, modifiedTime: new Date(file.modifiedTime),
          md5Checksum: checksum, sortOrder: index, status: unchanged ? "ready" : "pending", available: true,
        }).onConflictDoUpdate({
          target: [galleryPhotos.galleryId, galleryPhotos.driveFileId],
          set: { fileName: file.name, mimeType: file.mimeType, byteSize: size, width: file.imageMediaMetadata?.width, height: file.imageMediaMetadata?.height, modifiedTime: new Date(file.modifiedTime), md5Checksum: checksum, sortOrder: index, available: true, status: unchanged ? "ready" : "pending", errorCode: null, errorMessage: null },
        }).returning();
        return { photo, unchanged };
      });

      if (!prepared.photo) continue;
      if (prepared.unchanged) {
        processed += 1;
      } else {
        try {
          if (size > MAX_FILE_BYTES) throw new AppError("FILE_TOO_LARGE", "File melebihi 25 MB", 422);
          if (pixels > MAX_IMAGE_PIXELS) throw new AppError("IMAGE_TOO_LARGE", "Foto melebihi 60 megapiksel", 422);
          await withTenant(data.tenantId, (tx) => tx.update(galleryPhotos).set({ status: "processing" }).where(eq(galleryPhotos.id, prepared.photo!.id)));
          await retry(
            () => processPhoto({ tenantId: data.tenantId, galleryId: gallery.id, photoId: prepared.photo!.id, file, checksum }),
            (attempt, error) => withTenant(data.tenantId, (tx) => tx.update(galleryPhotos).set({ retryCount: attempt, errorMessage: String(error) }).where(eq(galleryPhotos.id, prepared.photo!.id))).then(() => undefined),
          );
          await withTenant(data.tenantId, (tx) => tx.update(galleryPhotos).set({ status: "ready", errorCode: null, errorMessage: null }).where(eq(galleryPhotos.id, prepared.photo!.id)));
          processed += 1;
        } catch (error) {
          failed += 1;
          await withTenant(data.tenantId, (tx) => tx.update(galleryPhotos).set({ status: "failed", errorCode: error instanceof AppError ? error.code : "PROCESSING_FAILED", errorMessage: error instanceof Error ? error.message : "Gagal memproses foto", retryCount: 3 }).where(eq(galleryPhotos.id, prepared.photo!.id)));
        }
      }

      await withTenant(data.tenantId, (tx) => tx.update(galleries).set({ processedCount: processed, failedCount: failed }).where(eq(galleries.id, gallery.id)));
    }

    const finalStatus = processed > 0 ? "READY" : "FAILED";
    await withTenant(data.tenantId, async (tx) => {
      await tx.update(galleries).set({ status: finalStatus, processedCount: processed, failedCount: failed, lastImportError: processed ? null : "Tidak ada foto yang berhasil diproses" }).where(eq(galleries.id, gallery.id));
      await tx.insert(galleryEvents).values({ tenantId: data.tenantId, galleryId: data.galleryId, type: "IMPORT_COMPLETED", actor: "system", metadata: { processed, failed, total: listing.images.length } });
    });
  } catch (error) {
    await withTenant(data.tenantId, async (tx) => {
      await tx.update(galleries).set({ status: "FAILED", lastImportError: error instanceof Error ? error.message : "Import gagal" }).where(eq(galleries.id, gallery.id));
      await tx.insert(galleryEvents).values({ tenantId: data.tenantId, galleryId: data.galleryId, type: "IMPORT_FAILED", actor: "system", metadata: { code: error instanceof AppError ? error.code : "UNKNOWN" } });
    });
    throw error;
  }
}
