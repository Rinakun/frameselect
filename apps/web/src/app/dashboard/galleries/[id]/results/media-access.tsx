"use client";
import { useEffect, useState, type ReactNode } from "react";

/**
 * Previews live on the private media domain, which only serves a request carrying the
 * gallery's `fs_media_auth` cookie. Ask the API to mint it for this studio member first,
 * then render the images so their first request already carries the cookie.
 */
export function StudioMediaAccess({ galleryId, children }: { galleryId: string; children: ReactNode }) {
  const [state, setState] = useState<"pending" | "ready" | "failed">("pending");
  useEffect(() => {
    let active = true;
    fetch(`/api/v1/galleries/${galleryId}/media-session`, { method: "POST", credentials: "same-origin" })
      .then((response) => { if (active) setState(response.ok ? "ready" : "failed"); })
      .catch(() => { if (active) setState("failed"); });
    return () => { active = false; };
  }, [galleryId]);
  if (state === "pending") return <p className="mt-10 text-sm text-[#173e2f]/55">Menyiapkan pratinjau foto…</p>;
  return <>{state === "failed" && <p role="alert" className="mt-10 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">Pratinjau foto tidak dapat dimuat. Muat ulang halaman untuk mencoba lagi.</p>}{children}</>;
}
