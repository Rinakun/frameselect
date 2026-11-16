import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, driveFolderClaimedByOtherTenant, withPlatformAdmin, withTenant } from "../src/index";
import { a, b, close, owner, seed } from "./fixtures";

// Security review H4: migration 0002 (tenants.drive_verification_code + backfill) and the
// drive_folder_claimed_by_other_tenant() first-claim tripwire. Both fixtures use the same
// drive_folder_id ("fixture-drive-folder"), i.e. the confused-deputy situation.
beforeEach(seed);
afterAll(close);

const FOLDER = "fixture-drive-folder";
const CODE_PATTERN = /^[A-HJKMNP-Z2-9]{8}$/;
const migration = readFileSync(new URL("../migrations/0002_drive_folder_verification.sql", import.meta.url), "utf8");

function pgError(error: unknown): { code?: string; message?: string } {
  const candidate = error as { cause?: unknown; code?: string; message?: string };
  return candidate.cause ? pgError(candidate.cause) : candidate;
}
const failure = (action: Promise<unknown>) => action.then(() => null, (reason: unknown) => pgError(reason));
const conflicts = async () => (await owner.query("select * from platform_audit_events where action='DRIVE_FOLDER_CLAIM_CONFLICT' order by created_at")).rows;
const claim = (tenant: string, folder = FOLDER, actor = "user-x") => withTenant(tenant, tx => driveFolderClaimedByOtherTenant(tx, folder, actor));

describe("tenants.drive_verification_code", () => {
  it("is NOT NULL varchar(8) with a unique index and the alphabet CHECK", async () => {
    const column = (await owner.query(`select is_nullable, data_type, character_maximum_length from information_schema.columns
      where table_schema='public' and table_name='tenants' and column_name='drive_verification_code'`)).rows[0];
    expect(column).toEqual({ is_nullable: "NO", data_type: "character varying", character_maximum_length: 8 });
    const index = (await owner.query("select indexdef from pg_indexes where indexname='tenants_drive_verification_code_unique'")).rows[0];
    expect(index?.indexdef).toMatch(/CREATE UNIQUE INDEX .* ON public\.tenants USING btree \(drive_verification_code\)/);
    const insertTenant = (code: string | null) => failure(owner.query("insert into tenants(id,name,slug,drive_verification_code) values($1,'x',$2,$3)", [randomUUID(), `x-${randomUUID()}`, code]));
    expect(await insertTenant(a.rows.tenants.drive_verification_code as string)).toMatchObject({ code: "23505" });
    expect(await insertTenant(null)).toMatchObject({ code: "23502" });
    expect(await insertTenant("K7Q2XMPAA")).toMatchObject({ code: "22001" }); // varchar(8)
    for (const invalid of ["K7Q2XMP", "k7q2xmpa", "K7Q2XMP0", "K7Q2XMPO", "K7Q2XMP1", "K7Q2XMPI", "K7Q2XMPL"]) {
      expect(await insertTenant(invalid), invalid).toMatchObject({ code: "23514" });
    }
    expect(await insertTenant("K7Q2XMPA")).toBeNull();
  });

  it("backfills every existing tenant with a distinct valid code (runs the migration's backfill block)", async () => {
    const backfill = migration.split("--> statement-breakpoint").find(part => part.includes("drive_verification_code IS NULL"));
    expect(backfill).toBeDefined();
    const client = await owner.connect();
    try {
      await client.query("begin");
      await client.query("alter table tenants alter column drive_verification_code drop not null");
      await client.query("update tenants set drive_verification_code = null");
      await client.query(`insert into tenants(id,name,slug) select gen_random_uuid(), 'legacy', 'legacy-' || n from generate_series(1, 300) n`);
      await client.query(backfill!);
      const codes = (await client.query("select drive_verification_code as code from tenants")).rows.map(row => row.code as string | null);
      expect(codes).toHaveLength(302);
      expect(codes.every(code => code !== null && CODE_PATTERN.test(code))).toBe(true);
      expect(new Set(codes).size).toBe(codes.length);
      await client.query("alter table tenants alter column drive_verification_code set not null");
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it("stays tenant-scoped under RLS: a studio sees only its own code", async () => {
    const rows = (await withTenant(a.tenant, tx => tx.execute(sql`select id, drive_verification_code from tenants`))).rows;
    expect(rows).toEqual([{ id: a.tenant, drive_verification_code: "AAAAAAAA" }]);
    expect((await db.execute(sql`select drive_verification_code from tenants`)).rows).toEqual([]);
  });
});

describe("drive_folder_claimed_by_other_tenant()", () => {
  it("returns true for another tenant's non-deleted gallery and writes exactly one audit row", async () => {
    expect(await claim(a.tenant, FOLDER, a.user)).toBe(true);
    const rows = await conflicts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenant_id: a.tenant, actor_id: a.user, action: "DRIVE_FOLDER_CLAIM_CONFLICT" });
    expect(rows[0].metadata).toEqual({
      folderIdSha256: createHash("sha256").update(FOLDER).digest("hex"),
      requestingTenantId: a.tenant,
      existingTenantIds: [b.tenant],
    });
    expect(JSON.stringify(rows[0].metadata)).not.toContain(FOLDER);
    // Tenants cannot read the audit row; only the platform admin can.
    expect((await withTenant(a.tenant, tx => tx.execute(sql`select * from platform_audit_events`))).rows).toEqual([]);
    expect((await withPlatformAdmin(a.user, tx => tx.execute(sql`select * from platform_audit_events where action='DRIVE_FOLDER_CLAIM_CONFLICT'`))).rows).toHaveLength(1);
  });

  it("allows a tenant to reuse its own folder and ignores unknown folders, without audit rows", async () => {
    await owner.query("update galleries set drive_folder_id='folder-only-b' where id=$1", [b.gallery]);
    expect(await claim(a.tenant)).toBe(false); // only tenant A's own gallery uses FOLDER now
    expect(await claim(b.tenant, "folder-only-b")).toBe(false);
    expect(await claim(a.tenant, "never-used-folder")).toBe(false);
    expect(await claim(a.tenant, "")).toBe(false);
    expect(await conflicts()).toEqual([]);
  });

  it.each([
    ["soft-deleted", "update galleries set deleted_at=now() where id=$1"],
    ["DELETED", "update galleries set status='DELETED' where id=$1"],
  ])("ignores another tenant's %s gallery", async (_label, statement) => {
    await owner.query(statement, [b.gallery]);
    expect(await claim(a.tenant)).toBe(false);
    expect(await conflicts()).toEqual([]);
  });

  it("still treats an EXPIRED gallery as a claim (the folder keeps belonging to that studio)", async () => {
    await owner.query("update galleries set status='EXPIRED' where id=$1", [b.gallery]);
    expect(await claim(a.tenant)).toBe(true);
  });

  it("takes the requesting tenant from app.tenant_id only and refuses to run without it", async () => {
    expect(await failure(db.execute(sql`select drive_folder_claimed_by_other_tenant(${FOLDER}, 'x')`))).toMatchObject({ code: "42501" });
    expect(await failure(withPlatformAdmin(a.user, tx => driveFolderClaimedByOtherTenant(tx, FOLDER, a.user)))).toMatchObject({ code: "42501" });
    expect(await conflicts()).toEqual([]);
  });

  it("is a narrow SECURITY DEFINER boolean function, not executable by PUBLIC", async () => {
    const fn = (await owner.query(`select p.prosecdef, p.provolatile, p.proconfig, format_type(p.prorettype, null) as returns,
      has_function_privilege('frameselect_app', p.oid, 'EXECUTE') as app_can_execute,
      exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl where acl.grantee = 0) as public_can_execute
      from pg_proc p where p.proname = 'drive_folder_claimed_by_other_tenant'`)).rows;
    expect(fn).toEqual([{ prosecdef: true, provolatile: "v", proconfig: ["search_path=public, pg_temp"], returns: "boolean", app_can_execute: true, public_can_execute: false }]);
    const client = await owner.connect();
    try {
      await client.query("begin");
      await client.query("create role frameselect_it_nobody nologin");
      await client.query("set local role frameselect_it_nobody");
      await client.query("select set_config('app.tenant_id', $1, true)", [a.tenant]);
      expect(await failure(client.query("select drive_folder_claimed_by_other_tenant($1, 'x')", [FOLDER]))).toMatchObject({ code: "42501" });
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it("serializes concurrent first claims of one folder until the first claimer commits", async () => {
    const folder = `race-${randomUUID()}`;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let firstClaimed!: () => void;
    const claimedByA = new Promise<void>(resolve => { firstClaimed = resolve; });
    const first = withTenant(a.tenant, async tx => {
      expect(await driveFolderClaimedByOtherTenant(tx, folder, a.user)).toBe(false);
      await tx.execute(sql`insert into galleries(tenant_id,title,client_name,public_token_hash,pin_hash,drive_folder_id,max_selections,expires_at)
        values(${a.tenant},'race','race',${randomUUID()},'x',${folder},1,'2099-01-01')`);
      firstClaimed();
      await gate;
    });
    await claimedByA;
    let secondDone = false;
    const second = claim(b.tenant, folder, b.user).then(result => { secondDone = true; return result; });
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(secondDone).toBe(false); // blocked on the advisory lock
    release();
    await first;
    expect(await second).toBe(true);
    expect(await conflicts()).toHaveLength(1);
  });

  it("is re-granted idempotently by ops/grants.sql", async () => {
    await owner.query(readFileSync(new URL("../../../ops/grants.sql", import.meta.url), "utf8"));
    const row = (await owner.query(`select has_function_privilege('frameselect_app', 'drive_folder_claimed_by_other_tenant(text,text)', 'EXECUTE') as ok`)).rows[0];
    expect(row.ok).toBe(true);
    expect(await claim(a.tenant)).toBe(true);
  });
});
