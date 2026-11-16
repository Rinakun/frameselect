import { describe, expect, it } from "vitest";
import { ACTIVE_GALLERY_STATUSES, canEdit, canImport, canPublish, canUnlock, DEFAULT_ACTIVE_GALLERY_LIMIT, GALLERY_STATUSES, IMPORTABLE_STATUSES, isActiveGallery, isGone, PURGE_DELAY_DAYS } from "./gallery-lifecycle";

const now = new Date("2026-11-16T00:00:00Z");
const flags = [false, true];
const cases = GALLERY_STATUSES.flatMap(status => flags.flatMap(deleted => flags.flatMap(locked => flags.flatMap(submitted =>
  ["past", "now", "future"].map(expiry => ({ status, deleted, locked, submitted, expiry }))))));

describe("gallery lifecycle", () => {
  it.each(cases)("$status deleted=$deleted locked=$locked submitted=$submitted expiry=$expiry", ({ status, deleted, locked, submitted, expiry }) => {
    const gallery = {
      status, deletedAt: deleted ? now : null, lockedAt: locked ? now : null, submittedAt: submitted ? now : null,
      expiresAt: new Date(now.getTime() + (expiry === "past" ? -1 : expiry === "future" ? 1 : 0)),
    };
    const gone = deleted || status === "DELETED" || status === "EXPIRED";
    const editable = !gone && expiry === "future" && !locked && !submitted;
    expect(isGone(gallery)).toBe(gone);
    expect(isActiveGallery(gallery)).toBe(!gone);
    expect(canEdit(gallery, now)).toBe(editable);
    expect(canImport(gallery, now)).toBe(editable && status !== "PROCESSING");
    expect(canPublish(gallery, now)).toBe(editable && (status === "READY" || status === "OPEN"));
    expect(canUnlock(gallery, now)).toBe(!gone && expiry === "future" && (locked || submitted));
  });

  it("keeps the explicit status sets and MVP defaults", () => {
    expect(ACTIVE_GALLERY_STATUSES).toEqual(["DRAFT", "PROCESSING", "READY", "OPEN", "FAILED"]);
    expect(IMPORTABLE_STATUSES).toEqual(["DRAFT", "READY", "FAILED", "OPEN"]);
    expect(DEFAULT_ACTIVE_GALLERY_LIMIT).toBe(10);
    expect(PURGE_DELAY_DAYS).toBe(30);
  });
});
