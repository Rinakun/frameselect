import { headers } from "next/headers";
import { auth } from "./auth";
import { lookupActiveMembership } from "@frameselect/db";
import { forbidden, unauthorized } from "@frameselect/core/errors";

export async function requireUser() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw unauthorized("Silakan masuk untuk melanjutkan");
  return session;
}

export async function requireTenantContext() {
  const session = await requireUser();
  const membership = await lookupActiveMembership(session.user.id);
  if (!membership) throw forbidden("Akun ini belum terhubung ke studio aktif");
  return { session, membership };
}

export async function requirePlatformAdmin() {
  const session = await requireUser();
  const configured = (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const role = (session.user as typeof session.user & { platformRole?: string }).platformRole;
  if (role !== "platform_admin" && !configured.includes(session.user.email.toLowerCase())) {
    throw forbidden("Akses admin platform diperlukan");
  }
  return session;
}
