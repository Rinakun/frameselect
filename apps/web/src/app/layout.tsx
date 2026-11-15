import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Frameselect — Pilih foto tanpa chat berantakan", template: "%s — Frameselect" },
  description: "Galeri pemilihan foto untuk studio fotografi. Cepat di ponsel, pilihan rapi, dan hasil mudah ditindaklanjuti.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#173e2f" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
