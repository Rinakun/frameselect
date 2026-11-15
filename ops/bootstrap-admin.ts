import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { hashSecret } from "@frameselect/core";
import { account, user } from "@frameselect/db/schema";
import { withPlatformAdmin } from "@frameselect/db";

const [emailArg,passwordArg,nameArg]=process.argv.slice(2);const email=emailArg?.trim().toLowerCase();const password=passwordArg;const name=nameArg?.trim()||"Platform Admin";
if(!email||!email.includes("@")||!password||password.length<10){console.error("Penggunaan: pnpm admin:bootstrap admin@example.com 'kata-sandi-min-10' 'Nama Admin'");process.exit(1)}
await withPlatformAdmin("bootstrap",async tx=>{const existing=await tx.execute<{id:string}>(sql`select id from users where lower(email)=lower(${email}) limit 1`);if(existing.rows[0]){await tx.update(user).set({platformRole:"platform_admin",emailVerified:true}).where(eq(user.id,existing.rows[0].id));console.info(`Akun ${email} dipromosikan menjadi platform_admin`);return}const userId=randomUUID();await tx.insert(user).values({id:userId,name,email,emailVerified:true,platformRole:"platform_admin"});await tx.insert(account).values({id:randomUUID(),accountId:userId,providerId:"credential",userId,password:await hashSecret(password)});console.info(`Platform admin ${email} berhasil dibuat`)});process.exit(0);
