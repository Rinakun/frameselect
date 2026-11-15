import { Brand } from "./brand";

export function AuthCard({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen bg-[#f4f0e7] lg:grid-cols-[.9fr_1.1fr]">
      <section className="hidden bg-[#173e2f] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <Brand light />
        <div className="max-w-md"><p className="eyebrow text-[#b9e4c9]">Pilihan yang rapi</p><p className="font-display mt-5 text-5xl leading-[.95] font-bold">Setiap foto punya keputusan. Setiap keputusan punya riwayat.</p></div>
        <p className="text-sm text-white/45">Frameselect · Closed beta</p>
      </section>
      <section className="flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-md rounded-3xl border border-[#173e2f]/10 bg-white p-7 shadow-[0_24px_70px_rgba(23,62,47,.1)] sm:p-10">
          <div className="mb-9 lg:hidden"><Brand /></div>
          <p className="eyebrow text-[#a84526]">{eyebrow}</p>
          <h1 className="font-display mt-3 text-4xl leading-none font-bold tracking-[-.04em]">{title}</h1>
          <p className="mt-4 leading-7 text-[#173e2f]/60">{description}</p>
          <div className="mt-8">{children}</div>
        </div>
      </section>
    </main>
  );
}
