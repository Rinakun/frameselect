# Test Plan MVP

## Otomatis

- Unit: URL Drive, token/cookie HMAC, natural sorting, expiry, object key, PIN/validation, JWT service account + cache token, klasifikasi error Drive (429/403/HTML/not shared), backoff dan circuit breaker (`packages/core`, `apps/media-worker`).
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

## Local smoke test

Menjalankan alur inti dari database kosong di mesin lokal (tanpa Resend; Turnstile memakai test key Cloudflare).

1. Salin `.env` (lihat `.env.example`) ke root repo. Biarkan `RESEND_API_KEY` kosong agar tautan undangan/reset dicatat di log web (hanya non-production).
2. `docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml up -d postgres redis` — Postgres/Redis harus terbuka di `127.0.0.1`.
3. Muat `.env` ke shell lalu jalankan `pnpm db:migrate` dan `pnpm admin:bootstrap <email> '<kata-sandi-min-10>' 'Nama Admin'`. Skrip `pnpm` tidak memuat `.env` sendiri; Next.js hanya membaca `.env*` di `apps/web`, jadi ekspor variabelnya ke environment proses (mis. `process.loadEnvFile('.env')` pada wrapper Node, atau `dotenv`/`direnv`).
4. Jalankan `pnpm dev` dan `pnpm dev:worker`.
5. Alur HTTP (kirim `Origin: http://localhost:3000` pada request mutasi):
   - `POST /api/auth/sign-in/email` sebagai admin platform → `POST /api/v1/admin/tenants`.
   - Ambil tautan undangan dari log web (`[email skipped] ... link:`) → `POST /api/v1/invitations/:token/accept` → sign-in sebagai owner.
   - `POST /api/v1/galleries` dengan URL folder Drive → `POST /api/v1/galleries/:id/import` (menulis baris `outbox_events`; worker mengambilnya dalam ≤5 detik).
   - Tanpa kredensial Drive (`GOOGLE_SERVICE_ACCOUNT_KEY_*` dan `GOOGLE_DRIVE_API_KEY` kosong) worker harus gagal rapi: galeri `FAILED` dengan `last_import_error`, tanpa crash loop.
   - Service account: isi `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` dengan path key JSON di luar repo dan bagikan folder uji ke email service account sebagai Viewer. Log worker `drive_auth` harus `mode: service_account`. Folder yang tidak dibagikan harus ditolak saat membuat galeri dan saat impor dengan pesan yang menyebut email service account.
   - Dengan key dan folder publik: tunggu `READY`, `publish`, lalu sisi klien `verify-pin` → `photos` → `feedback` (`Idempotency-Key` + `If-Match`) → `submit`.
   - Isolasi tenant: owner tenant lain harus menerima `404 NOT_FOUND` untuk semua endpoint `/galleries/:id`.
   - Catatan: mengunduh ratusan file besar dari satu IP lewat API key anonim memicu blokir anti-abuse Google (403 dengan halaman "unusual traffic"); import lokal berhenti pada ±90 foto/±6 MB per foto. Gunakan service account. Bila tetap di-throttle, worker berhenti (circuit breaker), galeri `FAILED` dengan pesan “Google membatasi unduhan …”, event `IMPORT_THROTTLED`, dan impor ulang otomatis terjadwal di `outbox_events`; resync berikutnya tidak mengunduh ulang foto yang sudah `ready`.
