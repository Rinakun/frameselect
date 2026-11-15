import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { MAX_FILE_BYTES, MAX_IMAGE_PIXELS, MEDIA_VARIANTS, type MediaVariant } from "@frameselect/contracts";
import { AppError, mediaObjectKey } from "@frameselect/core";
import { photoDerivatives } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { downloadDriveFile, type DriveFile } from "./drive";
import { mediaBucket, r2 } from "./r2";

sharp.concurrency(1);
sharp.cache({ memory: 64, files: 0, items: 20 });

class ByteCounter extends Transform { bytes=0; override _transform(chunk:Buffer,_encoding:BufferEncoding,callback:(error?:Error|null,data?:Buffer)=>void){this.bytes+=chunk.length;callback(null,chunk)} }
class MagicGuard extends Transform {
  private checked = false;
  private pending: Buffer[] = [];
  private pendingBytes = 0;

  private allowed(buffer: Buffer) {
    const jpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const png = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const webp = buffer.length >= 12 && buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP";
    return jpeg || png || webp;
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null, data?: Buffer) => void) {
    if (this.checked) return callback(null, chunk);
    this.pending.push(chunk);
    this.pendingBytes += chunk.length;
    if (this.pendingBytes < 12) return callback();
    const buffered = Buffer.concat(this.pending);
    this.pending = [];
    this.checked = true;
    if (!this.allowed(buffered)) return callback(new AppError("INVALID_MAGIC_BYTES", "Isi file bukan JPEG, PNG, atau WebP", 422));
    callback(null, buffered);
  }

  override _flush(callback: (error?: Error | null) => void) {
    if (this.checked) return callback();
    const buffered = Buffer.concat(this.pending);
    if (!this.allowed(buffered)) return callback(new AppError("INVALID_MAGIC_BYTES", "Isi file bukan JPEG, PNG, atau WebP", 422));
    this.push(buffered);
    callback();
  }
}

export async function processPhoto(input:{tenantId:string;galleryId:string;photoId:string;file:DriveFile;checksum:string}){
  const declaredSize=Number(input.file.size??0);const sourceWidth=input.file.imageMediaMetadata?.width??0;const sourceHeight=input.file.imageMediaMetadata?.height??0;
  if(!declaredSize||declaredSize>MAX_FILE_BYTES)throw new AppError("FILE_TOO_LARGE","Ukuran file melebihi 25 MB",422);
  if(sourceWidth&&sourceHeight&&sourceWidth*sourceHeight>MAX_IMAGE_PIXELS)throw new AppError("IMAGE_TOO_LARGE","Resolusi file melebihi 60 megapiksel",422);
  const response=await downloadDriveFile(input.file.id,input.file.resourceKey);const responseLength=Number(response.headers.get("content-length")??declaredSize);if(responseLength>MAX_FILE_BYTES)throw new AppError("FILE_TOO_LARGE","Ukuran respons melebihi 25 MB",422);if(!response.body)throw new AppError("EMPTY_DRIVE_RESPONSE","Google Drive tidak mengirim isi file",502);

  const source=Readable.fromWeb(response.body as never);const guard=new MagicGuard();const image=sharp({failOn:"error",limitInputPixels:MAX_IMAGE_PIXELS}).rotate();
  const counters=new Map<MediaVariant,ByteCounter>();const uploads=Object.entries(MEDIA_VARIANTS).map(([name,config])=>{const variant=name as MediaVariant;const counter=new ByteCounter();counters.set(variant,counter);const output=image.clone().resize({width:config.width,withoutEnlargement:true,fit:"inside"}).webp({quality:config.quality,effort:4}).pipe(counter);const key=mediaObjectKey({tenantId:input.tenantId,galleryId:input.galleryId,photoId:input.photoId,checksum:input.checksum,variant});const upload=new Upload({client:r2,params:{Bucket:mediaBucket,Key:key,Body:output,ContentType:"image/webp",CacheControl:"public, max-age=31536000, immutable"},queueSize:1,partSize:5*1024*1024,leavePartsOnError:false});return {variant,key,width:Math.min(sourceWidth||config.width,config.width),height:sourceWidth&&sourceHeight?Math.round(sourceHeight*Math.min(1,config.width/sourceWidth)):config.width,done:upload.done()}});
  await Promise.all([pipeline(source,guard,image),...uploads.map(item=>item.done)]);
  const old=await withTenant(input.tenantId,async tx=>{const previous=await tx.select({key:photoDerivatives.objectKey}).from(photoDerivatives).where(eq(photoDerivatives.photoId,input.photoId));await tx.delete(photoDerivatives).where(eq(photoDerivatives.photoId,input.photoId));await tx.insert(photoDerivatives).values(uploads.map(item=>({tenantId:input.tenantId,galleryId:input.galleryId,photoId:input.photoId,variant:item.variant,objectKey:item.key,checksum:input.checksum,width:item.width,height:item.height,byteSize:counters.get(item.variant)?.bytes??0})));return previous});
  const stale=old.filter(item=>!uploads.some(current=>current.key===item.key));if(stale.length)await r2.send(new DeleteObjectsCommand({Bucket:mediaBucket,Delete:{Objects:stale.map(item=>({Key:item.key})),Quiet:true}}));
}
