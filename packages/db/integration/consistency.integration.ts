import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { withTenant } from "../src/index";
import { a, b, close, galleryState, owner, seed } from "./fixtures";
import { barrier, Rejection, requestImport, saveFeedback } from "./transactions";

beforeEach(seed);
afterAll(close);
const selected = (photoId: string, comment?: string) => ({ photoId, selected: true, comment });
const state = () => withTenant(a.tenant, tx => galleryState(tx, a.gallery));
const snapshot = () => withTenant(a.tenant, async tx => ({
  gallery: (await tx.execute(sql`select * from galleries where id=${a.gallery}`)).rows,
  feedback: (await tx.execute(sql`select * from photo_feedback where gallery_id=${a.gallery} order by photo_id`)).rows,
  events: (await tx.execute(sql`select * from gallery_events where gallery_id=${a.gallery} order by id`)).rows,
}));

it("keeps the SQL transaction reproductions tied to reviewed route source", () => {
  // Normalize checkout line endings; update fingerprints ONLY after checking the
  // reproduction against the route. This is not an HTTP endpoint test.
  const routes = [
    ["public/galleries/[token]/feedback/route.ts", "99864154ffaf2fd6808a9b133edf53cf5a565c15a7bcf2f5944cde3eec03622f"],
    ["galleries/[id]/import/route.ts", "a728b17291ff749d5acf9f6383be0ea6306e8b5edd4371393f277f4573e9e32e"],
  ];
  for (const [path, expected] of routes) {
    const source = readFileSync(new URL(`../../../apps/web/src/app/api/v1/${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(createHash("sha256").update(source).digest("hex"), `Review transactions.ts against ${path}`).toBe(expected);
  }
});

describe("feedback transaction", () => {
  it("persists valid feedback, increments revision once, and records one event", async () => {
    expect(await saveFeedback(a.tenant, a.gallery, 0, "valid", [selected(a.photos[0]!, "chosen")])).toEqual({ revision: 1, selectedCount: 1, idempotent: false });
    expect(await state()).toMatchObject({ revision: 1, selected_count: 1, saves: 1 });
    const data = await snapshot();
    expect(data.feedback[0]).toMatchObject({ comment: "chosen", selected: true });
    expect(Number.isFinite(Date.parse(String(data.feedback[0]?.selected_at)))).toBe(true);
  });

  it("rejects stale revisions without changing feedback, revision, timestamps, or events", async () => {
    await saveFeedback(a.tenant, a.gallery, 0, "first", [selected(a.photos[0]!)]);
    const before = await snapshot();
    await expect(saveFeedback(a.tenant, a.gallery, 0, "stale", [selected(a.photos[1]!)]))
      .rejects.toMatchObject({ code: "STALE_REVISION" });
    expect(await snapshot()).toEqual(before);
  });

  it("rolls back the entire over-quota batch, including an existing comment update", async () => {
    await saveFeedback(a.tenant, a.gallery, 0, "first", [selected(a.photos[0]!, "keep")]);
    const before = await snapshot();
    await expect(saveFeedback(a.tenant, a.gallery, 1, "over-quota", a.photos.slice(0, 4).map(id => selected(id, "rollback"))))
      .rejects.toMatchObject({ code: "SELECTION_LIMIT_EXCEEDED" });
    expect(await snapshot()).toEqual(before);
    // A rejected key was not consumed; a smaller retry can succeed.
    await saveFeedback(a.tenant, a.gallery, 1, "over-quota", [selected(a.photos[1]!)]);
    expect(await state()).toMatchObject({ revision: 2, selected_count: 2, saves: 2 });
  });

  it("rejects another gallery's photo without a partial commit", async () => {
    const before = await snapshot();
    await expect(saveFeedback(a.tenant, a.gallery, 0, "foreign-photo", [selected(a.photos[0]!), selected(b.photos[0]!)]))
      .rejects.toMatchObject({ code: "PHOTO_NOT_FOUND" });
    expect(await snapshot()).toEqual(before);
  });

  it("allows deselection and replacement at the exact quota boundary", async () => {
    await saveFeedback(a.tenant, a.gallery, 0, "fill", a.photos.slice(0, 3).map(id => selected(id)));
    await saveFeedback(a.tenant, a.gallery, 1, "replace", [selected(a.photos[3]!), { photoId: a.photos[0]!, selected: false }]);
    expect(await state()).toMatchObject({ selected_count: 3, revision: 2 });
  });

  it("applies a sequential Idempotency-Key replay once even with the original revision", async () => {
    const batch = [selected(a.photos[0]!, "once")];
    await saveFeedback(a.tenant, a.gallery, 0, "same", batch);
    const before = await snapshot();
    expect(await saveFeedback(a.tenant, a.gallery, 0, "same", batch)).toEqual({ revision: 1, selectedCount: 1, idempotent: true });
    expect(await snapshot()).toEqual(before);
    // Uniqueness is per gallery, not global.
    await saveFeedback(b.tenant, b.gallery, 0, "same", [selected(b.photos[0]!)]);
  });

  it("serializes eight competing batches and never exceeds quota after stale-revision retries", async () => {
    const meet = barrier(8);
    const first = await Promise.allSettled(a.photos.map((id, i) => saveFeedback(a.tenant, a.gallery, 0, `parallel-${i}`, [selected(id)], meet)));
    expect(first.filter(result => result.status === "fulfilled")).toHaveLength(1);
    for (const result of first) if (result.status === "rejected") expect(result.reason).toMatchObject({ code: "STALE_REVISION" });
    const outcomes = await Promise.all(a.photos.map(async (id, i) => {
      for (let attempt = 0; attempt < 10; attempt++) {
        const current = await state();
        try { return await saveFeedback(a.tenant, a.gallery, Number(current?.revision), `parallel-${i}`, [selected(id)]); }
        catch (error) {
          if (!(error instanceof Rejection)) throw error;
          if (error.code === "SELECTION_LIMIT_EXCEEDED") return error.code;
          if (error.code !== "STALE_REVISION") throw error;
        }
      }
      throw new Error("Feedback retries did not converge");
    }));
    expect(outcomes.filter(result => result === "SELECTION_LIMIT_EXCEEDED")).toHaveLength(5);
    expect(await state()).toMatchObject({ selected_count: 3, max_selections: 3, revision: 3, saves: 3 });
  });

  it("applies eight simultaneous uses of the same Idempotency-Key at most once", async () => {
    const meet = barrier(8);
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => saveFeedback(a.tenant, a.gallery, 0, "concurrent-same", [selected(a.photos[0]!)], meet)));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    for (const result of results) if (result.status === "rejected") expect(result.reason).toMatchObject({ code: "STALE_REVISION" });
    expect(await state()).toMatchObject({ revision: 1, saves: 1, selected_count: 1 });
    expect(await saveFeedback(a.tenant, a.gallery, 0, "concurrent-same", [selected(a.photos[0]!)])).toMatchObject({ idempotent: true });
  });

  it.fails("KNOWN BUG: simultaneous duplicate requests should replay successfully after waiting for the gallery lock", async () => {
    const meet = barrier(2);
    const results = await Promise.allSettled(Array.from({ length: 2 }, () => saveFeedback(a.tenant, a.gallery, 0, "duplicate-race", [selected(a.photos[0]!)], meet)));
    // Existing route reads duplicates BEFORE FOR UPDATE and never checks again.
    // Assert outside the expectation below in the normal test above that the
    // cause is STALE_REVISION, not a database/setup error. Fix belongs in apps/web.
    expect(results.every(result => result.status === "fulfilled")).toBe(true);
  });
});

describe("transactional import outbox", () => {
  it("commits one import row atomically with the gallery status and audit event", async () => {
    const outbox = await requestImport(a.tenant, a.gallery, a.user);
    expect(outbox).toMatchObject({ tenantId: a.tenant, aggregateId: a.gallery, type: "gallery.import", payload: { tenantId: a.tenant, galleryId: a.gallery }, publishedAt: null });
    const rows = await owner.query("select * from outbox_events where aggregate_id=$1 and type='gallery.import'", [a.gallery]);
    expect(rows.rows).toHaveLength(1);
    expect(await state()).toMatchObject({ status: "PROCESSING" });
    const event = await owner.query("select metadata from gallery_events where gallery_id=$1 and type='IMPORT_REQUESTED'", [a.gallery]);
    expect(event.rows).toEqual([{ metadata: { outboxId: outbox?.id } }]);
    await expect(requestImport(a.tenant, a.gallery, a.user)).rejects.toMatchObject({ code: "IMPORT_IN_PROGRESS" });
    expect((await owner.query("select id from outbox_events where type='gallery.import'")).rows).toHaveLength(1);
  });

  it("rolls back gallery, outbox, and audit together on failure after all writes", async () => {
    const before = await snapshot();
    const pendingBefore = (await owner.query("select * from outbox_events order by id")).rows;
    await expect(requestImport(a.tenant, a.gallery, a.user, true)).rejects.toMatchObject({ code: "INJECTED_FAILURE" });
    expect(await snapshot()).toEqual(before);
    expect((await owner.query("select * from outbox_events order by id")).rows).toEqual(pendingBefore);
  });
});
