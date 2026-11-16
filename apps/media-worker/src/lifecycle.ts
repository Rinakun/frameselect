import type { Queue } from "bullmq";
import { EXPIRABLE_STATUSES, isGone, PURGE_DELAY_DAYS } from "@frameselect/contracts";
import { and, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { accessSessions, galleries, galleryEvents, outboxEvents, photoFeedback, platformAuditEvents } from "@frameselect/db/schema";
import { withPlatformAdmin, withTenant } from "@frameselect/db";

export async function expireGalleries(){const expired=await withPlatformAdmin("lifecycle-worker",tx=>tx.select({id:galleries.id,tenantId:galleries.tenantId}).from(galleries).where(and(inArray(galleries.status,EXPIRABLE_STATUSES),lt(galleries.expiresAt,new Date()),isNull(galleries.deletedAt))).limit(100));for(const gallery of expired){await withTenant(gallery.tenantId,async tx=>{const purgeAt=new Date(Date.now()+PURGE_DELAY_DAYS*86_400_000);await tx.update(galleries).set({status:"EXPIRED",lockedAt:new Date()}).where(eq(galleries.id,gallery.id));await tx.insert(galleryEvents).values({tenantId:gallery.tenantId,galleryId:gallery.id,type:"GALLERY_EXPIRED",actor:"system",metadata:{}});await tx.insert(outboxEvents).values({tenantId:gallery.tenantId,aggregateId:gallery.id,type:"gallery.purge",payload:{galleryId:gallery.id},availableAt:purgeAt})})}return expired.length}

export async function pruneRetainedData(){const now=Date.now();const technicalCutoff=new Date(now-90*86_400_000);const businessCutoff=new Date(now-365*86_400_000);return withPlatformAdmin("retention-worker",async tx=>{const access=await tx.delete(accessSessions).where(lt(accessSessions.createdAt,technicalCutoff)).returning({id:accessSessions.id});const feedback=await tx.delete(photoFeedback).where(lt(photoFeedback.updatedAt,businessCutoff)).returning({galleryId:photoFeedback.galleryId});const events=await tx.delete(galleryEvents).where(lt(galleryEvents.createdAt,businessCutoff)).returning({id:galleryEvents.id});const audit=await tx.delete(platformAuditEvents).where(lt(platformAuditEvents.createdAt,businessCutoff)).returning({id:platformAuditEvents.id});const outbox=await tx.delete(outboxEvents).where(and(lt(outboxEvents.createdAt,technicalCutoff),isNotNull(outboxEvents.publishedAt))).returning({id:outboxEvents.id});return {access:access.length,feedback:feedback.length,events:events.length,audit:audit.length,outbox:outbox.length}})}

export function readImportStaleMs(env: NodeJS.ProcessEnv = process.env) {
  const minutes = Number(env.IMPORT_STALE_MINUTES ?? 30);
  return (Number.isFinite(minutes) && minutes >= 1 && minutes <= 1440 ? minutes : 30) * 60_000;
}

/** Only orphaned imports are failed; BullMQ owns active jobs and their stalled retries. */
export async function recoverStaleImports(queue: Pick<Queue, "getJob">, now = new Date()) {
  const cutoff = new Date(now.getTime() - readImportStaleMs());
  const candidates = await withPlatformAdmin("import-recovery-worker", tx => tx.select({ id: galleries.id, tenantId: galleries.tenantId })
    .from(galleries).where(and(eq(galleries.status, "PROCESSING"), lt(galleries.updatedAt, cutoff), isNull(galleries.deletedAt))).limit(100));
  let recovered = 0;
  for (const candidate of candidates) {
    const changed = await withTenant(candidate.tenantId, async tx => {
      // Serialize with manual import/submit and recheck progress after taking the lock.
      const [gallery] = await tx.select().from(galleries).where(eq(galleries.id, candidate.id)).limit(1).for("update");
      if (!gallery || gallery.status !== "PROCESSING" || isGone(gallery) || gallery.updatedAt >= cutoff) return false;
      const imports = await tx.select({ id: outboxEvents.id, publishedAt: outboxEvents.publishedAt }).from(outboxEvents)
        .where(and(eq(outboxEvents.aggregateId, gallery.id), eq(outboxEvents.type, "gallery.import")));
      for (const event of imports) {
        // Includes future throttle retries: never bypass the dispatcher's available_at.
        if (!event.publishedAt) return false;
        const job = await queue.getJob(event.id);
        if (job) {
          const state = await job.getState();
          // Be conservative for unknown states and jobs waiting/delayed/active/paused.
          if (state !== "completed" && state !== "failed") return false;
        }
      }
      // updated_at advances on every imported photo through Drizzle's $onUpdate.
      // No automatic re-enqueue: manual retry keeps recovery bounded and avoids a loop.
      await tx.update(galleries).set({ status: "FAILED", lastImportError: "Impor terhenti tanpa kemajuan. Silakan sinkronkan ulang galeri." }).where(eq(galleries.id, gallery.id));
      await tx.insert(galleryEvents).values({ tenantId: candidate.tenantId, galleryId: gallery.id, type: "IMPORT_RECOVERED", actor: "system", metadata: { reason: "stale_import", lastProgressAt: gallery.updatedAt.toISOString(), staleMinutes: readImportStaleMs() / 60_000 } });
      return true;
    });
    if (changed) recovered += 1;
  }
  return recovered;
}
