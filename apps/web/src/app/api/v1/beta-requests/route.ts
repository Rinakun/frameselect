import { z } from "zod";
import { AppError, hashNetworkIdentifier } from "@frameselect/core";
import { withApi, ok } from "@/lib/api";
import { escapeHtml, sendEmail } from "@/lib/email";
import { requestIp } from "@/lib/client-session";
import { fixedWindowLimit } from "@/lib/redis";
import { verifyTurnstile } from "@/lib/turnstile";

const BETA_REQUEST_LIMIT=5;const BETA_REQUEST_WINDOW_SECONDS=60*60;
const schema=z.object({name:z.string().min(2).max(120),studio:z.string().min(2).max(120),email:z.email(),monthlyGalleries:z.coerce.number().int().min(1).max(10000),workflow:z.string().max(500).optional(),turnstileToken:z.string().min(1).max(2048).optional()});
export const POST=withApi(async(requestId,request:Request)=>{const input=schema.parse(await request.json());const secret=process.env.IP_HASH_SECRET;if(!secret)throw new Error("IP_HASH_SECRET belum dikonfigurasi");const ip=requestIp(request);const rate=await fixedWindowLimit(`beta-request:${hashNetworkIdentifier(ip,secret)}`,BETA_REQUEST_LIMIT,BETA_REQUEST_WINDOW_SECONDS);if(!rate.allowed)throw new AppError("RATE_LIMITED","Terlalu banyak permintaan. Coba lagi nanti.",429,{retryAfter:rate.retryAfter});await verifyTurnstile(input.turnstileToken,ip);const inbox=process.env.BETA_INBOX_EMAIL;if(inbox)await sendEmail({to:inbox,subject:`Permintaan beta: ${input.studio}`,html:`<p><strong>${escapeHtml(input.name)}</strong> (${escapeHtml(input.email)})</p><p>Studio: ${escapeHtml(input.studio)}</p><p>Galeri/bulan: ${input.monthlyGalleries}</p><p>${escapeHtml(input.workflow??"-")}</p>`});return ok({accepted:true},202,requestId)});
