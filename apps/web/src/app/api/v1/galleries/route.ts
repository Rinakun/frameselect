import { count, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { createGallerySchema, DEFAULT_ACTIVE_GALLERY_LIMIT } from "@frameselect/contracts";
import { createGalleryToken, extractDriveFolderId, extractDriveResourceKey, hashSecret, sha256 } from "@frameselect/core";
import { galleries, galleryEvents, planLimits, tenants } from "@frameselect/db/schema";
import { driveFolderClaimedByOtherTenant, withTenant } from "@frameselect/db";
import { AppError } from "@frameselect/core";
import { requireTenantContext } from "@/lib/session";
import { validatePublicDriveFolder } from "@/lib/drive";
import { ok, withApi } from "@/lib/api";
import { safeGallery } from "@/lib/gallery";
import { activeGalleryFilter } from "@/lib/gallery-usage";

// Security review H4 (B): reveals only that another studio uses the folder, never which one.
const folderClaimed=()=>new AppError("DRIVE_FOLDER_CLAIMED","Folder Google Drive ini sudah dipakai studio lain. Hubungi admin Frameselect jika folder ini milik studio Anda.",409);

function tokenFor(id: string) { const secret=process.env.CLIENT_SESSION_SECRET; if(!secret) throw new Error("CLIENT_SESSION_SECRET belum dikonfigurasi"); return createGalleryToken(id,secret); }


export const POST=withApi(async(requestId,request:Request)=>{const {session,membership}=await requireTenantContext();const input=createGallerySchema.parse(await request.json());const folderId=extractDriveFolderId(input.driveFolderUrl);const resourceKey=extractDriveResourceKey(input.driveFolderUrl);const verificationCode=await withTenant(membership.tenantId,async(tx)=>{if(await driveFolderClaimedByOtherTenant(tx,folderId,session.user.id))return null;const [tenant]=await tx.select({code:tenants.driveVerificationCode}).from(tenants).where(eq(tenants.id,membership.tenantId)).limit(1);if(!tenant)throw new Error("Tenant tidak ditemukan");return tenant.code});if(verificationCode===null)throw folderClaimed();await validatePublicDriveFolder(folderId,resourceKey,verificationCode);const galleryId=randomUUID();const token=tokenFor(galleryId);const pinHash=await hashSecret(input.pin);const expiresAt=input.expiresAt??new Date(Date.now()+30*86_400_000);if(expiresAt.getTime()>Date.now()+90*86_400_000)throw new AppError("EXPIRY_TOO_LONG","Masa berlaku maksimal 90 hari",422);
const gallery=await withTenant(membership.tenantId,async(tx)=>{if(await driveFolderClaimedByOtherTenant(tx,folderId,session.user.id))return "claimed" as const;const [usage]=await tx.select({active:count()}).from(galleries).where(activeGalleryFilter(membership.tenantId));const [limits]=await tx.select().from(planLimits).where(eq(planLimits.tenantId,membership.tenantId)).limit(1);const limit=limits?.activeGalleryLimit??DEFAULT_ACTIVE_GALLERY_LIMIT;if((usage?.active??0)>=limit)throw new AppError("ACTIVE_GALLERY_LIMIT","Batas galeri aktif tenant telah tercapai",409,{limit});const [created]=await tx.insert(galleries).values({id:galleryId,tenantId:membership.tenantId,title:input.title,clientName:input.clientName,clientEmail:input.clientEmail||null,notes:input.notes,publicTokenHash:sha256(token),pinHash,driveFolderId:folderId,driveResourceKey:resourceKey,maxSelections:input.maxSelections,expiresAt}).returning();await tx.insert(galleryEvents).values({tenantId:membership.tenantId,galleryId,type:"GALLERY_CREATED",actor:"photographer",actorId:session.user.id,metadata:{maxSelections:input.maxSelections}});return created;});if(gallery==="claimed")throw folderClaimed();if(!gallery)throw new Error("Galeri gagal dibuat");return ok({...safeGallery(gallery),publicUrl:`${process.env.APP_URL??"http://localhost:3000"}/g/${token}`},201,requestId)});
