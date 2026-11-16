import { and, count, eq, isNull, notInArray } from "drizzle-orm";
import { isGone, MAX_FILE_BYTES, MAX_IMAGE_PIXELS } from "@frameselect/contracts";
import { AppError, describeError, isDatabaseError, studioSafeErrorMessage } from "@frameselect/core";
import { driveFolderNotVerifiedMessage, driveVerificationMarkerName } from "@frameselect/core/google-drive";
import { galleries, galleryEvents, galleryPhotos, outboxEvents, tenants } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { checkFolderMarker, listFolder } from "./drive";
import { autoRetryDelayMs, DriveCircuitBreaker, DriveCircuitOpenError, DriveThrottledError, MAX_AUTO_RETRIES, readDriveRetryPolicy, throttledImportMessage } from "./drive-throttle";
import { processPhoto } from "./media";

const log = (level: "info" | "warn" | "error", event: string, fields: Record<string, unknown>) =>
  console[level](JSON.stringify({ level, event, ...fields }));

const processingGallery = (id: string) => and(eq(galleries.id, id), eq(galleries.status, "PROCESSING"), isNull(galleries.deletedAt));
class ImportStopped extends AppError {
  constructor() { super("IMPORT_STOPPED", "Status galeri telah berubah", 409); }
}
function requireUpdated(rows: { id: string }[]) {
  if (!rows.length) throw new ImportStopped();
}

export async function importGallery(data: { tenantId: string; galleryId: string; autoRetry?: number }) {
  const tenant = await withTenant(data.tenantId, async tx =>
    (await tx.select({ status: tenants.status, driveVerificationCode: tenants.driveVerificationCode }).from(tenants).where(eq(tenants.id, data.tenantId)).limit(1))[0]);
  if (tenant?.status !== "active") {
    log("info", "import_tenant_skipped", { galleryId: data.galleryId, tenantId: data.tenantId, status: tenant?.status });
    return { skipped: true };
  }
  const gallery = await withTenant(data.tenantId, async (tx) =>
    (await tx.select().from(galleries).where(and(eq(galleries.id, data.galleryId), eq(galleries.tenantId, data.tenantId))).limit(1))[0],
  );
  if (!gallery) throw new AppError("GALLERY_NOT_FOUND", "Galeri tidak ditemukan", 404);
  const autoRetry = Number(data.autoRetry ?? 0);
  // A scheduled retry only resumes a gallery still waiting on Drive throttling; a manual
  // resync, publish, expiry or delete in the meantime supersedes it.
  if (isGone(gallery) || gallery.status !== (autoRetry > 0 ? "FAILED" : "PROCESSING")) {
    log("info", "import_skipped", { galleryId: gallery.id, status: gallery.status, autoRetry });
    return { skipped: true };
  }

  const breaker = new DriveCircuitBreaker(readDriveRetryPolicy());
  const startedAt = Date.now();
  let downloads = 0;
  let failed = 0;

  try {
    if (autoRetry > 0) {
      // Only the explicit throttle-deferred job may claim FAILED. BullMQ retries
      // of ordinary failures must leave FAILED alone.
      requireUpdated(await withTenant(data.tenantId, tx => tx.update(galleries).set({ status: "PROCESSING" })
        .where(and(eq(galleries.id, gallery.id), eq(galleries.status, "FAILED"), isNull(galleries.deletedAt))).returning({ id: galleries.id })));
    }
    // Security review H4: the shared service account can read other studios' folders, so only a
    // folder carrying this studio's marker is imported. Nothing is listed or downloaded otherwise.
    if (!await checkFolderMarker(gallery.driveFolderId, gallery.driveResourceKey, tenant.driveVerificationCode, breaker)) {
      throw new AppError("DRIVE_FOLDER_NOT_VERIFIED", driveFolderNotVerifiedMessage(tenant.driveVerificationCode), 422, { markerName: driveVerificationMarkerName(tenant.driveVerificationCode) });
    }
    const listing = await listFolder(gallery.driveFolderId, gallery.driveResourceKey, breaker);
    const driveIds = listing.images.map((file) => file.id);

    await withTenant(data.tenantId, async (tx) => {
      requireUpdated(await tx.update(galleries).set({ photoCount: listing.images.length, processedCount: 0, failedCount: 0, lastImportError: null }).where(processingGallery(gallery.id)).returning({ id: galleries.id }));
      const missing = driveIds.length
        ? and(eq(galleryPhotos.galleryId, gallery.id), notInArray(galleryPhotos.driveFileId, driveIds))
        : eq(galleryPhotos.galleryId, gallery.id);
      await tx.update(galleryPhotos).set({ available: false, status: "unavailable" }).where(missing);
      if (listing.ignoredFolders || listing.ignoredFiles) {
        await tx.insert(galleryEvents).values({ tenantId: data.tenantId, galleryId: data.galleryId, type: "IMPORT_WARNING", actor: "system", metadata: { ignoredFolders: listing.ignoredFolders, ignoredFiles: listing.ignoredFiles } });
      }
    });

    let processed = 0;

    for (const [index, file] of listing.images.entries()) {
      const size = Number(file.size ?? 0);
      const pixels = (file.imageMediaMetadata?.width ?? 0) * (file.imageMediaMetadata?.height ?? 0);
      const checksum = file.md5Checksum ?? `${file.modifiedTime}-${size}`;

      const prepared = await withTenant(data.tenantId, async (tx) => {
        requireUpdated(await tx.update(galleries).set({ processedCount: processed, failedCount: failed }).where(processingGallery(gallery.id)).returning({ id: galleries.id }));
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
          if (downloads > 0) await breaker.pace();
          downloads += 1;
          await breaker.execute(
            async () => {
              // Recheck after pacing/backoff, before starting another download/upload.
              requireUpdated(await withTenant(data.tenantId, tx => tx.select({ id: galleries.id }).from(galleries).where(processingGallery(gallery.id)).limit(1)));
              return processPhoto({ tenantId: data.tenantId, galleryId: gallery.id, photoId: prepared.photo!.id, file, checksum });
            },
            async (attempt, error, delayMs) => {
              if (error instanceof DriveThrottledError) log("warn", "drive_throttled", { galleryId: gallery.id, photoIndex: index, attempt, delayMs, status: error.httpStatus, reason: error.reason });
              await withTenant(data.tenantId, (tx) => tx.update(galleryPhotos).set({ retryCount: attempt, errorMessage: studioSafeErrorMessage(error, "Percobaan ulang memproses foto") }).where(eq(galleryPhotos.id, prepared.photo!.id)));
            },
          );
          await withTenant(data.tenantId, (tx) => tx.update(galleryPhotos).set({ status: "ready", errorCode: null, errorMessage: null }).where(eq(galleryPhotos.id, prepared.photo!.id)));
          processed += 1;
        } catch (error) {
          if (error instanceof ImportStopped) throw error;
          // Stop the whole import: Drive is blocking us, or the folder is no longer shared.
          // The photo goes back to pending so a later resync picks it up again.
          if (error instanceof DriveCircuitOpenError || (error instanceof AppError && error.code === "DRIVE_NOT_SHARED")) {
            await withTenant(data.tenantId, (tx) => tx.update(galleryPhotos).set({ status: "pending", errorCode: error.code, errorMessage: error.message }).where(eq(galleryPhotos.id, prepared.photo!.id)));
            throw error;
          }
          failed += 1;
          await withTenant(data.tenantId, (tx) => tx.update(galleryPhotos).set({ status: "failed", errorCode: error instanceof AppError ? error.code : "PROCESSING_FAILED", errorMessage: studioSafeErrorMessage(error, "Gagal memproses foto"), retryCount: 3 }).where(eq(galleryPhotos.id, prepared.photo!.id)));
        }
      }

      requireUpdated(await withTenant(data.tenantId, (tx) => tx.update(galleries).set({ processedCount: processed, failedCount: failed }).where(processingGallery(gallery.id)).returning({ id: galleries.id })));
    }

    const finalStatus = processed > 0 ? "READY" : "FAILED";
    await withTenant(data.tenantId, async (tx) => {
      requireUpdated(await tx.update(galleries).set({ status: finalStatus, processedCount: processed, failedCount: failed, lastImportError: processed ? null : "Tidak ada foto yang berhasil diproses" }).where(processingGallery(gallery.id)).returning({ id: galleries.id }));
      await tx.insert(galleryEvents).values({ tenantId: data.tenantId, galleryId: data.galleryId, type: "IMPORT_COMPLETED", actor: "system", metadata: { processed, failed, total: listing.images.length } });
    });
    log("info", "import_finished", { galleryId: gallery.id, total: listing.images.length, processed, failed, downloads, throttleEvents: breaker.throttleEvents, durationMs: Date.now() - startedAt });
  } catch (error) {
    const stopped = () => {
      log("info", "import_stopped", { galleryId: gallery.id, reason: "gallery_changed" });
      return { skipped: true };
    };
    if (error instanceof ImportStopped) return stopped();
    if (error instanceof DriveCircuitOpenError) {
      if (!await deferThrottledImport({ tenantId: data.tenantId, galleryId: gallery.id, autoRetry, failed, error })) return stopped();
      log("warn", "import_throttled", { galleryId: gallery.id, downloads, throttleEvents: error.throttleEvents, autoRetry, durationMs: Date.now() - startedAt });
      return { throttled: true };
    }
    const changed = await withTenant(data.tenantId, async (tx) => {
      const rows = await tx.update(galleries).set({ status: "FAILED", lastImportError: studioSafeErrorMessage(error, "Import gagal") }).where(processingGallery(gallery.id)).returning({ id: galleries.id });
      if (!rows.length) return false;
      await tx.insert(galleryEvents).values({ tenantId: data.tenantId, galleryId: data.galleryId, type: "IMPORT_FAILED", actor: "system", metadata: { code: error instanceof AppError ? error.code : "UNKNOWN" } });
      return true;
    });
    if (!changed) return stopped();
    if (error instanceof AppError && error.code === "DRIVE_FOLDER_NOT_VERIFIED") {
      // An expected studio-side condition, not a job failure: no BullMQ retry, no error log.
      log("warn", "import_folder_not_verified", { galleryId: gallery.id, tenantId: data.tenantId });
      return { failed: true, code: error.code };
    }
    // BullMQ stores and the worker logs error.message; a Drizzle query error message carries
    // every bound parameter, so hand on only the SQLSTATE and driver message.
    if (isDatabaseError(error)) {
      const summary = describeError(error);
      log("error", "import_database_error", { galleryId: gallery.id, ...summary });
      throw new Error(`Database error${summary.code ? ` ${summary.code}` : ""}: ${summary.message}`);
    }
    throw error;
  }
}

/**
 * Leaves the gallery retriable after the circuit breaker opened: imported photos stay,
 * the photographer sees an Indonesian explanation, and a delayed re-import is queued
 * through the outbox (bounded by MAX_AUTO_RETRIES). Resync skips photos already ready.
 */
async function deferThrottledImport(input: { tenantId: string; galleryId: string; autoRetry: number; failed: number; error: DriveCircuitOpenError }) {
  const willRetry = input.autoRetry < MAX_AUTO_RETRIES;
  const delayMs = autoRetryDelayMs(input.autoRetry, input.error.retryAfterMs);
  const retryAt = new Date(Date.now() + delayMs);
  return withTenant(input.tenantId, async (tx) => {
    const [ready] = await tx.select({ value: count() }).from(galleryPhotos).where(and(eq(galleryPhotos.galleryId, input.galleryId), eq(galleryPhotos.status, "ready"), eq(galleryPhotos.available, true)));
    const rows = await tx.update(galleries).set({ status: "FAILED", processedCount: ready?.value ?? 0, failedCount: input.failed, lastImportError: throttledImportMessage(willRetry, delayMs) }).where(processingGallery(input.galleryId)).returning({ id: galleries.id });
    if (!rows.length) return false;
    await tx.insert(galleryEvents).values({ tenantId: input.tenantId, galleryId: input.galleryId, type: "IMPORT_THROTTLED", actor: "system", metadata: { throttleEvents: input.error.throttleEvents, autoRetry: input.autoRetry, retryAt: willRetry ? retryAt.toISOString() : null } });
    if (willRetry) {
      await tx.insert(outboxEvents).values({ tenantId: input.tenantId, aggregateId: input.galleryId, type: "gallery.import", payload: { galleryId: input.galleryId, tenantId: input.tenantId, autoRetry: input.autoRetry + 1 }, availableAt: retryAt });
    }
    return true;
  });
}
