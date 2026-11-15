import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import { galleries, galleryEvents, photoDerivatives } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { mediaBucket, r2 } from "./r2";

export async function purgeGallery(data:{tenantId:string;galleryId:string}){const prefix=`tenant/${data.tenantId}/gallery/${data.galleryId}/`;let token:string|undefined;let deleted=0;do{const page=await r2.send(new ListObjectsV2Command({Bucket:mediaBucket,Prefix:prefix,ContinuationToken:token,MaxKeys:1000}));const objects=(page.Contents??[]).flatMap(item=>item.Key?[{Key:item.Key}]:[]);if(objects.length){await r2.send(new DeleteObjectsCommand({Bucket:mediaBucket,Delete:{Objects:objects,Quiet:true}}));deleted+=objects.length}token=page.IsTruncated?page.NextContinuationToken:undefined}while(token);await withTenant(data.tenantId,async tx=>{await tx.delete(photoDerivatives).where(eq(photoDerivatives.galleryId,data.galleryId));await tx.update(galleries).set({derivativesPurgedAt:new Date()}).where(eq(galleries.id,data.galleryId));await tx.insert(galleryEvents).values({tenantId:data.tenantId,galleryId:data.galleryId,type:"DERIVATIVES_PURGED",actor:"system",metadata:{objects:deleted}})});return {deleted}}
