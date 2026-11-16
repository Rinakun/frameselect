import { randomUUID } from "node:crypto";
import { count } from "drizzle-orm";
import { afterAll, beforeEach, expect, it } from "vitest";
import { activeGalleryCount, activeGalleryFilter } from "../../../apps/web/src/lib/gallery-usage";
import { withPlatformAdmin, withTenant } from "../src/index";
import { galleries, tenants } from "../src/schema";
import { a, b, close, owner, seed } from "./fixtures";

beforeEach(seed);
afterAll(close);

async function add(status: typeof galleries.$inferInsert.status, deleted = false) {
  const id = randomUUID();
  await owner.query(`insert into galleries(id,tenant_id,title,client_name,public_token_hash,pin_hash,drive_folder_id,max_selections,status,expires_at,deleted_at,locked_at,submitted_at)
    values($1::uuid,$2::uuid,'usage','client',$1::text,'fixture','fixture',3,$3,'2000-01-01',$4,now(),now())`,
  [id, a.tenant, status, deleted ? new Date() : null]);
}

async function counts() {
  // These are the actual predicate/expressions used by creation, the dashboard tile, and admin rows.
  const [creation] = await withTenant(a.tenant, tx => tx.select({ active: count() }).from(galleries).where(activeGalleryFilter(a.tenant)));
  const [dashboard] = await withTenant(a.tenant, tx => tx.select({ total: count(), active: activeGalleryCount(a.tenant) }).from(galleries));
  const admin = await withPlatformAdmin(a.user, tx => tx.select({ id: tenants.id, active: activeGalleryCount(tenants.id) }).from(tenants));
  expect(admin.find(row => row.id === b.tenant)?.active).toBe(1);
  return [creation?.active, dashboard?.active, admin.find(row => row.id === a.tenant)?.active];
}

it("counts 2 FAILED plus 8 READY as ten in creation, dashboard, and admin", async () => {
  await owner.query("update galleries set status='READY' where id=$1", [a.gallery]);
  for (let i = 0; i < 7; i++) await add("READY");
  for (let i = 0; i < 2; i++) await add("FAILED");
  await add("READY", true);
  await add("FAILED", true);
  await add("EXPIRED");
  await add("DELETED");
  expect(await counts()).toEqual([10, 10, 10]);
});

it("uses every active status and excludes soft deletion regardless of expiry or final markers", async () => {
  await owner.query("update galleries set status='EXPIRED' where id=$1", [a.gallery]);
  for (const status of ["DRAFT", "PROCESSING", "READY", "OPEN", "FAILED", "EXPIRED", "DELETED"] as const) {
    await add(status);
    await add(status, true);
  }
  expect(await counts()).toEqual([5, 5, 5]);
  const visible = await withTenant(a.tenant, tx => tx.select({ id: galleries.id }).from(galleries).where(activeGalleryFilter(b.tenant)));
  expect(visible).toEqual([]);
});
