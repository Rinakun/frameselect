import { and, eq, sql } from "drizzle-orm";
import { galleries, galleryEvents } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { notFound } from "@frameselect/core/errors";
import { requireTenantContext } from "@/lib/session";
import { ok, withApi } from "@/lib/api";
import { safeGallery } from "@/lib/gallery";
type Context={params:Promise<{id:string}>};
export const POST=withApi(async(requestId,_request:Request,context:Context)=>{const {session,membership}=await requireTenantContext();const {id}=await context.params;const row=await withTenant(membership.tenantId,async(tx)=>{const [updated]=await tx.update(galleries).set({lockedAt:null,submittedAt:null,revision:sql`${galleries.revision}+1`}).where(and(eq(galleries.id,id),eq(galleries.tenantId,membership.tenantId))).returning();if(updated)await tx.insert(galleryEvents).values({tenantId:membership.tenantId,galleryId:id,type:"GALLERY_REOPENED",actor:"photographer",actorId:session.user.id,metadata:{revision:updated.revision}});return updated});if(!row)throw notFound();return ok(safeGallery(row),200,requestId)});
