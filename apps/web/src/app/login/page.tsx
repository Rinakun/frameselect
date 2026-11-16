import type { Metadata } from "next";
import { AuthCard } from "@/components/auth-card";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Masuk" };
const notices: Record<string, string> = { invited: "Akun berhasil dibuat. Silakan masuk dengan email dan kata sandi Anda.", reset: "Kata sandi berhasil diubah. Silakan masuk dengan kata sandi baru." };
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ invited?: string; reset?: string }> }) {
  const params = await searchParams;
  const notice = params.invited === "success" ? notices.invited : params.reset === "success" ? notices.reset : "";
  return <AuthCard eyebrow="Dashboard studio" title="Selamat datang kembali." description="Masuk menggunakan akun yang diberikan admin Frameselect."><>{notice && <p role="status" className="mb-5 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">{notice}</p>}<LoginForm /></></AuthCard>;
}
