"use client";
import { useState } from "react";
import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { authClient } from "@/lib/auth-client";

export function ForgotForm() {
  const [sent,setSent]=useState(false); const [pending,setPending]=useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) { event.preventDefault(); setPending(true); const form=new FormData(event.currentTarget); await authClient.requestPasswordReset({email:String(form.get("email")),redirectTo:"/reset-password"}); setPending(false); setSent(true); }
  if(sent) return <p className="rounded-2xl bg-[#e7f4eb] p-5 leading-7">Jika email terdaftar, tautan reset telah dikirim. Periksa juga folder spam.</p>;
  return <form onSubmit={submit} className="grid gap-5"><Field name="email" type="email" required autoComplete="email" label="Email akun" placeholder="nama@studio.com"/><Button disabled={pending} type="submit">{pending?"Mengirim…":"Kirim tautan reset"}</Button></form>;
}
