# Test Plan MVP

## Otomatis

- Unit: URL Drive, token/cookie HMAC, natural sorting, expiry, object key, PIN/validation, JWT service account + cache token, klasifikasi error Drive (429/403/HTML/not shared), backoff dan circuit breaker (`packages/core`, `apps/media-worker`).
- Integration: RLS antar tenant, membership, quota transaction, stale revision, idempotency, outbox recovery, rate limit, lifecycle.
- E2E: admin tenant → owner invite → studio create/import/publish → klien PIN/pilih/komentar/submit → studio review/unlock.
- Security: CSRF, cookie flags, brute force, enumeration, XSS, injection, media lintas galeri, R2 tanpa cookie.

## Integration PostgreSQL 18 (otomatis)

Prasyarat: Node.js 24, pnpm 10.20, Docker yang sedang berjalan, dan port **127.0.0.1:5433** kosong. Jalankan dari root repo:

```sh
pnpm install --frozen-lockfile
pnpm test:integration
# Perintah ekuivalen:
pnpm --filter @frameselect/db test:integration
```

Windows/PowerShell pada mesin pengembangan ini:

```powershell
$env:PATH = 'D:\Photoselect\.tools\node-v24.22.1\node-v24.22.1-win-x64;' + $env:PATH
pnpm install --frozen-lockfile
pnpm test:integration
```

Runner `packages/db/scripts/test-integration.mjs` menjalankan urutan berikut secara otomatis:

1. Membuat satu container `frameselect-it-pg` dari `postgres:18-bookworm`, `--rm`, batas memori 512 MiB, port `127.0.0.1:5433:5432`, dengan password acak sementara. Docker Desktop Windows ditemukan di `%LOCALAPPDATA%/Programs/DockerDesktop/resources/bin/docker.exe`; platform lain memakai `docker` di PATH.
2. Menunggu PostgreSQL siap, lalu menjalankan **skrip bootstrap produksi yang asli** `infra/postgres/00-create-runtime-role.sh` melalui `docker exec --interactive frameselect-it-pg bash -s`. Role `frameselect_owner` membuat database `frameselect` dan role `frameselect_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`).
3. Menjalankan `tsx src/migrate.ts` dari `packages/db` sebagai owner melalui `MIGRATION_DATABASE_URL`; seluruh migrasi asli dijalankan oleh migrator Drizzle.
4. Menjalankan `vitest run --config vitest.integration.config.ts` dengan `DATABASE_URL` sebagai **frameselect_app**, maksimal delapan koneksi. Owner hanya dipakai untuk fixture/reset dan pemeriksaan hasil independen. Setiap test mengisi ulang dua tenant dan delapan foto per galeri.
5. Menghentikan container dengan `docker stop --time 5 frameselect-it-pg` pada sukses, gagal, atau SIGINT/SIGTERM; `--rm` menghapus container dan data sementara. Nama/port yang telah dipakai menyebabkan runner gagal tanpa menghentikan container yang sudah ada. Jika proses dibunuh paksa, periksa container ini lalu hentikan dengan perintah tersebut.

Runner selalu mengganti URL database pada child process dengan URL container sementara; tidak membaca `.env` dan tidak mengakses database dari `DATABASE_URL` shell. Project Compose `frameselect` dan port 3000/5432/6379 tidak disentuh. Tidak ada variabel environment aplikasi baru yang harus dikonfigurasi. Penanda internal runner mencegah fixture dijalankan langsung tanpa runner. `pnpm test` tetap bebas database: package db tidak mempunyai script `test`, dan file `*.integration.ts` hanya ditemukan oleh konfigurasi khusus ini. Test TypeScript ikut diperiksa oleh `pnpm check`.

### Matriks cakupan

| Jaminan | Pemeriksaan otomatis |
| --- | --- |
| Role runtime | PostgreSQL major 18, `current_user=frameselect_app`, bukan superuser, `rolbypassrls=false`, tidak memiliki tabel atau membership role lain |
| Semua tabel tenant | Katalog `pg_class`/`pg_attribute` menemukan setiap tabel dengan `tenant_id` ditambah `tenants`; semua wajib RLS aktif dan tercantum dalam fixture/matriks perilaku, sehingga tabel baru tanpa cakupan menggagalkan test |
| RLS | SELECT tenant B tersembunyi; INSERT tenant B ditolak dengan SQLSTATE `42501` dari RLS; UPDATE/DELETE tenant B tidak mengubah baris; pemindahan baris A ke B ditolak; koneksi baru tanpa konteks tidak melihat baris |
| Admin dan pool | `withPlatformAdmin` melihat dua tenant; konteks actor/admin/tenant tidak bocor setelah commit/rollback atau penggunaan ulang delapan koneksi; audit hanya admin; event galeri append-only, DELETE hanya admin, UPDATE ditolak bahkan untuk admin runtime |
| Public lookup | Fungsi `lookup_public_gallery` hanya mengembalikan `gallery_id`/`tenant_id`; helper memetakan hanya dua field; token tidak dikenal, galeri DELETED/EXPIRED, dan expiry yang lewat tidak ditemukan |
| Membership | User dan tenant yang diminta harus cocok; tenant suspended dan user tidak dikenal ditolak |
| Feedback | Simpan valid, stale revision, foto lintas galeri, quota boundary dengan deselection; penolakan batch mengembalikan seluruh feedback/comment, revision, timestamp, dan event ke keadaan semula |
| Race quota | Delapan transaksi berbarengan pada revision sama; hanya satu lolos, sisanya stale; retry dengan revision terbaru berakhir tepat tiga pilihan dari kuota tiga dan lima penolakan quota |
| Idempotency | Replay berurutan tidak menulis ulang, key terisolasi per galeri; delapan request key sama (dan dua request yang menunggu lock) hanya menghasilkan satu perubahan dan satu event, sisanya menerima replay sukses dengan revision yang sama; replay setelah commit berhasil |
| Outbox import | Satu request menghasilkan tepat satu `gallery.import`, perubahan status, dan event audit yang menunjuk ID outbox; kegagalan setelah seluruh write membatalkan ketiganya |

Tabel yang dicakup: `tenants`, `tenant_memberships`, `plan_limits`, `invitations`, `galleries`, `gallery_photos`, `photo_derivatives`, `photo_feedback`, `gallery_events`, `access_sessions`, `outbox_events`, `platform_audit_events`. Audit platform memang tidak terlihat oleh tenant mana pun; event galeri memang tidak dapat di-UPDATE. Test mengikuti pengecualian kebijakan ini secara eksplisit.

### Batas cakupan dan bug yang diketahui

- **Idempotency konkuren (diperbaiki):** route feedback memeriksa `gallery_events` sebelum `FOR UPDATE` **dan** sekali lagi sesudah memperoleh lock (sebelum cek `locked_at`/revision). Request dengan key sama yang menunggu lock sehingga melihat revision yang sudah naik kini menerima replay sukses (revision dan jumlah pilihan sama dengan hasil asli), bukan `409 STALE_REVISION`. Data tetap diterapkan sekali. Route submit tidak memakai `Idempotency-Key`; ia sudah idempotent lewat `locked_at` di bawah `FOR UPDATE`.
- Test mereproduksi transaksi route feedback/import melalui helper `withTenant` dan SQL/Drizzle asli, tanpa HTTP, autentikasi, atau validator request. Fingerprint SHA-256 sumber route (dinormalisasi LF) memaksa review ulang `integration/transactions.ts` ketika route berubah; jangan sekadar memperbarui hash tanpa membandingkan urutan query dan semantik rollback. Error adapter membawa kode yang sama, tanpa message/status HTTP. Barrier test hanya mengatur urutan request di antara duplicate lookup dan lock; SQL tidak di-mock.
- Migrasi saat ini menggunakan **ENABLE RLS**, bukan FORCE RLS; proteksi runtime dibuktikan dengan role non-owner/NOBYPASSRLS. `frameselect_owner` adalah pemilik tabel migrasi dan melewati RLS sebagai owner; kredensialnya tidak boleh tersedia bagi aplikasi. FORCE RLS sebagai defense-in-depth masih menjadi hardening terbuka.
- Recovery dispatcher/BullMQ, rate limit, lifecycle, validasi session HTTP, dan keamanan endpoint lengkap masih memerlukan test tersendiri. Cakupan outbox di sini membuktikan atomic commit/rollback dan baris pending; tidak mengklaim pengiriman Redis telah diuji.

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
   - Dengan service account dan folder yang dibagikan ke emailnya sebagai Viewer: tunggu `READY`, `publish`, lalu sisi klien `verify-pin` → `photos` → `feedback` (`Idempotency-Key` + `If-Match`) → `submit`. API key fallback memerlukan folder “Anyone with the link”.
   - Isolasi tenant: owner tenant lain harus menerima `404 NOT_FOUND` untuk semua endpoint `/galleries/:id`.
   - Catatan: mengunduh ratusan file besar dari satu IP lewat API key anonim memicu blokir anti-abuse Google (403 dengan halaman "unusual traffic"); import lokal berhenti pada ±90 foto/±6 MB per foto. Gunakan service account. Bila tetap di-throttle, worker berhenti (circuit breaker), galeri `FAILED` dengan pesan “Google membatasi unduhan …”, event `IMPORT_THROTTLED`, dan impor ulang otomatis terjadwal di `outbox_events`; resync berikutnya tidak mengunduh ulang foto yang sudah `ready`.

## UI smoke checklist

Klik manual lewat browser setelah stack lokal (bagian di atas) berjalan. Impor folder Drive ±180 foto memakan ±10–15 menit; kerjakan langkah lain sambil menunggu. Thumbnail di galeri klien rusak saat lokal kecuali media edge (`NEXT_PUBLIC_MEDIA_URL`) berjalan — itu keterbatasan lokal, bukan bug. Konsol hanya boleh berisi peringatan dev React/Next (mis. `eval() is not supported` di browser tertanam).

1. Publik: `/`, `/privacy`, `/terms`, `/request-access` tampil (Bahasa Indonesia); privacy/terms menyebut berbagi ke email service account sebagai Viewer; setiap halaman punya `<title>` sendiri.
2. Admin platform: `/login` → `/admin` (tanpa keanggotaan studio, `/dashboard` mengalihkan ke `/admin`) → buat tenant → tautan undangan muncul di UI dan di log web.
3. Owner: `/invite/<token>` (uji konfirmasi sandi tidak sama) → `/login` menampilkan notifikasi sukses → masuk → `/dashboard`.
4. Galeri baru: form menampilkan email service account; folder belum dibagikan → pesan “Folder Google Drive belum dibagikan ke …”; URL bukan drive.google.com → pesan URL spesifik.
5. Impor: halaman detail memperbarui progres otomatis saat `PROCESSING` → `READY` → publikasikan → salin tautan klien (PIN diingat dari form).
6. Klien: `/g/<token>` → PIN salah (“PIN tidak sesuai”) → PIN benar → pilih foto sampai kuota (pesan batas tercapai, tombol foto lain nonaktif) → klik cepat berturut-turut tidak memicu “Konflik perubahan” → komentar (HTML tampil sebagai teks) → kirim final (konfirmasi) → status terkunci → studio “Buka kembali” → klien bisa memilih lagi; `/dashboard/galleries/<id>/results` menampilkan pilihan + komentar.
7. `/forgot-password` mencatat tautan reset di log web → `/reset-password?token=…` → `/login` menampilkan notifikasi sukses.
8. Lebar 375px (`/`, `/login`, `/request-access`, galeri klien): tanpa scroll horizontal; tombol terjangkau.

## Production Compose smoke test (tanpa Tunnel)

Membuktikan stack production benar-benar naik (build image, `migrate` exit 0, web/worker sehat) dan bahwa pemisahan secret bekerja. Pakai nama project terpisah dan file env sementara **di luar repo** berisi nilai acak/dummy (R2 dan Drive boleh dummy; worker tetap harus berjalan dan idle). Jangan memakai project `frameselect` atau port 3000/5432/5433/6379.

```bash
E=/path/di-luar-repo/prodtest.env   # semua variabel .env.example; R2_* dan secret = nilai dummy/acak
P="docker compose -p frameselect-prodtest --env-file $E -f infra/docker-compose.yml"
$P up -d --build postgres redis migrate web worker     # tanpa cloudflared: tidak ada token Tunnel asli
$P ps -a                                                # migrate Exited (0); web/worker healthy
$P exec web node -e "fetch('http://127.0.0.1:3000/health/ready').then(r=>console.log(r.status))"   # 200
$P exec worker node -e "fetch('http://127.0.0.1:4001').then(r=>console.log(r.status))"            # 200
$P config | awk '/^  web:/,/^  worker:/' | grep -E 'R2_|OWNER|owner|TUNNEL'                       # harus kosong
$P run --rm -w /app worker node node_modules/tsx/dist/cli.mjs ops/bootstrap-admin.ts admin@example.com 'kata-sandi-uji-1' 'Admin Uji'
$P down -v                                              # hapus volume uji
```

Untuk backup/restore pada stack uji, ekspor `COMPOSE_PROJECT_NAME=frameselect-prodtest COMPOSE_FILE=$PWD/infra/docker-compose.yml COMPOSE_ENV_FILES=$E` lalu jalankan `ops/backup.sh` (membutuhkan `age`, `aws`, dan bucket; untuk uji lokal cukup `pg_dump | age` manual) dan `ops/restore-test.sh file.dump.age`. Restore test harus **gagal** untuk dump tanpa grant (`pg_dump --no-acl`) dan lulus untuk dump hasil `ops/backup.sh` atau dengan `--apply-grants`.
