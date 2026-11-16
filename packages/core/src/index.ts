import {
  createHmac,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import argon2 from "argon2";
import { AppError } from "./errors";

const TOKEN_BYTES = 24;

export function createOpaqueToken(bytes = TOKEN_BYTES): string {
  return randomBytes(bytes).toString("base64url");
}

export function createGalleryToken(galleryId: string, secret: string): string {
  const identifier = Buffer.from(galleryId, "utf8").toString("base64url");
  return `${identifier}.${hmacSha256(identifier, secret)}`;
}

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hmacSha256(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export async function hashSecret(value: string): Promise<string> {
  return argon2.hash(value, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifySecret(hash: string, value: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, value);
  } catch {
    return false;
  }
}

export function extractDriveFolderId(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new AppError("INVALID_DRIVE_URL", "URL Google Drive tidak valid", 422);
  }

  if (url.hostname !== "drive.google.com") {
    throw new AppError("INVALID_DRIVE_URL", "URL harus berasal dari drive.google.com", 422);
  }

  const segments = url.pathname.split("/").filter(Boolean);
  const foldersIndex = segments.indexOf("folders");
  const folderId = foldersIndex >= 0 ? segments[foldersIndex + 1] : url.searchParams.get("id");

  if (!folderId || !/^[a-zA-Z0-9_-]{8,}$/.test(folderId)) {
    throw new AppError("INVALID_DRIVE_URL", "ID folder Google Drive tidak ditemukan", 422);
  }

  return folderId;
}

export function extractDriveResourceKey(input: string): string | null {
  try {
    const url = new URL(input);
    const value = url.searchParams.get("resourcekey") ?? url.searchParams.get("resourceKey");
    return value && /^[a-zA-Z0-9_-]+$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

export type MediaCookiePayload = { galleryId: string; expiresAt: number };

export function signMediaCookie(payload: MediaCookiePayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${hmacSha256(encoded, secret)}`;
}

export function verifyMediaCookie(value: string, secret: string): MediaCookiePayload | null {
  const [encoded, signature] = value.split(".");
  if (!encoded || !signature || !safeEqual(hmacSha256(encoded, secret), signature)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as MediaCookiePayload;
    if (!payload.galleryId || payload.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function hashNetworkIdentifier(value: string, secret: string): string {
  return hmacSha256(value.trim().toLowerCase(), secret);
}

export function naturalCompare(left: string, right: string): number {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
}

export function mediaObjectKey(input: {
  tenantId: string;
  galleryId: string;
  photoId: string;
  checksum: string;
  variant: string;
}): string {
  const cleanChecksum = input.checksum.replace(/[^a-zA-Z0-9_-]/g, "");
  return `tenant/${input.tenantId}/gallery/${input.galleryId}/${input.photoId}/${cleanChecksum}/${input.variant}.webp`;
}

export function calculateExpiry(days = 30): Date {
  const boundedDays = Math.min(90, Math.max(1, Math.trunc(days)));
  return new Date(Date.now() + boundedDays * 86_400_000);
}

export { AppError } from "./errors";
export { describeError, GENERIC_DATABASE_ERROR_MESSAGE, isDatabaseError, isUniqueViolation, studioSafeErrorMessage } from "./safe-error";
export type { SafeErrorSummary } from "./safe-error";
