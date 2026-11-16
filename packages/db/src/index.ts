import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

type Database = ReturnType<typeof drizzle<typeof schema>>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const globalForDb = globalThis as unknown as { frameselectPool?: pg.Pool };

function createPool(): pg.Pool {
  // `next build` meng-import route handler saat "collect page data" tanpa DATABASE_URL (mis. build Docker).
  // Pool tidak membuka koneksi sampai query pertama, jadi placeholder aman; runtime tetap fail-fast.
  const buildPhase = process.env.NEXT_PHASE === "phase-production-build";
  const connectionString = process.env.DATABASE_URL ?? (buildPhase ? "postgresql://build-placeholder@127.0.0.1:1/build" : undefined);
  if (!connectionString) throw new Error("DATABASE_URL belum dikonfigurasi");
  return new Pool({
    connectionString,
    max: Number(process.env.DATABASE_MAX_CONNECTIONS ?? 20),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: "frameselect-web",
  });
}

export const pool = globalForDb.frameselectPool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForDb.frameselectPool = pool;

export const db = drizzle(pool, { schema });

export async function withTenant<T>(
  tenantId: string,
  operation: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    return operation(transaction);
  });
}

export async function withPlatformAdmin<T>(
  actorId: string,
  operation: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('app.platform_admin', 'true', true)`);
    await transaction.execute(sql`select set_config('app.actor_id', ${actorId}, true)`);
    return operation(transaction);
  });
}

export async function lookupGalleryScope(tokenHash: string): Promise<{
  galleryId: string;
  tenantId: string;
} | null> {
  const result = await db.execute<{ gallery_id: string; tenant_id: string }>(
    sql`select * from lookup_public_gallery(${tokenHash})`,
  );
  const row = result.rows[0];
  return row ? { galleryId: row.gallery_id, tenantId: row.tenant_id } : null;
}

export async function lookupActiveMembership(
  userId: string,
  tenantId?: string,
): Promise<{
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  role: "owner" | "photographer";
} | null> {
  const result = await db.execute<{
    tenant_id: string;
    tenant_name: string;
    tenant_slug: string;
    membership_role: "owner" | "photographer";
  }>(sql`select * from lookup_active_membership(${userId}, ${tenantId ?? null}::uuid)`);
  const row = result.rows[0];
  return row
    ? {
        tenantId: row.tenant_id,
        tenantName: row.tenant_name,
        tenantSlug: row.tenant_slug,
        role: row.membership_role,
      }
    : null;
}

/**
 * First-claim tripwire (security review H4). Must run inside `withTenant`: the requesting tenant is
 * read from `app.tenant_id` by the SECURITY DEFINER function, never passed in. Returns true when a
 * non-deleted gallery of another tenant already uses the folder; the function then records a
 * `DRIVE_FOLDER_CLAIM_CONFLICT` platform audit row in the caller's transaction, so the caller must
 * commit (not throw inside the transaction) for the audit row to persist. Holds a transaction-level
 * advisory lock on the folder until the caller's transaction ends.
 */
export async function driveFolderClaimedByOtherTenant(transaction: Transaction, folderId: string, actorId: string): Promise<boolean> {
  const result = await transaction.execute<{ claimed: boolean }>(
    sql`select drive_folder_claimed_by_other_tenant(${folderId}, ${actorId}) as claimed`,
  );
  return result.rows[0]?.claimed === true;
}

export { schema };
export type { Database, Transaction };
