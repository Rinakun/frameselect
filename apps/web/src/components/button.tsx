import Link from "next/link";
import { cn } from "@/lib/cn";

const variants = {
  primary: "bg-[#f17b4f] text-white hover:bg-[#dd6840] shadow-[0_5px_0_#bd4e29] active:translate-y-1 active:shadow-none",
  dark: "bg-[#173e2f] text-white hover:bg-[#0d2b20] shadow-[0_5px_0_#081d15] active:translate-y-1 active:shadow-none",
  outline: "border border-[#173e2f]/25 bg-white text-[#173e2f] hover:bg-[#f4f0e7]",
} as const;

export function ButtonLink({ href, children, variant = "primary", className }: {
  href: string; children: React.ReactNode; variant?: keyof typeof variants; className?: string;
}) {
  return <Link href={href} className={cn("focus-ring inline-flex min-h-11 items-center justify-center rounded-full px-6 py-3 text-sm font-bold transition", variants[variant], className)}>{children}</Link>;
}

export function Button({ children, variant = "primary", className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants }) {
  return <button className={cn("focus-ring inline-flex min-h-11 items-center justify-center rounded-full px-6 py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50", variants[variant], className)} {...props}>{children}</button>;
}
