import { and, eq, or, sql } from "drizzle-orm";
import { galleries, galleryPhotos, photoDerivatives, photoFeedback } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { notFound } from "@frameselect/core/errors";
import { requireTenantContext } from "@/lib/session";
import { ok, withApi } from "@/lib/api";
import { safeGallery } from "@/lib/gallery";
type Context={params:Promise<{id:string}>};
export const GET=withApi(async(requestId,_request:Request,context:Context)=>{const {membership}=await requireTenantContext();const {id}=await context.params;const data=await withTenant(membership.tenantId,async(tx)=>{const [gallery]=await tx.select().from(galleries).where(and(eq(galleries.id,id),eq(galleries.tenantId,membership.tenantId))).limit(1);if(!gallery)throw notFound();const rows=await tx.select({photoId:galleryPhotos.id,fileName:galleryPhotos.fileName,selected:photoFeedback.selected,comment:photoFeedback.comment,selectedAt:photoFeedback.selectedAt,objectKey:photoDerivatives.objectKey}).from(photoFeedback).innerJoin(galleryPhotos,eq(galleryPhotos.id,photoFeedback.photoId)).leftJoin(photoDerivatives,and(eq(photoDerivatives.photoId,galleryPhotos.id),eq(photoDerivatives.variant,"grid"))).where(and(eq(photoFeedback.galleryId,id),or(eq(photoFeedback.selected,true),sql`${photoFeedback.comment} is not null`)));return {gallery:safeGallery(gallery),results:rows.map(row=>({...row,previewUrl:row.objectKey?`${process.env.NEXT_PUBLIC_MEDIA_URL}/${row.objectKey}`:null,objectKey:undefined}))}});return ok(data,200,requestId)});
