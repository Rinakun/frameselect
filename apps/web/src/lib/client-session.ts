import { cookies, headers } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { accessSessions } from "@frameselect/db/schema";
import { lookupGalleryScope, withTenant } from "@frameselect/db";
import { sha256, signMediaCookie } from "@frameselect/core";
import { unauthorized } from "@frameselect/core/errors";

export const CLIENT_COOKIE = "fs_gallery_session";
export const MEDIA_COOKIE = "fs_media_auth";

export function requestIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0.0.0.0";
}

export async function getPublicScope(publicToken: string) {
  const scope = await lookupGalleryScope(sha256(publicToken));
  if (!scope) throw unauthorized("Tautan galeri tidak valid atau telah kedaluwarsa");
  return scope;
}

export async function requireClientGallery(publicToken: string) {
  const scope = await getPublicScope(publicToken);
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(CLIENT_COOKIE)?.value;
  if (!sessionToken) throw unauthorized("Masukkan PIN untuk membuka galeri");

  const clientSession = await withTenant(scope.tenantId, async (tx) => {
    const rows = await tx.select().from(accessSessions).where(and(
      eq(accessSessions.galleryId, scope.galleryId),
      eq(accessSessions.tokenHash, sha256(sessionToken)),
      gt(accessSessions.expiresAt, new Date()),
      isNull(accessSessions.revokedAt),
    )).limit(1);
    if (rows[0]) await tx.update(accessSessions).set({ lastSeenAt: new Date() }).where(eq(accessSessions.id, rows[0].id));
    return rows[0] ?? null;
  });
  if (!clientSession) throw unauthorized();
  return { ...scope, sessionId: clientSession.id };
}

export async function setClientCookies(input: { publicToken: string; galleryId: string; sessionToken: string; expiresAt: Date }) {
  const cookieStore = await cookies();
  const secure = process.env.NODE_ENV === "production";
  cookieStore.set(CLIENT_COOKIE, input.sessionToken, { httpOnly: true, secure, sameSite: "lax", path: "/", expires: input.expiresAt });
  await setMediaCookie(input.galleryId, input.expiresAt);
}

/** Per-gallery media cookie verified by the media edge worker (workers/media-edge). */
export async function setMediaCookie(galleryId: string, expiresAt: Date) {
  const mediaSecret = process.env.MEDIA_COOKIE_SECRET;
  if (!mediaSecret) throw new Error("MEDIA_COOKIE_SECRET belum dikonfigurasi");
  const mediaValue = signMediaCookie({ galleryId, expiresAt: Math.floor(expiresAt.getTime() / 1000) }, mediaSecret);
  const cookieStore = await cookies();
  cookieStore.set(MEDIA_COOKIE, mediaValue, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: expiresAt, domain: process.env.MEDIA_COOKIE_DOMAIN || undefined });
}

export async function currentUserAgent(): Promise<string> { return (await headers()).get("user-agent") ?? "unknown"; }
