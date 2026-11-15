import { z } from "zod";
import { withApi, ok } from "@/lib/api";
import { sendEmail } from "@/lib/email";

const schema=z.object({name:z.string().min(2).max(120),studio:z.string().min(2).max(120),email:z.email(),monthlyGalleries:z.coerce.number().int().min(1).max(10000),workflow:z.string().max(500).optional()});
export const POST=withApi(async(requestId,request:Request)=>{const input=schema.parse(await request.json());const inbox=process.env.BETA_INBOX_EMAIL;if(inbox)await sendEmail({to:inbox,subject:`Permintaan beta: ${input.studio}`,html:`<p><strong>${input.name}</strong> (${input.email})</p><p>Studio: ${input.studio}</p><p>Galeri/bulan: ${input.monthlyGalleries}</p><p>${input.workflow??"-"}</p>`});return ok({accepted:true},202,requestId)});
