"use client";
import { useSearchParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { authClient } from "@/lib/auth-client";

export function ResetForm(){const search=useSearchParams();const router=useRouter();const [error,setError]=useState("");const [pending,setPending]=useState(false);async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();const token=search.get("token");if(!token){setError("Tautan reset tidak valid.");return}const form=new FormData(e.currentTarget);const password=String(form.get("password"));const confirm=String(form.get("confirm"));if(password!==confirm){setError("Konfirmasi kata sandi tidak sama.");return}setPending(true);const result=await authClient.resetPassword({newPassword:password,token});setPending(false);if(result.error){setError("Tautan sudah kedaluwarsa atau tidak valid.");return}router.push("/login?reset=success")}return <form className="grid gap-5" onSubmit={submit}><Field label="Kata sandi baru" name="password" type="password" minLength={10} maxLength={128} required/><Field label="Ulangi kata sandi" name="confirm" type="password" minLength={10} maxLength={128} required/>{error&&<p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}<Button disabled={pending} type="submit">{pending?"Menyimpan…":"Simpan kata sandi"}</Button></form>}
