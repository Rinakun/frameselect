import { and, eq, inArray } from "drizzle-orm";
import { AppError } from "@frameselect/core";
import { galleries, galleryEvents, outboxEvents } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { notFound } from "@frameselect/core/errors";
import { requireTenantContext } from "@/lib/session";
import { ok, withApi } from "@/lib/api";
type Context={params:Promise<{id:string}>};
export const POST=withApi(async(requestId,_request:Request,context:Context)=>{const {session,membership}=await requireTenantContext();const {id}=await context.params;const row=await withTenant(membership.tenantId,async(tx)=>{const [gallery]=await tx.select().from(galleries).where(and(eq(galleries.id,id),eq(galleries.tenantId,membership.tenantId))).limit(1);if(!gallery)throw notFound();if(!inArray(galleries.status,["DRAFT","READY","FAILED","OPEN"])){}if(gallery.status==="PROCESSING")throw new AppError("IMPORT_IN_PROGRESS","Galeri sedang diproses",409);await tx.update(galleries).set({status:"PROCESSING",processedCount:0,failedCount:0,lastImportError:null}).where(eq(galleries.id,id));const [outbox]=await tx.insert(outboxEvents).values({tenantId:membership.tenantId,aggregateId:id,type:"gallery.import",payload:{galleryId:id,tenantId:membership.tenantId}}).returning();await tx.insert(galleryEvents).values({tenantId:membership.tenantId,galleryId:id,type:gallery.photoCount>0?"RESYNC_REQUESTED":"IMPORT_REQUESTED",actor:"photographer",actorId:session.user.id,metadata:{outboxId:outbox?.id}});return outbox});return ok({queued:true,eventId:row?.id},202,requestId)});
