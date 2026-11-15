import { eq } from "drizzle-orm";
import { galleries } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { notFound } from "@frameselect/core/errors";
import { getPublicScope } from "@/lib/client-session";
import { ok, withApi } from "@/lib/api";
type Context={params:Promise<{token:string}>};
export const GET=withApi(async(requestId,_request:Request,context:Context)=>{const {token}=await context.params;const scope=await getPublicScope(token);const gallery=await withTenant(scope.tenantId,async(tx)=>(await tx.select({title:galleries.title,clientName:galleries.clientName,status:galleries.status,maxSelections:galleries.maxSelections,expiresAt:galleries.expiresAt,submittedAt:galleries.submittedAt,lockedAt:galleries.lockedAt}).from(galleries).where(eq(galleries.id,scope.galleryId)).limit(1))[0]);if(!gallery)throw notFound();return ok({...gallery,pinRequired:true},200,requestId)});
