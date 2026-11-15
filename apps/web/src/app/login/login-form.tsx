"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { authClient } from "@/lib/auth-client";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError("");
    const form = new FormData(event.currentTarget);
    const result = await authClient.signIn.email({ email: String(form.get("email")), password: String(form.get("password")), rememberMe: true });
    setPending(false);
    if (result.error) { setError("Email atau kata sandi tidak sesuai."); return; }
    router.push("/dashboard"); router.refresh();
  }

  return <form className="grid gap-5" onSubmit={submit}><Field label="Email" name="email" type="email" autoComplete="email" required placeholder="nama@studio.com" /><Field label="Kata sandi" name="password" type="password" autoComplete="current-password" required minLength={10} />{error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p>}<div className="flex justify-end"><Link href="/forgot-password" className="text-sm font-bold text-[#a84526] hover:underline">Lupa kata sandi?</Link></div><Button disabled={pending} type="submit" className="w-full">{pending ? "Memeriksa…" : "Masuk ke dashboard"}</Button><p className="text-center text-xs leading-5 text-[#173e2f]/50">Belum memiliki akun? Akses closed beta hanya melalui undangan admin platform.</p></form>;
}
