import { and, eq, ne } from "drizzle-orm";
import { galleries } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { notFound } from "@frameselect/core/errors";
import { requireTenantContext } from "@/lib/session";
import { setMediaCookie } from "@/lib/client-session";
import { ok, withApi } from "@/lib/api";

// Short-lived: long enough to look through the results page, short enough that a studio
// member removed from the tenant loses media access quickly.
const STUDIO_MEDIA_COOKIE_SECONDS = 60 * 60;
type Context = { params: Promise<{ id: string }> };

/**
 * Mints the per-gallery `fs_media_auth` cookie for a signed-in studio member so the
 * results page can load previews from the private media domain. Tenant comes from the
 * session; a gallery of another tenant or a deleted gallery is a 404.
 */
export const POST = withApi(async (requestId, _request: Request, context: Context) => {
  const { membership } = await requireTenantContext();
  const { id } = await context.params;
  const gallery = await withTenant(membership.tenantId, async (tx) =>
    (await tx.select({ id: galleries.id }).from(galleries).where(and(eq(galleries.id, id), eq(galleries.tenantId, membership.tenantId), ne(galleries.status, "DELETED"))).limit(1))[0],
  );
  if (!gallery) throw notFound("Galeri tidak ditemukan");
  const expiresAt = new Date(Date.now() + STUDIO_MEDIA_COOKIE_SECONDS * 1000);
  await setMediaCookie(gallery.id, expiresAt);
  return ok({ expiresAt }, 200, requestId);
});
