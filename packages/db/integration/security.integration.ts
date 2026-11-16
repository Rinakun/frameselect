import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, lookupActiveMembership, lookupGalleryScope, pool, withPlatformAdmin, withTenant } from "../src/index";
import { a, b, close, insert, owner, scopeColumn, seed, tables } from "./fixtures";

beforeEach(seed);
afterAll(close);

function pgError(error: unknown): { code?: string; message?: string } {
  const candidate = error as { cause?: unknown; code?: string; message?: string };
  return candidate.cause ? pgError(candidate.cause) : candidate;
}

async function denied(action: Promise<unknown>, message: RegExp) {
  const error = await action.then(() => null, (reason: unknown) => pgError(reason));
  expect(error).toMatchObject({ code: "42501" });
  expect(error?.message).toMatch(message);
}

describe("catalog security invariants", () => {
  it("runs PostgreSQL 18 as the real non-owner, non-superuser, NOBYPASSRLS runtime role", async () => {
    const role = await db.execute(sql`select current_user, rolsuper, rolbypassrls, rolcreaterole,
      current_setting('server_version_num')::int as version from pg_roles where rolname=current_user`);
    expect(role.rows[0]).toMatchObject({ current_user: "frameselect_app", rolsuper: false, rolbypassrls: false, rolcreaterole: false });
    expect(role.rows[0]?.version).toBeGreaterThanOrEqual(180000);
    expect(role.rows[0]?.version).toBeLessThan(190000);
    const owned = await db.execute(sql`select c.relname from pg_class c join pg_roles r on r.oid=c.relowner
      where c.relkind in ('r','p') and r.rolname=current_user`);
    expect(owned.rows).toEqual([]);
    const memberships = await db.execute(sql`select * from pg_auth_members where member=(select oid from pg_roles where rolname=current_user)`);
    expect(memberships.rows).toEqual([]);
  });

  it("requires RLS and explicit behavioral coverage for every tenant table discovered from the catalog", async () => {
    const result = await db.execute<{ relname: string; relrowsecurity: boolean }>(sql`
      select c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind in ('r','p') and (c.relname='tenants' or exists
        (select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='tenant_id' and not a.attisdropped))
      order by c.relname`);
    expect(result.rows.map(row => row.relname)).toEqual([...tables].sort());
    for (const row of result.rows) expect(row.relrowsecurity, row.relname).toBe(true);
  });
});

describe.each(tables)("%s tenant boundary", (table) => {
  it("hides tenant B from tenant A and hides all tenant rows without context", async () => {
    const visible = await withTenant(a.tenant, tx => tx.execute(sql`select * from ${sql.identifier(table)}`));
    if (table === "platform_audit_events") expect(visible.rows).toEqual([]);
    else {
      expect(visible.rows.length).toBeGreaterThan(0);
      for (const row of visible.rows) expect(row[table === "tenants" ? "id" : "tenant_id"]).toBe(a.tenant);
    }
    // A new physical connection has never had app.tenant_id configured.
    const client = new (await import("pg")).default.Client({ connectionString: process.env.DATABASE_URL });
    try {
      await client.connect();
      expect((await client.query("select current_setting('app.tenant_id',true) as tenant")).rows[0].tenant).toBeNull();
      expect((await client.query(`select * from ${table}`)).rows).toEqual([]);
    } finally { await client.end(); }
    // The pooled connection also loses transaction-local context after commit.
    expect((await db.execute(sql`select * from ${sql.identifier(table)}`)).rows).toEqual([]);
  });

  it("rejects inserting a tenant B row with an RLS error", async () => {
    await denied(withTenant(a.tenant, tx => tx.execute(insert(table, b.rows[table]))), /row-level security/);
  });

  it("cannot update or delete existing tenant B rows", async () => {
    const before = (await owner.query(`select * from ${table} where ${table === "tenants" ? "id" : "tenant_id"}=$1`, [b.tenant])).rows;
    const update = withTenant(a.tenant, tx => tx.execute(sql`update ${sql.identifier(table)} set ${scopeColumn(table)}=${b.tenant}
      where ${scopeColumn(table)}=${b.tenant} returning *`));
    if (table === "gallery_events") await denied(update, /permission denied for table gallery_events/);
    else expect((await update).rows).toEqual([]);
    const deleted = await withTenant(a.tenant, tx => tx.execute(sql`delete from ${sql.identifier(table)} where ${scopeColumn(table)}=${b.tenant} returning *`));
    expect(deleted.rows).toEqual([]);
    const after = (await owner.query(`select * from ${table} where ${table === "tenants" ? "id" : "tenant_id"}=$1`, [b.tenant])).rows;
    expect(after).toEqual(before);
  });

  it("cannot transfer a tenant A row into tenant B", async () => {
    const update = withTenant(a.tenant, tx => tx.execute(sql`update ${sql.identifier(table)} set ${scopeColumn(table)}=${b.tenant}
      where ${scopeColumn(table)}=${a.tenant} returning *`));
    if (table === "gallery_events") await denied(update, /permission denied/);
    else if (table === "platform_audit_events") expect((await update).rows).toEqual([]);
    else await denied(update, /row-level security/);
  });

  it("allows the platform-admin policy to see both tenants and resets it on commit and rollback", async () => {
    const rows = await withPlatformAdmin(a.user, async tx => {
      const settings = await tx.execute(sql`select current_setting('app.actor_id') actor, current_setting('app.platform_admin') admin`);
      expect(settings.rows[0]).toEqual({ actor: a.user, admin: "true" });
      return (await tx.execute(sql`select * from ${sql.identifier(table)}`)).rows;
    });
    expect(new Set(rows.map(row => row[table === "tenants" ? "id" : "tenant_id"]))).toEqual(new Set([a.tenant, b.tenant]));
    expect((await db.execute(sql`select * from ${sql.identifier(table)}`)).rows).toEqual([]);
    await expect(withPlatformAdmin(a.user, async tx => {
      expect((await tx.execute(sql`select * from ${sql.identifier(table)}`)).rows.length).toBeGreaterThan(0);
      throw new Error("rollback admin");
    })).rejects.toThrow("rollback admin");
    expect((await db.execute(sql`select * from ${sql.identifier(table)}`)).rows).toEqual([]);
  });
});

it("enforces append-only events and admin-only audit writes and retention", async () => {
  await expect(withTenant(a.tenant, async tx => {
    expect((await tx.execute(sql`delete from gallery_events returning id`)).rows).toEqual([]);
    await tx.execute(sql`insert into gallery_events(tenant_id,gallery_id,type,actor) values(${a.tenant},${a.gallery},'APPEND_TEST','client')`);
  })).resolves.toBeUndefined();
  await denied(withTenant(a.tenant, tx => tx.execute(sql`insert into platform_audit_events(tenant_id,actor_id,action) values(${a.tenant},${a.user},'DENIED')`)), /row-level security/);
  await withPlatformAdmin(a.user, async tx => {
    expect((await tx.execute(sql`delete from gallery_events returning id`)).rows).toHaveLength(3);
    await tx.execute(sql`insert into platform_audit_events(actor_id,action) values(${a.user},'GLOBAL')`);
    expect((await tx.execute(sql`update platform_audit_events set action='UPDATED' returning id`)).rows).toHaveLength(3);
    expect((await tx.execute(sql`delete from platform_audit_events returning id`)).rows).toHaveLength(3);
  });
  await denied(withPlatformAdmin(a.user, tx => tx.execute(sql`update gallery_events set type='MUTATION'`)), /permission denied/);
});

it("does not leak tenant or admin context when pooled connections are reused", async () => {
  await Promise.all(Array.from({ length: 8 }, (_, i) => i % 2
    ? withTenant(a.tenant, tx => tx.execute(sql`select pg_sleep(0.02)`))
    : withPlatformAdmin(a.user, tx => tx.execute(sql`select pg_sleep(0.02)`))));
  const clients = await Promise.all(Array.from({ length: 8 }, () => pool.connect()));
  try {
    for (const client of clients) {
      const settings = (await client.query("select current_setting('app.tenant_id',true) tenant, current_setting('app.platform_admin',true) admin, current_setting('app.actor_id',true) actor")).rows[0];
      for (const value of Object.values(settings)) expect([null, ""]).toContain(value);
      expect((await client.query("select * from galleries")).rows).toEqual([]);
    }
  } finally { clients.forEach(client => client.release()); }
});

describe("narrow SECURITY DEFINER lookups", () => {
  it("public lookup returns only gallery_id and tenant_id and the helper preserves that contract", async () => {
    const result = await db.execute(sql`select * from lookup_public_gallery(${b.tokenHash})`);
    expect(result.rows).toEqual([{ gallery_id: b.gallery, tenant_id: b.tenant }]);
    expect(Object.keys(result.rows[0]!).sort()).toEqual(["gallery_id", "tenant_id"]);
    expect(await lookupGalleryScope(b.tokenHash)).toEqual({ galleryId: b.gallery, tenantId: b.tenant });
    expect(await lookupGalleryScope("missing")).toBeNull();
    expect((await db.execute(sql`select * from galleries`)).rows).toEqual([]);
  });

  it.each(["DELETED", "EXPIRED", "elapsed"])("public lookup excludes %s galleries", async condition => {
    if (condition === "elapsed") await owner.query("update galleries set expires_at=now()-interval '1 second' where id=$1", [b.gallery]);
    else await owner.query("update galleries set status=$1 where id=$2", [condition, b.gallery]);
    expect(await lookupGalleryScope(b.tokenHash)).toBeNull();
  });

  it("excludes soft-deleted galleries even when their status is READY", async () => {
    await owner.query("update galleries set status='READY', deleted_at=now() where id=$1", [b.gallery]);
    expect(await lookupGalleryScope(b.tokenHash)).toBeNull();
    expect(await lookupGalleryScope(a.tokenHash)).toEqual({ galleryId: a.gallery, tenantId: a.tenant });
  });

  it("excludes suspended tenants and restores lookup after reactivation", async () => {
    await owner.query("update tenants set status='suspended' where id=$1", [b.tenant]);
    expect(await lookupGalleryScope(b.tokenHash)).toBeNull();
    expect(await lookupGalleryScope(a.tokenHash)).toEqual({ galleryId: a.gallery, tenantId: a.tenant });
    await owner.query("update tenants set status='active' where id=$1", [b.tenant]);
    expect(await lookupGalleryScope(b.tokenHash)).toEqual({ galleryId: b.gallery, tenantId: b.tenant });
  });

  it("membership requires the matching user, requested tenant, and active tenant", async () => {
    expect(await lookupActiveMembership(a.user)).toEqual({ tenantId: a.tenant, tenantName: "a", tenantSlug: "a", role: "owner" });
    expect(await lookupActiveMembership(a.user, a.tenant)).not.toBeNull();
    expect(await lookupActiveMembership(a.user, b.tenant)).toBeNull();
    expect(await lookupActiveMembership("missing")).toBeNull();
    await owner.query("update tenants set status='suspended' where id=$1", [a.tenant]);
    expect(await lookupActiveMembership(a.user)).toBeNull();
    expect((await db.execute(sql`select * from tenant_memberships`)).rows).toEqual([]);
  });
});
