import { and, eq, gt } from "drizzle-orm";
import { sha256 } from "@frameselect/core";
import { invitations, tenants } from "@frameselect/db/schema";
import { withPlatformAdmin } from "@frameselect/db";
import { notFound } from "@frameselect/core/errors";
import { ok, withApi } from "@/lib/api";
type Context={params:Promise<{token:string}>};
export const GET=withApi(async(requestId,_request:Request,context:Context)=>{const {token}=await context.params;const row=await withPlatformAdmin("public-invitation-lookup",async(tx)=>(await tx.select({email:invitations.email,role:invitations.role,expiresAt:invitations.expiresAt,tenantName:tenants.name}).from(invitations).innerJoin(tenants,eq(tenants.id,invitations.tenantId)).where(and(eq(invitations.tokenHash,sha256(token)),eq(invitations.status,"pending"),gt(invitations.expiresAt,new Date()))).limit(1))[0]);if(!row)throw notFound("Undangan tidak valid atau telah kedaluwarsa");return ok(row,200,requestId)});
