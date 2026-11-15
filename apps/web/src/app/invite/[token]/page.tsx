import { AuthCard } from "@/components/auth-card";
import { InviteForm } from "./invite-form";
export default async function InvitePage({params}:{params:Promise<{token:string}>}){const {token}=await params;return <AuthCard eyebrow="Undangan studio" title="Buat akun Frameselect." description="Akun hanya dapat dibuat melalui undangan yang masih berlaku."><InviteForm token={token}/></AuthCard>}
