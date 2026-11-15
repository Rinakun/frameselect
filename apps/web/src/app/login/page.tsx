import type { Metadata } from "next";
import { AuthCard } from "@/components/auth-card";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Masuk" };
export default function LoginPage() { return <AuthCard eyebrow="Dashboard studio" title="Selamat datang kembali." description="Masuk menggunakan akun yang diberikan admin Frameselect."><LoginForm /></AuthCard>; }
