import { AppError } from "@frameselect/core";
import { classifyDriveResponse, driveFetch, driveNotSharedMessage, getDriveAuth, getServiceAccountEmail } from "@frameselect/core/google-drive";

export async function validatePublicDriveFolder(folderId: string, resourceKey?: string | null): Promise<{ name: string }> {
  let auth;
  try { auth = getDriveAuth(); } catch { throw new AppError("DRIVE_NOT_CONFIGURED", "Integrasi Google Drive belum dikonfigurasi", 503); }
  if (!auth) {
    if (process.env.NODE_ENV === "production") throw new AppError("DRIVE_NOT_CONFIGURED", "Integrasi Google Drive belum dikonfigurasi", 503);
    return { name: "Folder development" };
  }
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}`);
  url.search = new URLSearchParams({ fields: "id,name,mimeType,capabilities/canListChildren", supportsAllDrives: "true" }).toString();
  if (resourceKey && auth.kind === "api_key") url.searchParams.set("resourceKey", resourceKey);
  const response = await driveFetch(url, auth, { cache: "no-store", headers: resourceKey ? { "X-Goog-Drive-Resource-Keys": `${folderId}/${resourceKey}` } : undefined });
  if (!response.ok) {
    const failure = await classifyDriveResponse(response);
    if (failure.kind === "not_shared") throw new AppError("DRIVE_FOLDER_NOT_PUBLIC", driveNotSharedMessage(getServiceAccountEmail()), 422);
    if (failure.kind === "throttled") throw new AppError("DRIVE_THROTTLED", "Google Drive sedang membatasi permintaan. Coba lagi beberapa menit lagi.", 503, { status: failure.status });
    if (failure.status === 403 && auth.kind === "api_key") throw new AppError("DRIVE_FOLDER_NOT_PUBLIC", driveNotSharedMessage(null), 422);
    throw new AppError("DRIVE_API_ERROR", "Google Drive sedang tidak dapat dihubungi", 502, { status: failure.status });
  }
  const data = await response.json() as { name: string; mimeType: string };
  if (data.mimeType !== "application/vnd.google-apps.folder") throw new AppError("DRIVE_NOT_A_FOLDER", "Tautan harus menuju folder Google Drive", 422);
  return { name: data.name };
}
