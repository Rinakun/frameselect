import { and, desc, eq } from "drizzle-orm";
import { galleries, galleryEvents } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { notFound } from "@frameselect/core/errors";
import { requireTenantContext } from "@/lib/session";
import { ok, withApi } from "@/lib/api";
type Context={params:Promise<{id:string}>};
export const GET=withApi(async(requestId,_request:Request,context:Context)=>{const {membership}=await requireTenantContext();const {id}=await context.params;const events=await withTenant(membership.tenantId,async(tx)=>{const exists=await tx.select({id:galleries.id}).from(galleries).where(and(eq(galleries.id,id),eq(galleries.tenantId,membership.tenantId))).limit(1);if(!exists[0])throw notFound();return tx.select().from(galleryEvents).where(eq(galleryEvents.galleryId,id)).orderBy(desc(galleryEvents.createdAt)).limit(200)});return ok(events,200,requestId)});
