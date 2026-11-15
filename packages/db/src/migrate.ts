import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import pg from "pg";

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error("MIGRATION_DATABASE_URL belum dikonfigurasi");

const pool = new pg.Pool({ connectionString, max: 1, application_name: "frameselect-migrate" });
try {
  await migrate(drizzle(pool), { migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)) });
  console.info("Migrasi Frameselect selesai");
} finally {
  await pool.end();
}
