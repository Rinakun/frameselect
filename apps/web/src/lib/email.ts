type EmailInput = { to: string; subject: string; html: string };

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escape user- or tenant-supplied text before interpolating it into e-mail HTML. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

function extractLinks(html: string): string[] {
  return Array.from(html.matchAll(/href="([^"]+)"/g), (match) => match[1] as string);
}

export async function sendEmail(input: EmailInput): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    // Hanya non-production: tautan undangan/reset berisi token, jadi tidak boleh pernah dicatat di production.
    if (process.env.NODE_ENV !== "production") {
      const links = extractLinks(input.html);
      console.info("[email skipped]", input.to, input.subject, ...links.map((link) => `\n  link: ${link}`));
      return;
    }
    // Di production lebih baik gagal jelas daripada undangan/reset kata sandi hilang tanpa jejak.
    throw new Error("Pengiriman email belum dikonfigurasi (RESEND_API_KEY/EMAIL_FROM)");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, ...input }),
  });
  if (!response.ok) throw new Error(`Resend gagal: ${response.status}`);
}
