import { cn } from "@/lib/cn";
import { displayedGalleryStatus, galleryStatusLabel } from "@/lib/gallery-labels";

const colors: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  PROCESSING: "bg-amber-100 text-amber-800",
  READY: "bg-blue-100 text-blue-800",
  OPEN: "bg-emerald-100 text-emerald-800",
  SUBMITTED: "bg-emerald-100 text-emerald-800",
  EXPIRED: "bg-slate-100 text-slate-500",
  FAILED: "bg-red-100 text-red-800",
  DELETED: "bg-slate-200 text-slate-500",
};

export function GalleryStatusBadge({ gallery }: { gallery: Parameters<typeof displayedGalleryStatus>[0] }) {
  const status = displayedGalleryStatus(gallery);
  return <span className={cn("inline-flex rounded-full px-2.5 py-1 text-[11px] font-extrabold tracking-wide", colors[status] ?? colors.DRAFT)}>{galleryStatusLabel(status)}</span>;
}
