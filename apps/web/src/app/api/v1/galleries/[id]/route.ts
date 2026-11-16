import { and, eq, ne } from "drizzle-orm";
import { updateGallerySchema } from "@frameselect/contracts";
import { hashSecret } from "@frameselect/core";
import { galleries, galleryEvents, outboxEvents } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { notFound } from "@frameselect/core/errors";
import { requireTenantContext } from "@/lib/session";
import { ok, withApi } from "@/lib/api";
import { safeGallery } from "@/lib/gallery";

type Context={params:Promise<{id:string}>};
export const GET=withApi(async(requestId,_request:Request,context:Context)=>{const {membership}=await requireTenantContext();const {id}=await context.params;const row=await withTenant(membership.tenantId,async(tx)=>(await tx.select().from(galleries).where(and(eq(galleries.id,id),eq(galleries.tenantId,membership.tenantId))).limit(1))[0]);if(!row)throw notFound("Galeri tidak ditemukan");return ok(safeGallery(row),200,requestId)});

export const PATCH=withApi(async(requestId,request:Request,context:Context)=>{const {session,membership}=await requireTenantContext();const {id}=await context.params;const input=updateGallerySchema.parse(await request.json());const patch:{title?:string;clientName?:string;clientEmail?:string|null;notes?:string;maxSelections?:number;expiresAt?:Date;pinHash?:string}={...input,clientEmail:input.clientEmail||null};if(input.pin)patch.pinHash=await hashSecret(input.pin);delete (patch as {pin?:string}).pin;const row=await withTenant(membership.tenantId,async(tx)=>{const [updated]=await tx.update(galleries).set(patch).where(and(eq(galleries.id,id),eq(galleries.tenantId,membership.tenantId))).returning();if(updated)await tx.insert(galleryEvents).values({tenantId:membership.tenantId,galleryId:id,type:"GALLERY_UPDATED",actor:"photographer",actorId:session.user.id,metadata:{fields:Object.keys(input)}});return updated});if(!row)throw notFound("Galeri tidak ditemukan");return ok(safeGallery(row),200,requestId)});

export const DELETE=withApi(async(requestId,_request:Request,context:Context)=>{const {session,membership}=await requireTenantContext();const {id}=await context.params;const row=await withTenant(membership.tenantId,async(tx)=>{const [updated]=await tx.update(galleries).set({status:"DELETED",deletedAt:new Date(),lockedAt:new Date()}).where(and(eq(galleries.id,id),eq(galleries.tenantId,membership.tenantId),ne(galleries.status,"DELETED"))).returning();if(updated){const purgeAt=new Date(Date.now()+30*86_400_000);await tx.insert(galleryEvents).values({tenantId:membership.tenantId,galleryId:id,type:"GALLERY_DELETED",actor:"photographer",actorId:session.user.id,metadata:{}});await tx.insert(outboxEvents).values({tenantId:membership.tenantId,aggregateId:id,type:"gallery.purge",payload:{galleryId:id},availableAt:purgeAt})}return updated});if(!row)throw notFound();return ok({id,status:"DELETED"},200,requestId)});
