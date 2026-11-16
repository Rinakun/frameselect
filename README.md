# Frameselect

Frameselect adalah SaaS multi-tenant untuk mengubah folder Google Drive menjadi galeri pemilihan foto yang cepat, privat, dan mudah ditindaklanjuti. Rilis pertama ditujukan untuk **closed beta**: akun studio dibuat oleh platform admin; registrasi publik, billing, dan OAuth belum diaktifkan.

## Status implementasi

Fondasi MVP telah tersedia sebagai modular monolith:

- landing page, permintaan beta, login/reset password, undangan, Privacy, dan Terms;
- dashboard studio, pembuatan galeri, progres, publish, resync, hasil, audit, dan unlock;
- galeri klien mobile-first dengan PIN, Turnstile, cursor pagination, lightbox, filter, komentar, autosave, quota, revision conflict, dan final lock;
- PostgreSQL RLS, Better Auth, Redis/BullMQ, outbox, worker Drive/Sharp/R2, dan edge authorization Worker;
- Docker Compose single-VPS, health checks, CI, backup terenkripsi, dan restore test.

## Struktur monorepo

```text
apps/web              Next.js 16: website, dashboard, API v1
apps/media-worker     BullMQ: Drive ingest, Sharp, R2, lifecycle
packages/contracts    Zod contracts dan konstanta bersama
packages/core         crypto, Argon2id, token, media signing
packages/db           Drizzle schema, SQL migration, RLS helpers
workers/media-edge    Cloudflare Worker untuk private R2
infra                 Dockerfiles, Compose, PostgreSQL bootstrap
ops                   bootstrap admin, backup, restore test
docs                  sumber kebenaran implementasi MVP
```

## Menjalankan lokal

Prasyarat: Node.js 24, pnpm 10, Docker/Compose, serta akun Google Cloud dan Cloudflare untuk menguji pipeline media penuh.

```bash
cp .env.example .env
pnpm install
docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.dev.yml up postgres redis -d
pnpm db:migrate
pnpm admin:bootstrap admin@example.com 'kata-sandi-yang-kuat' 'Admin Frameselect'
pnpm dev
```

Jalankan worker pada terminal kedua:

```bash
pnpm dev:worker
```

Untuk mengimpor foto, gunakan service account Google (disarankan): atur `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` untuk lokal atau `GOOGLE_SERVICE_ACCOUNT_KEY_B64` di production, lalu bagikan folder ke email service account sebagai Viewer. `GOOGLE_DRIVE_API_KEY` adalah fallback development dan memerlukan folder “Anyone with the link”. Jangan menggunakan scraping halaman Drive.

Folder uji juga harus berisi **file verifikasi studio**: file kosong atau Google Doc bernama `frameselect-<kode studio>` (lihat nama persisnya di halaman Pengaturan atau form galeri baru; kode tersimpan di `tenants.drive_verification_code`). File itu boleh juga ditaruh di folder induk langsung. Tanpa file itu pembuatan galeri ditolak `DRIVE_FOLDER_NOT_VERIFIED` dan worker tidak mengimpor folder. Pengecualian hanya untuk development tanpa kredensial Drive sama sekali. Detail: `docs/operations.md` § Verifikasi folder Drive.

## Variabel penting

Salin `.env.example`, lalu isi secret yang berbeda minimal 32 byte untuk Better Auth, sesi klien, cookie media, dan hashing IP. Runtime database wajib memakai role `frameselect_app` dengan `NOBYPASSRLS`; migrasi memakai `frameselect_owner`.

Nilai berikut tidak boleh masuk repository: password database, API key Drive, kredensial R2, Resend, Turnstile, token Tunnel, dan seluruh signing secret. Di VPS simpan `.env.production` sebagai `root:root` mode `0600`.

Compose production memakai `.env.production` hanya untuk interpolasi (`--env-file`); tiap service menerima daftar variabelnya sendiri, jadi `web` tidak melihat kunci R2, password owner PostgreSQL, atau token Tunnel (lihat komentar di `.env.example`). Development lokal tidak berubah: `pnpm dev`/`pnpm dev:worker` membaca `.env` langsung dan Compose dev hanya menjalankan `postgres` dan `redis`. Image worker/migrate tidak memakai pnpm saat runtime; di dalam container gunakan `node node_modules/tsx/dist/cli.mjs ...` (lihat [checklist deploy](docs/deploy-checklist.md)).

## Perintah

```bash
pnpm typecheck          # semua package
pnpm test               # unit tests
pnpm lint               # lint workspace
pnpm build              # production build
pnpm db:generate        # generate perubahan Drizzle
pnpm db:migrate         # migrasi SQL sebagai owner
pnpm admin:bootstrap    # membuat admin pertama
```

## Sumber kebenaran

- [Arsitektur MVP](docs/architecture-mvp.md)
- [Kontrak API v1](docs/api-v1.md)
- [Operasional dan deployment](docs/operations.md)
- [Threat model](docs/threat-model.md)
- [Test plan](docs/testing.md)

Dokumen lama pada root dipertahankan sebagai konteks awal, tetapi keputusan MVP di `docs/` dan kode yang berjalan mengunggulinya.

## Batas MVP

- maksimal 300 foto pada level teratas folder;
- JPEG, PNG, WebP; maksimal 25 MB dan 60 MP;
- PIN selalu 6 digit, komentar maksimal 300 karakter;
- expiry default 30 hari, maksimal 90 hari;
- original tidak disimpan permanen;
- target single-VPS best-effort 99,5%, RPO 24 jam, RTO 4 jam—belum merupakan SLA 99,9%.

Privacy dan Terms masih berupa draf dan wajib ditinjau penasihat hukum Indonesia sebelum registrasi publik atau penjualan.
