import { createServer } from "node:http";
import IORedis from "ioredis";
import { Queue, Worker } from "bullmq";
import { dispatchOutbox } from "./outbox";
import { importGallery } from "./import-gallery";
import { purgeGallery } from "./purge";
import { expireGalleries, pruneRetainedData, recoverStaleImports } from "./lifecycle";
import { describeDriveAuth } from "./drive";

const redisUrl=process.env.REDIS_URL;if(!redisUrl)throw new Error("REDIS_URL belum dikonfigurasi");const connection=new IORedis(redisUrl,{maxRetriesPerRequest:null});const queue=new Queue("frameselect-media",{connection});const concurrency=Math.max(1,Math.min(2,Number(process.env.MEDIA_WORKER_CONCURRENCY??1)));
const worker=new Worker("frameselect-media",async job=>{const data=job.data as {tenantId:string;galleryId:string};if(!data.tenantId||!data.galleryId)throw new Error("Payload job tidak lengkap");switch(job.name){case "gallery.import":return importGallery(data);case "gallery.purge":return purgeGallery(data);default:throw new Error(`Job tidak dikenal: ${job.name}`)}},{connection,concurrency,lockDuration:10*60_000});
worker.on("completed",job=>console.info(JSON.stringify({level:"info",event:"job_completed",jobId:job.id,name:job.name})));worker.on("failed",(job,error)=>console.error(JSON.stringify({level:"error",event:"job_failed",jobId:job?.id,name:job?.name,error:error.message})));
let dispatching=false;async function tick(){if(dispatching)return;dispatching=true;try{await dispatchOutbox(queue)}catch(error){console.error(JSON.stringify({level:"error",event:"outbox_dispatch_failed",error:String(error)}))}finally{dispatching=false}}
console.info(JSON.stringify({level:"info",event:"drive_auth",...describeDriveAuth()}));
let recovering=false;async function recover(){if(recovering)return;recovering=true;try{await recoverStaleImports(queue)}catch(error){console.error(JSON.stringify({level:"error",event:"import_recovery_failed",error:String(error)}))}finally{recovering=false}}
await tick();await recover();await expireGalleries();await pruneRetainedData();const dispatchTimer=setInterval(()=>void tick(),5_000);const lifecycleTimer=setInterval(()=>void expireGalleries().catch(error=>console.error(error)),60*60_000);const recoveryTimer=setInterval(()=>void recover(),60_000);const retentionTimer=setInterval(()=>void pruneRetainedData().catch(error=>console.error(error)),24*60*60_000);
const health=createServer((_request,response)=>{response.writeHead(worker.isRunning()?200:503,{"Content-Type":"application/json"});response.end(JSON.stringify({status:worker.isRunning()?"ok":"stopping",worker:"media",concurrency}))});health.listen(Number(process.env.WORKER_HEALTH_PORT??4001),"0.0.0.0");
async function shutdown(signal:string){console.info(JSON.stringify({level:"info",event:"shutdown",signal}));clearInterval(dispatchTimer);clearInterval(lifecycleTimer);clearInterval(retentionTimer);clearInterval(recoveryTimer);health.close();await worker.close();await queue.close();await connection.quit();process.exit(0)}process.on("SIGTERM",()=>void shutdown("SIGTERM"));process.on("SIGINT",()=>void shutdown("SIGINT"));
