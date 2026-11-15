import { and, eq, inArray, sql } from "drizzle-orm";
import { withTenant } from "../src/index";
import { galleries, galleryEvents, galleryPhotos, outboxEvents } from "../src/schema";

// Mirrors the feedback/import route transactions, NOT HTTP/auth validation.
// Source fingerprints in consistency.integration.ts force review when routes change.
// afterDuplicate only controls scheduling: all competing requests finish their
// duplicate read before any request acquires the gallery lock. No SQL is mocked.
export type Feedback = { photoId: string; selected: boolean; comment?: string };
export class Rejection extends Error {
  constructor(public readonly code: string) { super(code); }
}

export function saveFeedback(tenantId: string, galleryId: string, expectedRevision: number,
  idempotencyKey: string, feedback: Feedback[], afterDuplicate?: () => Promise<void>) {
  return withTenant(tenantId, async tx => {
    const findDuplicate = async () => {
      const duplicate = await tx.execute<{ revision: number; selected_count: number }>(sql`select g.revision,
      (select count(*)::int from photo_feedback where gallery_id=${galleryId} and selected=true) selected_count
      from gallery_events e join galleries g on g.id=e.gallery_id
      where e.gallery_id=${galleryId} and e.idempotency_key=${idempotencyKey} limit 1`);
      return duplicate.rows[0] ? { revision: duplicate.rows[0].revision, selectedCount: duplicate.rows[0].selected_count, idempotent: true } : null;
    };
    const replayed = await findDuplicate();
    if (replayed) return replayed;
    await afterDuplicate?.();
    const locked = await tx.execute<{ revision: number; max_selections: number; locked_at: Date | null }>(
      sql`select revision,max_selections,locked_at from galleries where id=${galleryId} for update`);
    const gallery = locked.rows[0];
    if (!gallery) throw new Rejection("NOT_FOUND");
    // Re-check under the row lock: a concurrent request with the same key may have committed while we waited.
    const replayedUnderLock = await findDuplicate();
    if (replayedUnderLock) return replayedUnderLock;
    if (gallery.locked_at) throw new Rejection("GALLERY_LOCKED");
    if (gallery.revision !== expectedRevision) throw new Rejection("STALE_REVISION");
    const ids = feedback.map(item => item.photoId);
    const valid = await tx.select({ id: galleryPhotos.id }).from(galleryPhotos).where(and(
      eq(galleryPhotos.galleryId, galleryId), inArray(galleryPhotos.id, ids), eq(galleryPhotos.status, "ready")));
    if (valid.length !== new Set(ids).size) throw new Rejection("PHOTO_NOT_FOUND");
    for (const item of feedback) {
      await tx.execute(sql`insert into photo_feedback (tenant_id,gallery_id,photo_id,selected,comment,selected_at,created_at,updated_at)
        values (${tenantId},${galleryId},${item.photoId},${item.selected},${item.comment ?? null},${item.selected ? new Date() : null},now(),now())
        on conflict (gallery_id,photo_id) do update set selected=excluded.selected,comment=excluded.comment,
        selected_at=case when excluded.selected and not photo_feedback.selected then now() when excluded.selected then photo_feedback.selected_at else null end,updated_at=now()`);
    }
    const counted = await tx.execute<{ count: number }>(sql`select count(*)::int count from photo_feedback where gallery_id=${galleryId} and selected=true`);
    const selectedCount = counted.rows[0]?.count ?? 0;
    if (selectedCount > gallery.max_selections) throw new Rejection("SELECTION_LIMIT_EXCEEDED");
    const updated = await tx.execute<{ revision: number }>(sql`update galleries set revision=revision+1,updated_at=now() where id=${galleryId} returning revision`);
    const revision = updated.rows[0]!.revision;
    await tx.insert(galleryEvents).values({ tenantId, galleryId, type: "FEEDBACK_SAVED", actor: "client", idempotencyKey,
      metadata: { changed: feedback.length, selectedCount, revision } });
    return { revision, selectedCount, idempotent: false };
  });
}

export function requestImport(tenantId: string, galleryId: string, actorId: string, failAfterWrites = false) {
  return withTenant(tenantId, async tx => {
    const [gallery] = await tx.select().from(galleries).where(and(eq(galleries.id, galleryId), eq(galleries.tenantId, tenantId))).limit(1).for("update");
    if (!gallery) throw new Rejection("NOT_FOUND");
    if (gallery.status === "PROCESSING") throw new Rejection("IMPORT_IN_PROGRESS");
    if (!["DRAFT", "READY", "FAILED", "OPEN"].includes(gallery.status) || gallery.lockedAt || gallery.submittedAt || gallery.deletedAt || gallery.expiresAt <= new Date())
      throw new Rejection("GALLERY_NOT_IMPORTABLE");
    await tx.update(galleries).set({ status: "PROCESSING", processedCount: 0, failedCount: 0, lastImportError: null }).where(eq(galleries.id, galleryId));
    const [outbox] = await tx.insert(outboxEvents).values({ tenantId, aggregateId: galleryId, type: "gallery.import", payload: { galleryId, tenantId } }).returning();
    await tx.insert(galleryEvents).values({ tenantId, galleryId, type: gallery.photoCount > 0 ? "RESYNC_REQUESTED" : "IMPORT_REQUESTED",
      actor: "photographer", actorId, metadata: { outboxId: outbox?.id } });
    if (failAfterWrites) throw new Rejection("INJECTED_FAILURE");
    return outbox;
  });
}

export function barrier(participants: number) {
  let arrived = 0;
  let release!: () => void;
  let fail!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => { release = resolve; fail = reject; });
  const timer = setTimeout(() => fail(new Error("Concurrency barrier timed out")), 5000);
  return async () => {
    arrived += 1;
    if (arrived === participants) { clearTimeout(timer); release(); }
    await ready;
  };
}
