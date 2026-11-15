import { ArrowRight, Check, Image as ImageIcon, MessageSquareText, MousePointer2, ShieldCheck, Sparkles, TimerReset } from "lucide-react";
import { ButtonLink } from "@/components/button";
import { PublicFooter, PublicHeader } from "@/components/public-shell";

const features = [
  { icon: MousePointer2, title: "Pilihan tidak tercecer", body: "Klien menandai foto langsung di galeri. Kuota terlihat jelas dan tersimpan otomatis." },
  { icon: MessageSquareText, title: "Catatan per foto", body: "Komentar singkat melekat pada fotonya, bukan tenggelam di antara puluhan chat." },
  { icon: TimerReset, title: "Riwayat yang bisa dilacak", body: "Studio tahu kapan galeri dibuka, pilihan berubah, dan hasil akhirnya dikirim." },
  { icon: ShieldCheck, title: "Akses privat", body: "Setiap galeri memakai tautan acak, PIN enam digit, sesi terbatas, dan media privat." },
];

export default function HomePage() {
  return (
    <>
      <PublicHeader />
      <main>
        <section className="grain overflow-hidden bg-[#f4f0e7] py-16 sm:py-24">
          <div className="page-shell grid items-center gap-14 lg:grid-cols-[1.05fr_.95fr]">
            <div>
              <p className="eyebrow mb-5 text-[#a84526]">Dibuat untuk alur kerja studio foto</p>
              <h1 className="font-display max-w-3xl text-[clamp(3.2rem,8vw,6.7rem)] leading-[.86] font-bold tracking-[-.065em] text-[#173e2f]">Pilihan foto,<br /><span className="italic text-[#f17b4f]">tanpa drama.</span></h1>
              <p className="mt-7 max-w-xl text-lg leading-8 text-[#173e2f]/72">Ubah folder Google Drive menjadi galeri ringan. Klien memilih, memberi catatan, lalu mengirim hasil final—semuanya rapi di satu tempat.</p>
              <div className="mt-8 flex flex-wrap items-center gap-4"><ButtonLink href="/request-access">Ikut closed beta <ArrowRight className="ml-2 h-4 w-4" /></ButtonLink><ButtonLink href="#cara-kerja" variant="outline">Lihat cara kerja</ButtonLink></div>
              <p className="mt-6 flex items-center gap-2 text-sm font-semibold text-[#173e2f]/60"><Check className="h-4 w-4" /> Tanpa kartu kredit · Tanpa instalasi untuk klien</p>
            </div>

            <div className="relative mx-auto w-full max-w-[560px]">
              <div className="absolute -left-7 top-16 hidden -rotate-6 rounded-xl bg-[#b9e4c9] px-4 py-3 text-sm font-bold shadow-xl sm:block">12 dari 20 dipilih</div>
              <div className="rounded-[2rem] border-8 border-[#173e2f] bg-[#fffdf8] p-3 shadow-[0_28px_70px_rgba(13,43,32,.24)]">
                <div className="flex items-center justify-between border-b border-[#173e2f]/10 px-3 py-3"><div><p className="text-xs font-bold text-[#173e2f]/55">GALERI RINA</p><p className="font-display text-lg font-bold">Wisuda · Oktober</p></div><div className="rounded-full bg-[#173e2f] px-3 py-1.5 text-xs font-bold text-white">12 / 20</div></div>
                <div className="grid grid-cols-3 gap-2 pt-3">
                  {[0,1,2,3,4,5,6,7,8].map((item) => <div key={item} className={`photo-placeholder relative aspect-[4/5] overflow-hidden rounded-xl ${item === 1 || item === 5 || item === 7 ? "ring-4 ring-[#f17b4f] ring-offset-1" : ""}`}><div className="absolute inset-x-2 bottom-2 flex items-center justify-between text-[9px] font-bold text-white"><span>IMG_{String(item + 41).padStart(4,"0")}</span>{(item === 1 || item === 5 || item === 7) && <span className="grid h-5 w-5 place-items-center rounded-full bg-[#f17b4f]">✓</span>}</div></div>)}
                </div>
              </div>
              <div className="absolute -bottom-7 -right-2 flex items-center gap-3 rounded-2xl bg-white px-5 py-4 shadow-xl"><Sparkles className="h-5 w-5 text-[#f17b4f]" /><div><p className="text-xs font-bold text-[#173e2f]/45">TERSIMPAN</p><p className="text-sm font-bold">Pilihan aman</p></div></div>
            </div>
          </div>
        </section>

        <section className="border-y border-[#173e2f]/10 bg-white py-5"><div className="page-shell flex flex-wrap items-center justify-center gap-x-10 gap-y-3 text-center text-sm font-semibold text-[#173e2f]/55"><span>Mobile-first</span><span>•</span><span>Galeri WebP cepat</span><span>•</span><span>Private media</span><span>•</span><span>Multi-tenant</span></div></section>

        <section id="cara-kerja" className="py-24 sm:py-32">
          <div className="page-shell"><div className="max-w-2xl"><p className="eyebrow text-[#a84526]">Dari folder ke keputusan</p><h2 className="font-display mt-4 text-5xl leading-[.95] font-bold tracking-[-.04em] sm:text-6xl">Tiga langkah. Satu alur yang jelas.</h2></div>
          <div className="mt-14 grid gap-px overflow-hidden rounded-3xl border border-[#173e2f]/15 bg-[#173e2f]/15 md:grid-cols-3">
            {[{n:"01",t:"Tempel folder Drive",b:"Buat satu galeri per klien, atur PIN, kuota pilihan, dan masa berlaku."},{n:"02",t:"Bagikan tautan",b:"Frameselect menyiapkan versi WebP yang ringan. Klien cukup membuka link dan memasukkan PIN."},{n:"03",t:"Terima hasil final",b:"Pilihan dan komentar tersimpan otomatis. Setelah dikirim final, galeri terkunci untuk mencegah perubahan tak sengaja."}].map((step)=><article key={step.n} className="bg-[#f4f0e7] p-8 sm:p-10"><span className="font-display text-5xl italic text-[#f17b4f]">{step.n}</span><h3 className="mt-12 text-xl font-bold">{step.t}</h3><p className="mt-3 leading-7 text-[#173e2f]/65">{step.b}</p></article>)}
          </div></div>
        </section>

        <section id="fitur" className="bg-[#173e2f] py-24 text-white sm:py-32"><div className="page-shell grid gap-14 lg:grid-cols-[.8fr_1.2fr]"><div><p className="eyebrow text-[#b9e4c9]">Lebih sedikit koordinasi</p><h2 className="font-display mt-4 text-5xl leading-[.95] font-bold tracking-[-.04em] sm:text-6xl">Studio fokus pada hasil, bukan mengejar daftar pilihan.</h2><p className="mt-6 max-w-md leading-7 text-white/60">Frameselect menyatukan alur yang biasanya tersebar di Drive, chat, dan spreadsheet.</p></div><div className="grid gap-4 sm:grid-cols-2">{features.map(({icon:Icon,title,body})=><article key={title} className="rounded-3xl border border-white/12 bg-white/[.06] p-7"><div className="grid h-12 w-12 place-items-center rounded-full bg-[#b9e4c9] text-[#173e2f]"><Icon className="h-5 w-5" /></div><h3 className="mt-8 text-xl font-bold">{title}</h3><p className="mt-3 leading-7 text-white/60">{body}</p></article>)}</div></div></section>

        <section className="py-24 sm:py-32"><div className="page-shell grid items-center gap-14 lg:grid-cols-2"><div className="rounded-[2rem] bg-[#f4f0e7] p-8 sm:p-12"><div className="mx-auto max-w-sm rounded-3xl bg-white p-6 shadow-xl"><div className="flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-full bg-[#b9e4c9]"><ImageIcon /></div><div><p className="font-bold">Galeri Rina</p><p className="text-xs text-[#173e2f]/55">Siap dibagikan · 216 foto</p></div></div><div className="mt-6 space-y-3">{["Tautan acak 128-bit","PIN di-hash Argon2id","Sesi klien 12 jam","Original tidak disimpan"].map(i=><p key={i} className="flex items-center gap-3 rounded-xl border border-[#173e2f]/10 px-4 py-3 text-sm font-semibold"><Check className="h-4 w-4 text-[#f17b4f]" />{i}</p>)}</div></div></div><div><p className="eyebrow text-[#a84526]">Privasi sebagai dasar</p><h2 className="font-display mt-4 text-5xl leading-[.95] font-bold tracking-[-.04em]">Foto klien bukan konten publik.</h2><p className="mt-6 text-lg leading-8 text-[#173e2f]/68">Media disimpan privat dan hanya disajikan setelah akses galeri terverifikasi. Tautan Drive dan file original tidak pernah dikirim ke browser klien.</p><ButtonLink href="/privacy" variant="outline" className="mt-8">Baca kebijakan privasi</ButtonLink></div></div></section>

        <section className="bg-[#f17b4f] py-20 text-[#0d2b20]"><div className="page-shell flex flex-col items-start justify-between gap-8 md:flex-row md:items-end"><div><p className="eyebrow">Closed beta</p><h2 className="font-display mt-4 max-w-3xl text-5xl leading-[.92] font-bold tracking-[-.04em] sm:text-6xl">Siap merapikan proses pilih foto?</h2></div><ButtonLink href="/request-access" variant="dark">Minta akses beta <ArrowRight className="ml-2 h-4 w-4" /></ButtonLink></div></section>
      </main>
      <PublicFooter />
    </>
  );
}
