"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/button";

/**
 * Studio-facing steps for the Drive folder verification marker (security review H4).
 * `markerName` is `frameselect-<studio code>`; the code is not secret, it only proves that
 * whoever can write to the folder belongs to this studio.
 */
export function DriveVerificationSteps({ markerName, serviceAccountEmail, finalStep = "Tempel tautan folder galeri di bawah." }: { markerName: string; serviceAccountEmail?: string | null; finalStep?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(markerName);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable: the name stays visible and selectable */ }
  }
  return <div className="rounded-xl bg-[#f4f0e7] p-4 sm:p-5">
    <p className="text-sm font-bold">Nama file verifikasi studio Anda</p>
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <code className="select-all break-all rounded-lg border border-[#173e2f]/15 bg-white px-3 py-2 font-mono text-sm font-semibold">{markerName}</code>
      <Button type="button" variant="outline" className="min-h-10 px-4 py-2" onClick={copy} aria-label={`Salin nama file ${markerName}`}>
        {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
        {copied ? "Tersalin" : "Salin"}
      </Button>
    </div>
    <ol className="mt-4 grid list-decimal gap-2 pl-5 text-sm leading-6 text-[#173e2f]/70">
      {serviceAccountEmail
        ? <li>Bagikan folder ke <strong className="break-all font-semibold text-[#173e2f]">{serviceAccountEmail}</strong> sebagai <strong className="font-semibold text-[#173e2f]">Viewer</strong> (Pelihat).</li>
        : <li>Atur akses folder menjadi “Anyone with the link”.</li>}
      <li>Buat file kosong atau Google Doc bernama <strong className="break-all font-semibold text-[#173e2f]">{markerName}</strong> di folder itu, atau sekali saja di folder induknya (mis. “Klien 2026”) agar berlaku untuk semua subfolder langsung di bawahnya. Jika memakai folder induk, bagikan folder induk tersebut.</li>
      <li>{finalStep}</li>
    </ol>
  </div>;
}
