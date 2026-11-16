import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import pg from "pg";
import { pool, type Transaction } from "../src/index";

if (process.env.FRAMESELECT_INTEGRATION !== "disposable-postgres-18") {
  throw new Error("Use pnpm test:integration: fixtures require the disposable database runner");
}

export const owner = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL, max: 1 });
export const tables = ["tenants", "tenant_memberships", "plan_limits", "invitations", "galleries",
  "gallery_photos", "photo_derivatives", "photo_feedback", "gallery_events", "access_sessions",
  "outbox_events", "platform_audit_events"] as const;
export type Table = typeof tables[number];
export type Row = Record<string, string | number | boolean>;

function fixture(label: string) {
  const tenant = randomUUID();
  const gallery = randomUUID();
  const photos = Array.from({ length: 8 }, () => randomUUID());
  const user = `user-${label}`;
  const tokenHash = label.repeat(64);
  const rows: Record<Table, Row> = {
    tenants: { id: tenant, name: label, slug: label, drive_verification_code: label.toUpperCase().repeat(8) },
    tenant_memberships: { tenant_id: tenant, user_id: user, role: "owner" },
    plan_limits: { tenant_id: tenant, active_gallery_limit: 10 },
    invitations: { id: randomUUID(), tenant_id: tenant, email: `${label}@example.test`, token_hash: randomUUID(), invited_by: user, expires_at: "2099-01-01" },
    galleries: { id: gallery, tenant_id: tenant, title: label, client_name: label, public_token_hash: tokenHash,
      pin_hash: "fixture-pin-hash", drive_folder_id: "fixture-drive-folder", max_selections: 3, status: "OPEN", expires_at: "2099-01-01" },
    gallery_photos: { id: photos[0]!, tenant_id: tenant, gallery_id: gallery, drive_file_id: photos[0]!, file_name: "fixture.jpg",
      mime_type: "image/jpeg", byte_size: 100, modified_time: "2026-01-01", status: "ready" },
    photo_derivatives: { id: randomUUID(), tenant_id: tenant, gallery_id: gallery, photo_id: photos[0]!, variant: "thumb",
      object_key: `fixture/${label}`, checksum: "fixture", width: 480, height: 320, byte_size: 20 },
    photo_feedback: { tenant_id: tenant, gallery_id: gallery, photo_id: photos[0]!, selected: false, comment: "initial" },
    gallery_events: { id: randomUUID(), tenant_id: tenant, gallery_id: gallery, type: "FIXTURE", actor: "system" },
    access_sessions: { id: randomUUID(), tenant_id: tenant, gallery_id: gallery, token_hash: randomUUID(), ip_hash: "fixture", user_agent_hash: "fixture", expires_at: "2099-01-01" },
    outbox_events: { id: randomUUID(), tenant_id: tenant, aggregate_id: gallery, type: "fixture", payload: "{}" },
    platform_audit_events: { id: randomUUID(), tenant_id: tenant, actor_id: user, action: "FIXTURE" },
  };
  return { tenant, gallery, photos, user, tokenHash, rows };
}

export const a = fixture("a");
export const b = fixture("b");

export function insert(table: Table, row: Row) {
  return sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(row).map(key => sql.identifier(key)), sql`, `)})
    values (${sql.join(Object.values(row).map(value => sql`${value}`), sql`, `)}) returning *`;
}

export const scopeColumn = (table: Table) => sql.identifier(table === "tenants" ? "id" : "tenant_id");

export async function seed() {
  await owner.query("truncate tenants, users cascade");
  for (const f of [a, b]) {
    await owner.query("insert into users(id,name,email) values($1,$1,$2)", [f.user, `${f.user}@example.test`]);
    for (const table of tables) {
      const row = f.rows[table];
      const keys = Object.keys(row);
      await owner.query(`insert into ${table} (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
    }
    for (const id of f.photos.slice(1)) {
      await owner.query(`insert into gallery_photos (id,tenant_id,gallery_id,drive_file_id,file_name,mime_type,byte_size,modified_time,status)
        values ($1::uuid,$2::uuid,$3::uuid,$1::text,'fixture.jpg','image/jpeg',100,now(),'ready')`, [id, f.tenant, f.gallery]);
    }
  }
}

export async function close() { await Promise.all([pool.end(), owner.end()]); }

export async function galleryState(tx: Transaction, galleryId: string) {
  const result = await tx.execute(sql`select revision,max_selections,status,
    (select count(*)::int from photo_feedback where gallery_id=${galleryId} and selected) as selected_count,
    (select count(*)::int from gallery_events where gallery_id=${galleryId} and type='FEEDBACK_SAVED') as saves
    from galleries where id=${galleryId}`);
  return result.rows[0];
}
