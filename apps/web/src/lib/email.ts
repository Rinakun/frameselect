type EmailInput = { to: string; subject: string; html: string };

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
    }
    return;
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, ...input }),
  });
  if (!response.ok) throw new Error(`Resend gagal: ${response.status}`);
}
