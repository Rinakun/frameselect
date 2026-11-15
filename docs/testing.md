# Test Plan MVP

## Otomatis

- Unit: URL Drive, token/cookie HMAC, natural sorting, expiry, object key, PIN/validation.
- Integration: RLS antar tenant, membership, quota transaction, stale revision, idempotency, outbox recovery, rate limit, lifecycle.
- E2E: admin tenant → owner invite → studio create/import/publish → klien PIN/pilih/komentar/submit → studio review/unlock.
- Security: CSRF, cookie flags, brute force, enumeration, XSS, injection, media lintas galeri, R2 tanpa cookie.

## Dataset media

Siapkan dataset berlisensi 100 dan 300 foto, corrupt JPEG, file >25 MB, >60 MP, duplicate filename, PNG, WebP, subfolder, dan file yang hilang setelah sync. Pastikan original tidak tersisa, EXIF hilang, retry maksimal tiga, resync idempotent, perubahan menghasilkan key baru, dan file hilang tidak menghapus feedback.

## Performa

- LCP awal ≤3 detik pada mobile 4G; maksimal 24 foto halaman pertama.
- 300 foto dimuat bertahap tanpa DOM/memori berlebihan.
- API non-media p95 ≤500 ms, error <1% pada 30 RPS.
- 500 virtual browser mengakses media melalui edge, bukan 500 Argon2 bersamaan.
- Import 300 foto referensi ≤30 menit pada 2 vCPU/8 GB.

## Operasional

Sebelum pilot: uji restore backup, rollback image, expiry/purge, delivery alert, worker/Redis restart, outbox recovery, disk pressure, dan Drive `403/429`.
