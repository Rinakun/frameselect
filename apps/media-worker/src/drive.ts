import { AppError, naturalCompare } from "@frameselect/core";
import { checkFolderVerification, classifyDriveResponse, driveFetch, driveNotSharedMessage, getDriveAuth, getServiceAccountEmail, looksLikeDriveVerificationMarker, type DriveAuth } from "@frameselect/core/google-drive";
import { MAX_GALLERY_PHOTOS } from "@frameselect/contracts";
import { DriveCircuitBreaker, DriveThrottledError } from "./drive-throttle";

export type DriveFile={id:string;name:string;mimeType:string;size?:string;modifiedTime:string;md5Checksum?:string;resourceKey?:string;imageMediaMetadata?:{width?:number;height?:number}};
const supported=new Set(["image/jpeg","image/png","image/webp"]);
const FILES_API="https://www.googleapis.com/drive/v3/files";

function auth(): DriveAuth {
  let value: DriveAuth | null;
  try { value = getDriveAuth(); }
  catch (error) { throw new AppError("DRIVE_NOT_CONFIGURED", error instanceof Error ? error.message : "Kredensial Google Drive tidak valid", 500); }
  if (!value) throw new AppError("DRIVE_NOT_CONFIGURED", "Google Drive belum dikonfigurasi (GOOGLE_SERVICE_ACCOUNT_KEY_* atau GOOGLE_DRIVE_API_KEY)", 500);
  return value;
}

/** Logs which credential the worker uses. The client email is not secret; the key never leaves memory. */
export function describeDriveAuth(): { mode: "service_account" | "api_key" | "none"; clientEmail?: string; error?: string } {
  try {
    const value = getDriveAuth();
    if (!value) return { mode: "none" };
    return value.kind === "service_account" ? { mode: "service_account", clientEmail: value.provider.clientEmail } : { mode: "api_key" };
  } catch (error) {
    return { mode: "none", error: error instanceof Error ? error.message : "invalid credentials" };
  }
}

function resourceKeyHeaders(id: string, resourceKey?: string | null): Record<string, string> | undefined {
  return resourceKey ? { "X-Goog-Drive-Resource-Keys": `${id}/${resourceKey}` } : undefined;
}

/** Converts a non-OK Drive response into a typed error the circuit breaker understands. */
export async function driveError(response: Response, code: string, label: string): Promise<never> {
  const failure = await classifyDriveResponse(response);
  if (failure.kind === "throttled") throw new DriveThrottledError(failure.status, failure.reason ?? "throttled", failure.retryAfterMs);
  if (failure.kind === "not_shared") throw new AppError("DRIVE_NOT_SHARED", driveNotSharedMessage(getServiceAccountEmail()), 422, { status: failure.status, reason: failure.reason });
  if (failure.kind === "auth") throw new AppError("DRIVE_AUTH_FAILED", "Autentikasi Google Drive ditolak", 502, { status: failure.status });
  throw new AppError(code, `${label} (${failure.status}${failure.reason ? ` ${failure.reason}` : ""})`, failure.status >= 500 ? 502 : 422, { status: failure.status, reason: failure.reason });
}

/** Security review H4: true when the folder or its direct parent holds the studio's `frameselect-<code>` marker. Throttling goes through the breaker like every other Drive call. */
export async function checkFolderMarker(folderId:string,resourceKey:string|null|undefined,code:string,breaker=new DriveCircuitBreaker()):Promise<boolean>{
  const credentials=auth();
  return breaker.execute(async()=>(await checkFolderVerification(folderId,code,credentials,{resourceKey,onError:response=>driveError(response,"DRIVE_VERIFY_FAILED","Verifikasi folder Drive gagal")})).verified);
}

export async function listFolder(folderId:string,resourceKey?:string|null,breaker=new DriveCircuitBreaker()):Promise<{images:DriveFile[];ignoredFolders:number;ignoredFiles:number}>{
  const credentials=auth();
  // files.list on a folder the service account cannot see returns 200 with no files, so check the folder first.
  await breaker.execute(async()=>{
    const url=new URL(`${FILES_API}/${encodeURIComponent(folderId)}`);
    url.search=new URLSearchParams({fields:"id,mimeType",supportsAllDrives:"true"}).toString();
    const response=await driveFetch(url,credentials,{headers:resourceKeyHeaders(folderId,resourceKey)});
    if(!response.ok)await driveError(response,"DRIVE_LIST_FAILED","Folder Drive gagal dibaca");
    const folder=await response.json() as {mimeType?:string};
    if(folder.mimeType!=="application/vnd.google-apps.folder")throw new AppError("DRIVE_NOT_A_FOLDER","Tautan harus menuju folder Google Drive",422);
  });
  const files:DriveFile[]=[];let pageToken:string|undefined;
  do{
    const params=new URLSearchParams({q:`'${folderId.replaceAll("'","\\'")}' in parents and trashed = false`,pageSize:"1000",fields:"nextPageToken,files(id,name,mimeType,size,modifiedTime,md5Checksum,resourceKey,imageMediaMetadata(width,height))",orderBy:"name_natural",supportsAllDrives:"true",includeItemsFromAllDrives:"true"});
    if(pageToken)params.set("pageToken",pageToken);
    const url=new URL(FILES_API);url.search=params.toString();
    const body=await breaker.execute(async()=>{const response=await driveFetch(url,credentials,{headers:resourceKeyHeaders(folderId,resourceKey)});if(!response.ok)await driveError(response,"DRIVE_LIST_FAILED","Drive API mengembalikan error");return await response.json() as {files:DriveFile[];nextPageToken?:string}});
    files.push(...body.files);pageToken=body.nextPageToken;
  }while(pageToken);
  // Verification markers are never photos, whatever their MIME type, and are not reported as ignored files.
  const markers=files.filter(file=>file.mimeType!=="application/vnd.google-apps.folder"&&looksLikeDriveVerificationMarker(file.name)).length;
  const images=files.filter(file=>supported.has(file.mimeType)&&!looksLikeDriveVerificationMarker(file.name)).sort((a,b)=>naturalCompare(a.name,b.name)).slice(0,MAX_GALLERY_PHOTOS);
  const folders=files.filter(file=>file.mimeType==="application/vnd.google-apps.folder").length;
  return {images,ignoredFolders:folders,ignoredFiles:Math.max(0,files.length-images.length-folders-markers)};
}

export async function downloadDriveFile(fileId:string,resourceKey?:string):Promise<Response>{
  const credentials=auth();
  const params=new URLSearchParams({alt:"media",supportsAllDrives:"true"});
  // API-key requests need the resourceKey parameter; the header covers both modes.
  if(resourceKey&&credentials.kind==="api_key")params.set("resourceKey",resourceKey);
  const url=new URL(`${FILES_API}/${encodeURIComponent(fileId)}`);url.search=params.toString();
  const response=await driveFetch(url,credentials,{headers:resourceKeyHeaders(fileId,resourceKey)});
  if(!response.ok)await driveError(response,"DRIVE_DOWNLOAD_FAILED","Unduhan Drive gagal");
  return response;
}
