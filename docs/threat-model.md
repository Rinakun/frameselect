# Threat Model MVP

## Aset utama

Foto klien, pilihan/komentar, PII galeri, kredensial studio, tenant boundary, API key Drive, credential R2, signing secret, dan backup.

## Ancaman dan kontrol

| Ancaman | Kontrol implementasi |
|---|---|
| Enumerasi link | UUID + HMAC token, hanya SHA-256 token disimpan |
| Brute-force PIN | Argon2id, 5/15 menit per galeri+HMAC IP, aggregate limit, Turnstile setelah 3 gagal |
| Kebocoran tenant | session membership, RLS + FORCE RLS, runtime NOBYPASSRLS, tenant-scoped key |
| Akses R2 langsung | bucket private, edge HMAC cookie, gallery ID match, origin check |
| Race quota/multi-tab | `FOR UPDATE`, revision, `If-Match`, atomic count, idempotency |
| CSRF | SameSite cookie, Better Auth protection, Origin check mutation custom |
| XSS komentar | plain text 300 karakter, React escaping, CSP |
| Image bomb/corrupt | size/pixel limit, magic bytes, Sharp `limitInputPixels`, concurrency 1 |
| Secret/log leak | env root-only, log terstruktur, tidak mencatat PIN/token/Drive URL |
| Queue loss | transactional outbox; Redis bukan source of truth |
| Original tertinggal | streaming Drive→Sharp→R2; tidak ditulis ke disk/storage |

## Asumsi tersisa

- Folder “Anyone with the link” dapat diakses siapa pun yang memperoleh link di luar Frameselect.
- Single VPS adalah single point of failure. Backup memberi RPO 24 jam, bukan high availability.
- Compromise host/owner database berada di luar perlindungan RLS.

## Checklist sebelum beta

- Uji denial lintas tenant dan lintas galeri media.
- Verifikasi cookie produksi `Secure`, `HttpOnly`, `SameSite=Lax`.
- Uji rate limit per IP dan aggregate gallery.
- Pastikan API publik tidak mengembalikan Drive ID/URL atau original.
- Cari PIN, token, dan URL Drive pada log.
- Putar seluruh secret setelah latihan incident response.
