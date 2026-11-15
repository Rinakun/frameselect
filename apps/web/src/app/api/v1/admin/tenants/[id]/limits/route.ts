import { eq } from "drizzle-orm";
import { z } from "zod";
import { planLimits, platformAuditEvents } from "@frameselect/db/schema";
import { withPlatformAdmin } from "@frameselect/db";
import { requirePlatformAdmin } from "@/lib/session";
import { ok, withApi } from "@/lib/api";
type Context={params:Promise<{id:string}>};
const schema=z.object({activeGalleryLimit:z.number().int().min(1).max(10_000)});
export const PATCH=withApi(async(requestId,request:Request,context:Context)=>{const admin=await requirePlatformAdmin();const {id}=await context.params;const input=schema.parse(await request.json());const row=await withPlatformAdmin(admin.user.id,async tx=>{const [updated]=await tx.update(planLimits).set({activeGalleryLimit:input.activeGalleryLimit,updatedAt:new Date()}).where(eq(planLimits.tenantId,id)).returning();if(updated)await tx.insert(platformAuditEvents).values({tenantId:id,actorId:admin.user.id,action:"TENANT_LIMIT_UPDATED",metadata:input});return updated});return ok(row,200,requestId)});
