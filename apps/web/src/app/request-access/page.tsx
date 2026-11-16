import type { Metadata } from "next";
import { PublicFooter, PublicHeader } from "@/components/public-shell";
import { RequestAccessForm } from "./request-form";
export const metadata: Metadata = { title: "Minta akses beta" };
export default function RequestAccessPage(){return <><PublicHeader/><main className="bg-[#f4f0e7] py-16 sm:py-24"><div className="page-shell grid gap-12 lg:grid-cols-[.85fr_1.15fr]"><div className="min-w-0"><p className="eyebrow text-[#a84526]">Pilot 3–5 studio</p><h1 className="font-display mt-4 text-5xl leading-[.9] sm:text-6xl font-bold tracking-[-.05em]">Bantu kami membangun alur pilih foto yang lebih baik.</h1><p className="mt-7 max-w-lg text-lg leading-8 text-[#173e2f]/65">Closed beta ditujukan untuk studio wisuda yang rutin membagikan galeri melalui Google Drive. Tidak ada biaya selama pilot.</p></div><div className="min-w-0 rounded-3xl border border-[#173e2f]/10 bg-white p-7 shadow-xl sm:p-10"><RequestAccessForm/></div></div></main><PublicFooter/></>}
