import { DashboardHeader } from "@/components/dashboard-header";
import { getServiceAccountEmail } from "@frameselect/core/google-drive";
import { GalleryForm } from "./gallery-form";
import { getDriveVerificationMarker } from "@/lib/tenant";
// Reads the service-account email from server env at request time (never the key).
export const dynamic = "force-dynamic";
export default async function NewGalleryPage(){const markerName=await getDriveVerificationMarker();return <><DashboardHeader eyebrow="Galeri baru" title="Dari Drive ke ruang pilih." description="Original hanya diproses sementara. Frameselect menyimpan tiga derivatif WebP privat untuk tampilan klien."/><GalleryForm serviceAccountEmail={getServiceAccountEmail()} markerName={markerName}/></>}
