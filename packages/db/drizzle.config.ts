import { defineConfig } from "drizzle-kit";

if (!process.env.MIGRATION_DATABASE_URL) {
  throw new Error("MIGRATION_DATABASE_URL wajib diisi untuk menjalankan migrasi");
}

export default defineConfig({
  schema: "./src/schema.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: { url: process.env.MIGRATION_DATABASE_URL },
  strict: true,
  verbose: true,
});
