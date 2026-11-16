"use client";
import { useEffect, useRef } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: { sitekey: string; callback: (token: string) => void; "expired-callback"?: () => void; theme?: string }) => string;
    };
  }
}

/** False when no site key was baked into the build (local development): the server then skips verification too. */
export function turnstileConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
}

/** Tokens are single-use: remount the widget (change its `key`) after every submit that consumed one. */
export function Turnstile({ onToken }: { onToken: (token: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sitekey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    if (!sitekey || !ref.current) return;
    const render = () => {
      if (ref.current && window.turnstile) window.turnstile.render(ref.current, { sitekey, callback: onToken, "expired-callback": () => onToken(""), theme: "light" });
    };
    if (window.turnstile) {
      render();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = render;
    document.head.appendChild(script);
  }, [onToken]);
  return <div ref={ref} className="min-h-16" />;
}
