import Link from "next/link";

export function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link href="/" className="focus-ring inline-flex items-center gap-2.5 rounded-md" aria-label="Frameselect, beranda">
      <span className={`grid h-8 w-8 place-items-center rounded-full border-2 ${light ? "border-[#b9e4c9]" : "border-[#173e2f]"}`}>
        <span className={`h-2.5 w-2.5 rotate-45 ${light ? "bg-[#b9e4c9]" : "bg-[#173e2f]"}`} />
      </span>
      <span className="font-display text-xl font-bold tracking-[-0.02em]">Frameselect</span>
    </Link>
  );
}
