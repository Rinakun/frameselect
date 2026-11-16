import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escapeHtml, sendEmail } from "./email";

const email = {
  to: "owner@example.com",
  subject: "Undangan Frameselect",
  html: '<p>Halo</p><p><a href="http://localhost:3000/invite/abc123">Terima undangan</a></p>',
};

describe("sendEmail tanpa Resend", () => {
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("mencatat tautan aksi di non-production agar flow lokal bisa dilanjutkan", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await sendEmail(email);
    expect(info.mock.calls.flat().join(" ")).toContain("http://localhost:3000/invite/abc123");
  });

  it("tidak pernah mencatat tautan/token di production dan gagal jelas (L7)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const failure = await sendEmail(email).then(() => null, (error: unknown) => error as Error);
    expect(failure?.message).toContain("belum dikonfigurasi");
    expect(failure?.message).not.toContain("abc123");
    expect(info).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
});

describe("escapeHtml", () => {
  it("menetralkan markup dari input pengguna", () => {
    expect(escapeHtml(`<a href="https://evil.example">Bayar</a> & 'x'`)).toBe("&lt;a href=&quot;https://evil.example&quot;&gt;Bayar&lt;/a&gt; &amp; &#39;x&#39;");
  });
});
