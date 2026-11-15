import { cn } from "@/lib/cn";

export function Field({ label, hint, error, className, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  return <label className="grid gap-2 text-sm font-bold"><span>{label}</span><input className={cn("focus-ring min-h-12 rounded-xl border border-[#173e2f]/20 bg-white px-4 font-normal outline-none placeholder:text-[#173e2f]/35", error && "border-red-600", className)} {...props} />{error ? <span className="text-xs font-medium text-red-700">{error}</span> : hint ? <span className="text-xs font-normal text-[#173e2f]/50">{hint}</span> : null}</label>;
}

export function TextareaField({ label, hint, className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  return <label className="grid gap-2 text-sm font-bold"><span>{label}</span><textarea className={cn("focus-ring min-h-28 resize-y rounded-xl border border-[#173e2f]/20 bg-white px-4 py-3 font-normal outline-none placeholder:text-[#173e2f]/35", className)} {...props} />{hint && <span className="text-xs font-normal text-[#173e2f]/50">{hint}</span>}</label>;
}
