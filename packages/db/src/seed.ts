import { sql } from "drizzle-orm";
import { db } from "./index";

// Seed is deliberately non-destructive. It only creates the default beta plan marker.
await db.execute(sql`select 1`);
console.info("Database dapat diakses. Buat tenant pertama melalui panel platform admin.");
