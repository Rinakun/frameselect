"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, RefreshCw, Send, Unlock } from "lucide-react";
import { Button } from "@/components/button";

export function GalleryActions({ id, status, publicUrl, locked, failedCount }: {
  id: string;
  status: string;
  publicUrl: string;
  locked: boolean;
  failedCount: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);

  async function action(name: string) {
    setBusy(name);
    await fetch(`/api/v1/galleries/${id}/${name}`, { method: "POST" });
    setBusy("");
    router.refresh();
  }

  return <div className="flex flex-wrap gap-3">
    <Button variant="outline" onClick={async () => {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }}>
      {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
      {copied ? "Tersalin" : "Salin link"}
    </Button>
    {status !== "PROCESSING" && <Button variant="outline" disabled={!!busy} onClick={() => action("import")}>
      <RefreshCw className={`mr-2 h-4 w-4 ${busy === "import" ? "animate-spin" : ""}`} />
      {failedCount > 0 ? `Ulangi ${failedCount} foto gagal` : "Sinkronkan"}
    </Button>}
    {status === "READY" && <Button disabled={!!busy} onClick={() => action("publish")}><Send className="mr-2 h-4 w-4" />Publikasikan</Button>}
    {locked && <Button variant="dark" disabled={!!busy} onClick={() => action("unlock")}><Unlock className="mr-2 h-4 w-4" />Buka kembali</Button>}
  </div>;
}
