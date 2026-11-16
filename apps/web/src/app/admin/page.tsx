import { redirect } from "next/navigation";
import { DEFAULT_ACTIVE_GALLERY_LIMIT } from "@frameselect/contracts";
import { activeGalleryCount } from "@/lib/gallery-usage";
import { desc, eq } from "drizzle-orm";
import { planLimits, tenants } from "@frameselect/db/schema";
import { withPlatformAdmin } from "@frameselect/db";
import { requirePlatformAdmin } from "@/lib/session";
import { Brand } from "@/components/brand";
import { DashboardHeader } from "@/components/dashboard-header";
import { StatusBadge } from "@/components/status-badge";
import { TenantAdmin } from "./tenant-admin";
import { TenantRowActions } from "./tenant-row-actions";
export default async function AdminPage(){let admin;try{admin=await requirePlatformAdmin()}catch{redirect("/dashboard")}const rows=await withPlatformAdmin(admin.user.id,tx=>tx.select({id:tenants.id,name:tenants.name,slug:tenants.slug,status:tenants.status,limit:planLimits.activeGalleryLimit,active:activeGalleryCount(tenants.id),createdAt:tenants.createdAt}).from(tenants).leftJoin(planLimits,eq(planLimits.tenantId,tenants.id)).orderBy(desc(tenants.createdAt)));return <main className="min-h-screen bg-[#f4f0e7] py-8"><div className="page-shell"><div className="mb-10"><Brand/></div><DashboardHeader eyebrow="Platform admin" title="Tenant closed beta" description="Semua tindakan lintas tenant melalui jalur admin yang diaudit. Buat akun hanya lewat undangan."/><div className="mt-10 grid gap-7 lg:grid-cols-[.75fr_1.25fr]"><section className="rounded-2xl bg-white p-7"><h2 className="text-lg font-bold">Tenant baru</h2><div className="mt-6"><TenantAdmin/></div></section><section className="overflow-hidden rounded-2xl bg-white"><div className="border-b border-[#173e2f]/10 px-6 py-5"><h2 className="text-lg font-bold">Semua tenant</h2></div><div className="divide-y divide-[#173e2f]/8">{rows.map(row=><div key={row.id} className="px-6 py-5"><div className="flex items-center justify-between gap-4"><div><p className="font-bold">{row.name}</p><p className="mt-1 text-xs text-[#173e2f]/45">{row.slug} · {row.active} / {row.limit??DEFAULT_ACTIVE_GALLERY_LIMIT} galeri aktif</p></div><StatusBadge status={row.status}/></div><TenantRowActions id={row.id} status={row.status} currentLimit={row.limit??DEFAULT_ACTIVE_GALLERY_LIMIT}/></div>)}</div></section></div></div></main>}
