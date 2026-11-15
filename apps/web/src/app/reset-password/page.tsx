import { Suspense } from "react";
import { AuthCard } from "@/components/auth-card";
import { ResetForm } from "./reset-form";
export default function ResetPasswordPage(){return <AuthCard eyebrow="Pemulihan akun" title="Buat kata sandi baru." description="Gunakan minimal 10 karakter dan jangan memakai ulang kata sandi dari layanan lain."><Suspense fallback={<p>Memuat…</p>}><ResetForm/></Suspense></AuthCard>}
