import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { ACTIVE_GALLERY_STATUSES } from "@frameselect/contracts";
import { galleries, tenants } from "@frameselect/db/schema";

/** Use in tenant transactions, or correlate tenants.id inside a platform-admin transaction. */
export function activeGalleryFilter(tenantId: string | typeof tenants.id) {
  return and(eq(galleries.tenantId, tenantId), inArray(galleries.status, ACTIVE_GALLERY_STATUSES), isNull(galleries.deletedAt));
}

export function activeGalleryCount(tenantId: string | typeof tenants.id) {
  return sql<number>`(select count(*)::int from ${galleries} where ${activeGalleryFilter(tenantId)})`;
}
