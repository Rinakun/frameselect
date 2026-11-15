import { AppError } from "@frameselect/core";

export async function validatePublicDriveFolder(folderId: string, resourceKey?: string | null): Promise<{ name: string }> {
  const key = process.env.GOOGLE_DRIVE_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === "production") throw new AppError("DRIVE_NOT_CONFIGURED", "Integrasi Google Drive belum dikonfigurasi", 503);
    return { name: "Folder development" };
  }
  const params = new URLSearchParams({ key, fields: "id,name,mimeType,capabilities/canListChildren" });
  if (resourceKey) params.set("resourceKey", resourceKey);
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?${params}`, { cache: "no-store", headers: resourceKey ? { "X-Goog-Drive-Resource-Keys": `${folderId}/${resourceKey}` } : undefined });
  if (response.status === 404 || response.status === 403) throw new AppError("DRIVE_FOLDER_NOT_PUBLIC", "Folder tidak dapat dibaca. Atur akses menjadi ‘Anyone with the link’.", 422);
  if (!response.ok) throw new AppError("DRIVE_API_ERROR", "Google Drive sedang tidak dapat dihubungi", 502, { status: response.status });
  const data = await response.json() as { name: string; mimeType: string };
  if (data.mimeType !== "application/vnd.google-apps.folder") throw new AppError("DRIVE_NOT_A_FOLDER", "Tautan harus menuju folder Google Drive", 422);
  return { name: data.name };
}
