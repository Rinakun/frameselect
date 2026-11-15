import { DashboardHeader } from "@/components/dashboard-header";
import { getServiceAccountEmail } from "@frameselect/core/google-drive";
import { GalleryForm } from "./gallery-form";
// Reads the service-account email from server env at request time (never the key).
export const dynamic = "force-dynamic";
export default function NewGalleryPage(){return <><DashboardHeader eyebrow="Galeri baru" title="Dari Drive ke ruang pilih." description="Original hanya diproses sementara. Frameselect menyimpan tiga derivatif WebP privat untuk tampilan klien."/><GalleryForm serviceAccountEmail={getServiceAccountEmail()}/></>}
