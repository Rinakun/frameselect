import Link from "next/link";
import { Brand } from "./brand";
import { ButtonLink } from "./button";

export function PublicHeader() {
  return (
    <header className="border-b border-[#173e2f]/10 bg-[#fffdf8]/90 backdrop-blur">
      <div className="page-shell flex min-h-20 items-center justify-between gap-5">
        <Brand />
        <nav className="hidden items-center gap-7 text-sm font-semibold md:flex" aria-label="Navigasi utama">
          <Link className="focus-ring rounded hover:text-[#f17b4f]" href="/#cara-kerja">Cara kerja</Link>
          <Link className="focus-ring rounded hover:text-[#f17b4f]" href="/#fitur">Fitur</Link>
          <Link className="focus-ring rounded hover:text-[#f17b4f]" href="/login">Masuk</Link>
        </nav>
        <ButtonLink href="/request-access" className="px-5">Minta akses beta</ButtonLink>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="bg-[#0d2b20] py-14 text-[#f4f0e7]">
      <div className="page-shell grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
        <div><Brand light /><p className="mt-4 max-w-sm text-sm leading-6 text-[#f4f0e7]/65">Ruang kerja pemilihan foto yang ringkas untuk studio dan kliennya.</p></div>
        <div><p className="eyebrow text-[#b9e4c9]">Produk</p><div className="mt-4 grid gap-3 text-sm"><Link href="/#cara-kerja">Cara kerja</Link><Link href="/#fitur">Fitur</Link><Link href="/request-access">Akses beta</Link></div></div>
        <div><p className="eyebrow text-[#b9e4c9]">Legal</p><div className="mt-4 grid gap-3 text-sm"><Link href="/privacy">Kebijakan privasi</Link><Link href="/terms">Syarat penggunaan</Link></div></div>
      </div>
      <div className="page-shell mt-12 border-t border-white/10 pt-6 text-xs text-white/45">© {new Date().getFullYear()} Frameselect. Closed beta.</div>
    </footer>
  );
}
