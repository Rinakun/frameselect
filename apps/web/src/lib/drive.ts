import { AppError } from "@frameselect/core";
import { checkFolderVerification, classifyDriveResponse, driveFetch, driveFolderNotVerifiedMessage, driveNotSharedMessage, driveVerificationMarkerName, getDriveAuth, getServiceAccountEmail, type DriveAuth } from "@frameselect/core/google-drive";

async function driveFailure(response: Response, auth: DriveAuth): Promise<never> {
  const failure = await classifyDriveResponse(response);
  if (failure.kind === "not_shared") throw new AppError("DRIVE_FOLDER_NOT_PUBLIC", driveNotSharedMessage(getServiceAccountEmail()), 422);
  if (failure.kind === "throttled") throw new AppError("DRIVE_THROTTLED", "Google Drive sedang membatasi permintaan. Coba lagi beberapa menit lagi.", 503, { status: failure.status });
  if (failure.status === 403 && auth.kind === "api_key") throw new AppError("DRIVE_FOLDER_NOT_PUBLIC", driveNotSharedMessage(null), 422);
  throw new AppError("DRIVE_API_ERROR", "Google Drive sedang tidak dapat dihubungi", 502, { status: failure.status });
}

/**
 * Validates that the folder is readable by the service account AND carries this studio's
 * verification marker (`frameselect-<code>` in the folder or its direct parent, security review H4).
 * Only local development without any Drive credentials skips both checks; production never does.
 */
export async function validatePublicDriveFolder(folderId: string, resourceKey: string | null | undefined, verificationCode: string): Promise<{ name: string }> {
  let configured: DriveAuth | null;
  try { configured = getDriveAuth(); } catch { throw new AppError("DRIVE_NOT_CONFIGURED", "Integrasi Google Drive belum dikonfigurasi", 503); }
  const auth = configured;
  if (!auth) {
    if (process.env.NODE_ENV === "production") throw new AppError("DRIVE_NOT_CONFIGURED", "Integrasi Google Drive belum dikonfigurasi", 503);
    return { name: "Folder development" };
  }
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}`);
  url.search = new URLSearchParams({ fields: "id,name,mimeType,capabilities/canListChildren", supportsAllDrives: "true" }).toString();
  if (resourceKey && auth.kind === "api_key") url.searchParams.set("resourceKey", resourceKey);
  const response = await driveFetch(url, auth, { cache: "no-store", headers: resourceKey ? { "X-Goog-Drive-Resource-Keys": `${folderId}/${resourceKey}` } : undefined });
  if (!response.ok) await driveFailure(response, auth);
  const data = await response.json() as { name: string; mimeType: string };
  if (data.mimeType !== "application/vnd.google-apps.folder") throw new AppError("DRIVE_NOT_A_FOLDER", "Tautan harus menuju folder Google Drive", 422);
  const verification = await checkFolderVerification(folderId, verificationCode, auth, { resourceKey, cache: "no-store", onError: (failed) => driveFailure(failed, auth) });
  if (!verification.verified) throw new AppError("DRIVE_FOLDER_NOT_VERIFIED", driveFolderNotVerifiedMessage(verificationCode), 422, { markerName: driveVerificationMarkerName(verificationCode) });
  return { name: data.name };
}
