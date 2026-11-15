import { and, count, desc, eq, notInArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { createGallerySchema } from "@frameselect/contracts";
import { createGalleryToken, extractDriveFolderId, extractDriveResourceKey, hashSecret, sha256 } from "@frameselect/core";
import { galleries, galleryEvents, planLimits } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { AppError } from "@frameselect/core";
import { requireTenantContext } from "@/lib/session";
import { validatePublicDriveFolder } from "@/lib/drive";
import { ok, withApi } from "@/lib/api";
import { safeGallery } from "@/lib/gallery";

function tokenFor(id: string) { const secret=process.env.CLIENT_SESSION_SECRET; if(!secret) throw new Error("CLIENT_SESSION_SECRET belum dikonfigurasi"); return createGalleryToken(id,secret); }

export const GET=withApi(async(requestId)=>{const {membership}=await requireTenantContext();const rows=await withTenant(membership.tenantId,(tx)=>tx.select({id:galleries.id,title:galleries.title,clientName:galleries.clientName,status:galleries.status,photoCount:galleries.photoCount,processedCount:galleries.processedCount,failedCount:galleries.failedCount,maxSelections:galleries.maxSelections,revision:galleries.revision,expiresAt:galleries.expiresAt,submittedAt:galleries.submittedAt,createdAt:galleries.createdAt}).from(galleries).where(notInArray(galleries.status,["DELETED"])).orderBy(desc(galleries.createdAt)));return ok(rows.map(row=>({...row,publicUrl:`${process.env.APP_URL??"http://localhost:3000"}/g/${tokenFor(row.id)}`})),200,requestId)});

export const POST=withApi(async(requestId,request:Request)=>{const {session,membership}=await requireTenantContext();const input=createGallerySchema.parse(await request.json());const folderId=extractDriveFolderId(input.driveFolderUrl);const resourceKey=extractDriveResourceKey(input.driveFolderUrl);await validatePublicDriveFolder(folderId,resourceKey);const galleryId=randomUUID();const token=tokenFor(galleryId);const pinHash=await hashSecret(input.pin);const expiresAt=input.expiresAt??new Date(Date.now()+30*86_400_000);if(expiresAt.getTime()>Date.now()+90*86_400_000)throw new AppError("EXPIRY_TOO_LONG","Masa berlaku maksimal 90 hari",422);
const gallery=await withTenant(membership.tenantId,async(tx)=>{const [usage]=await tx.select({active:count()}).from(galleries).where(and(eq(galleries.tenantId,membership.tenantId),notInArray(galleries.status,["EXPIRED","DELETED"])));const [limits]=await tx.select().from(planLimits).where(eq(planLimits.tenantId,membership.tenantId)).limit(1);const limit=limits?.activeGalleryLimit??10;if((usage?.active??0)>=limit)throw new AppError("ACTIVE_GALLERY_LIMIT","Batas galeri aktif tenant telah tercapai",409,{limit});const [created]=await tx.insert(galleries).values({id:galleryId,tenantId:membership.tenantId,title:input.title,clientName:input.clientName,clientEmail:input.clientEmail||null,notes:input.notes,publicTokenHash:sha256(token),pinHash,driveFolderId:folderId,driveResourceKey:resourceKey,maxSelections:input.maxSelections,expiresAt}).returning();await tx.insert(galleryEvents).values({tenantId:membership.tenantId,galleryId,type:"GALLERY_CREATED",actor:"photographer",actorId:session.user.id,metadata:{maxSelections:input.maxSelections}});return created;});if(!gallery)throw new Error("Galeri gagal dibuat");return ok({...safeGallery(gallery),publicUrl:`${process.env.APP_URL??"http://localhost:3000"}/g/${token}`},201,requestId)});
