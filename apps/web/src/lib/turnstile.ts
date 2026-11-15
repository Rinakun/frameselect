import { AppError } from "@frameselect/core";

export async function verifyTurnstile(token: string | undefined, ip: string): Promise<void> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    if (process.env.NODE_ENV === "production") throw new AppError("TURNSTILE_REQUIRED", "Verifikasi keamanan belum dikonfigurasi", 503);
    return;
  }
  if (!token) throw new AppError("TURNSTILE_REQUIRED", "Selesaikan verifikasi keamanan", 403);
  const body = new FormData(); body.set("secret", secret); body.set("response", token); body.set("remoteip", ip);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  const result = await response.json() as { success: boolean };
  if (!result.success) throw new AppError("TURNSTILE_FAILED", "Verifikasi keamanan gagal", 403);
}
