import Link from "next/link";
import { galleryEventLabel } from "@/lib/gallery-labels";
import { and, desc, eq, sql } from "drizzle-orm";
import { createGalleryToken } from "@frameselect/core";
import { galleries, galleryEvents, photoFeedback } from "@frameselect/db/schema";
import { withTenant } from "@frameselect/db";
import { notFound } from "next/navigation";
import { requireTenantContext } from "@/lib/session";
import { DashboardHeader } from "@/components/dashboard-header";
import { GalleryStatusBadge } from "../../gallery-status-badge";
import { GalleryActions } from "./gallery-actions";
import { AutoRefresh } from "./auto-refresh";

export default async function GalleryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { membership } = await requireTenantContext();
  const data = await withTenant(membership.tenantId, async (tx) => {
    const gallery = (await tx.select().from(galleries).where(and(eq(galleries.id, id), eq(galleries.tenantId, membership.tenantId))).limit(1))[0];
    if (!gallery) return null;
    const [stats] = await tx.select({
      selected: sql<number>`count(*) filter (where ${photoFeedback.selected}=true)::int`,
      comments: sql<number>`count(*) filter (where ${photoFeedback.comment} is not null)::int`,
    }).from(photoFeedback).where(eq(photoFeedback.galleryId, id));
    const events = await tx.select().from(galleryEvents).where(eq(galleryEvents.galleryId, id)).orderBy(desc(galleryEvents.createdAt)).limit(8);
    return { gallery, stats, events };
  });
  if (!data) notFound();

  const secret = process.env.CLIENT_SESSION_SECRET;
  if (!secret) throw new Error("CLIENT_SESSION_SECRET belum dikonfigurasi");
  const publicUrl = `${process.env.APP_URL ?? "http://localhost:3000"}/g/${createGalleryToken(id, secret)}`;
  const progress = data.gallery.photoCount
    ? Math.round((data.gallery.processedCount + data.gallery.failedCount) / data.gallery.photoCount * 100)
    : 0;

  return <>
    <DashboardHeader
      eyebrow="Detail galeri"
      title={data.gallery.title}
      description={`${data.gallery.clientName} · Kedaluwarsa ${new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(data.gallery.expiresAt)}`}
      action={<GalleryStatusBadge gallery={data.gallery} />}
    />
    <div className="mt-8">
      <GalleryActions id={id} status={data.gallery.status} publicUrl={publicUrl} locked={!!(data.gallery.lockedAt||data.gallery.submittedAt)} failedCount={data.gallery.failedCount} />
    </div>
    <section className="mt-8 grid gap-4 sm:grid-cols-4">
      {[
        { label: "Foto", value: data.gallery.photoCount },
        { label: "Siap", value: data.gallery.processedCount },
        { label: "Dipilih", value: data.stats?.selected ?? 0 },
        { label: "Komentar", value: data.stats?.comments ?? 0 },
      ].map((item) => <div key={item.label} className="rounded-2xl border border-[#173e2f]/10 bg-white p-5">
        <p className="text-xs font-bold text-[#173e2f]/45">{item.label}</p>
        <p className="font-display mt-3 text-3xl font-bold">{item.value}</p>
      </div>)}
    </section>

    {data.gallery.status === "PROCESSING" && <AutoRefresh />}
    {data.gallery.status === "PROCESSING" && <section className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-6">
      <div className="flex justify-between text-sm font-bold"><span>Memproses media</span><span>{progress}%</span></div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-amber-100"><div className="h-full bg-amber-500" style={{ width: `${progress}%` }} /></div>
      <p className="mt-3 text-xs text-amber-900/60">Worker memproses satu original pada satu waktu. Halaman dapat ditutup.</p>
    </section>}

    {data.gallery.status === "FAILED" && data.gallery.lastImportError && <section role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-6">
      <p className="text-sm font-bold text-red-900">Impor belum selesai</p>
      <p className="mt-2 text-sm leading-6 text-red-900/80">{data.gallery.lastImportError}</p>
    </section>}

    <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_.8fr]">
      <section className="rounded-2xl border border-[#173e2f]/10 bg-white p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Tautan klien</h2>
          <Link href={`/dashboard/galleries/${id}/results`} className="text-sm font-bold text-[#a84526]">Lihat hasil →</Link>
        </div>
        <p className="mt-4 break-all rounded-xl bg-[#f4f0e7] p-4 text-sm">{publicUrl}</p>
        <p className="mt-3 text-xs leading-5 text-[#173e2f]/50">PIN tidak pernah ditampilkan kembali. Atur PIN baru melalui edit galeri jika perlu.</p>
        {data.gallery.lockedAt && <div className="mt-5 rounded-xl bg-[#e7f4eb] p-4 text-sm font-semibold">
          Pilihan final dikirim pada {new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short" }).format(data.gallery.lockedAt)}
        </div>}
      </section>
      <section className="rounded-2xl border border-[#173e2f]/10 bg-white p-6">
        <h2 className="text-lg font-bold">Aktivitas terbaru</h2>
        <div className="mt-5 grid gap-4">{data.events.map((event) => <div key={event.id} className="border-l-2 border-[#b9e4c9] pl-4">
          <p className="text-sm font-bold">{galleryEventLabel(event.type, event.metadata)}</p>
          <p className="mt-1 text-xs text-[#173e2f]/45">{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(event.createdAt)}</p>
        </div>)}</div>
      </section>
    </div>
  </>;
}
