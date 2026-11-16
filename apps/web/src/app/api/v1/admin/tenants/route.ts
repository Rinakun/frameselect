import { createTenantSchema } from "@frameselect/contracts";
import { createOpaqueToken, isUniqueViolation, sha256 } from "@frameselect/core";
import { generateDriveVerificationCode } from "@frameselect/core/google-drive";
import { invitations, planLimits, platformAuditEvents, tenants } from "@frameselect/db/schema";
import { withPlatformAdmin } from "@frameselect/db";
import { requirePlatformAdmin } from "@/lib/session";
import { escapeHtml, sendEmail } from "@/lib/email";
import { ok, withApi } from "@/lib/api";

// A random Drive verification code (security review H4) can collide with another studio's; retry the whole transaction.
async function withFreshDriveCode<T>(operation:()=>Promise<T>):Promise<T>{for(let attempt=1;;attempt++){try{return await operation()}catch(error){if(attempt>=5||!isUniqueViolation(error,"tenants_drive_verification_code_unique"))throw error}}}


export const POST=withApi(async(requestId,request:Request)=>{const admin=await requirePlatformAdmin();const input=createTenantSchema.parse(await request.json());const token=createOpaqueToken();const result=await withFreshDriveCode(()=>withPlatformAdmin(admin.user.id,async(tx)=>{const [tenant]=await tx.insert(tenants).values({name:input.name,slug:input.slug,driveVerificationCode:generateDriveVerificationCode()}).returning();if(!tenant)throw new Error("Tenant gagal dibuat");await tx.insert(planLimits).values({tenantId:tenant.id,activeGalleryLimit:input.activeGalleryLimit});const [invitation]=await tx.insert(invitations).values({tenantId:tenant.id,email:input.ownerEmail.toLowerCase(),role:"owner",tokenHash:sha256(token),invitedBy:admin.user.id,expiresAt:new Date(Date.now()+7*86_400_000)}).returning();await tx.insert(platformAuditEvents).values({tenantId:tenant.id,actorId:admin.user.id,action:"TENANT_CREATED",metadata:{ownerEmail:input.ownerEmail.toLowerCase(),activeGalleryLimit:input.activeGalleryLimit}});return {tenant,invitation}}));const inviteUrl=`${process.env.APP_URL??"http://localhost:3000"}/invite/${token}`;await sendEmail({to:input.ownerEmail,subject:`Undangan Frameselect untuk ${input.name}`,html:`<p>Anda diundang sebagai pemilik studio <strong>${escapeHtml(input.name)}</strong>.</p><p><a href="${inviteUrl}">Terima undangan</a>. Tautan berlaku 7 hari.</p>`});return ok({...result.tenant,inviteUrl},201,requestId)});
