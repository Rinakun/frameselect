import { eq } from "drizzle-orm";
import { driveVerificationMarkerName } from "@frameselect/core/google-drive";
import { tenants } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { requireTenantContext } from "./session";

/** `frameselect-<code>` for the signed-in studio (security review H4). The tenant comes from the session. */
export async function getDriveVerificationMarker(): Promise<string> {
  const { membership } = await requireTenantContext();
  const row = await withTenant(membership.tenantId, async (tx) =>
    (await tx.select({ code: tenants.driveVerificationCode }).from(tenants).where(eq(tenants.id, membership.tenantId)).limit(1))[0]);
  if (!row) throw new Error("Tenant tidak ditemukan");
  return driveVerificationMarkerName(row.code);
}
