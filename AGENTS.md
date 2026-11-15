# AGENTS.md — Aturan bersama untuk semua coding agent

File ini dibaca oleh **Codex** dan **Claude Code** (lewat `CLAUDE.md`). Kedua agent bekerja **paralel** pada repo yang sama melalui Orca, jadi aturan di bawah ini wajib diikuti agar pekerjaan tidak saling bertabrakan.

## Proyek

Frameselect: SaaS multi-tenant yang mengubah folder Google Drive menjadi galeri pemilihan foto privat (link unik + PIN 6 digit, kuota pilihan, komentar, final submit). Status: **MVP closed beta** — tujuan saat ini adalah MVP berjalan secepat mungkin di satu VPS, tanpa menutup jalur scale-up.

## Sumber kebenaran

1. Kode yang berjalan.
2. `docs/` — `architecture-mvp.md`, `api-v1.md`, `operations.md`, `threat-model.md`, `testing.md`.
3. Dokumen di root (`prd.md`, `architecture.md`, `api.md`, `database.md`, `deployment.md`, `techStack.md`) hanya **konteks awal** dan sebagian sudah usang. Jika bertentangan dengan `docs/`, ikuti `docs/`.

Jika perubahan Anda mengubah perilaku yang didokumentasikan di `docs/`, perbarui dokumennya di PR yang sama.

## Struktur monorepo (pnpm workspace)

| Path | Package | Isi |
|---|---|---|
| `apps/web` | `@frameselect/web` | Next.js 16: website, dashboard, API `/api/v1` |
| `apps/media-worker` | `@frameselect/media-worker` | BullMQ: Drive ingest → Sharp → WebP → R2, lifecycle, outbox dispatcher |
| `packages/contracts` | `@frameselect/contracts` | Skema Zod dan konstanta bersama |
| `packages/core` | `@frameselect/core` | crypto, Argon2id, token HMAC, media signing, `AppError` |
| `packages/db` | `@frameselect/db` | Drizzle schema, migrasi SQL, helper RLS (`withTenant`, `withPlatformAdmin`) |
| `workers/media-edge` | `@frameselect/media-edge` | Cloudflare Worker: validasi cookie HMAC sebelum membaca R2 privat |
| `infra/` | — | Dockerfile, Docker Compose, bootstrap PostgreSQL |
| `ops/` | — | bootstrap admin, backup, restore test |

## Perintah

Prasyarat: Node.js 24, pnpm 10.20.

```bash
pnpm install
pnpm typecheck      # semua package
pnpm test           # unit test (vitest)
pnpm lint           # eslint
pnpm check          # typecheck + test + lint
pnpm dev            # web
pnpm dev:worker     # media worker
pnpm db:generate    # generate migrasi Drizzle
pnpm db:migrate     # jalankan migrasi (role owner)
```

Layanan lokal: `docker compose -f infra/docker-compose.yml -f infra/docker-compose.dev.yml up postgres redis -d`.

## Definisi selesai (WAJIB sebelum push / PR)

GitHub Actions saat ini **tidak berjalan** (masalah billing akun), jadi verifikasi dilakukan oleh agent sendiri:

1. `pnpm check` lulus tanpa error.
2. Jika menyentuh `apps/web`: `pnpm --filter @frameselect/web build` juga lulus.
3. Jika menyentuh `packages/db`, migrasi, atau route yang dicerminkan integration suite (`public/galleries/[token]/feedback/route.ts` dan `galleries/[id]/import/route.ts` di `apps/web/src/app/api/v1/`): `pnpm test:integration` juga lulus (butuh Docker, port 5433). Suite memeriksa fingerprint route tersebut, jadi perubahan route wajib disertai pembaruan mirror di `packages/db/integration/transactions.ts`.
4. Perilaku baru atau bug fix disertai test bila memungkinkan.
5. Tulis di deskripsi PR perintah apa saja yang dijalankan dan hasilnya. Jangan klaim lulus tanpa menjalankannya.

## Aturan kerja paralel (Claude + Codex)

- **Jangan pernah commit langsung ke `main`.** Satu tugas = satu branch/worktree = satu PR.
- Nama branch: `claude/<topik-singkat>` atau `codex/<topik-singkat>`.
- Tetap pada lingkup tugas. **Jangan reformat atau merapikan file di luar tugas Anda** — beberapa file route ditulis padat dalam satu baris; mereformatnya akan menimbulkan konflik merge dengan agent lain. Merapikan file boleh hanya jika itu tugasnya.
- Sebelum membuka PR: `git fetch origin && git rebase origin/main`, lalu jalankan ulang `pnpm check`.
- Area rawan konflik — ubah seminimal mungkin dan sebutkan di PR jika tersentuh:
  - `packages/db/src/schema.ts` dan `packages/db/migrations/`
  - `packages/contracts/src/index.ts`
  - `pnpm-lock.yaml` (jangan menambah dependency tanpa alasan jelas di PR)
  - `infra/docker-compose*.yml`
- **Migrasi database:** hanya satu migrasi baru per PR. Rebase ke `main` terbaru tepat sebelum `pnpm db:generate` agar nomor migrasi tidak bentrok. **Jangan pernah mengedit migrasi yang sudah ada di `main`** — buat migrasi perbaikan baru.
- Jika ragu tentang keputusan produk atau arsitektur, berhenti dan tanyakan ke pemilik proyek, jangan menebak.

## Aturan keamanan (tidak boleh dilanggar)

- **Tenant tidak pernah berasal dari input klien** (header, body, query). Ambil dari session + membership (`requireTenantContext()` di `apps/web/src/lib/session.ts`).
- Setiap query data bisnis berjalan di dalam `withTenant(tenantId, tx => ...)` dari `@frameselect/db`. Operasi admin platform memakai `withPlatformAdmin`. Jangan memakai `db` mentah untuk data tenant.
- Tabel bisnis baru wajib punya `tenant_id`, `ENABLE ROW LEVEL SECURITY`, dan policy berbasis `current_setting('app.tenant_id', true)` — ikuti pola tabel yang sudah ada di `packages/db/migrations/0000_frameselect_mvp.sql`. Role runtime `frameselect_app` harus tetap `NOBYPASSRLS` dan bukan pemilik tabel (karena itu RLS tetap berlaku untuknya).
- Endpoint publik galeri tidak boleh mengembalikan Drive ID/URL, file original, hash PIN, atau token mentah.
- Jangan mencatat PIN, token, cookie, atau URL Drive di log.
- Feedback klien wajib idempotent (`Idempotency-Key`) dan memakai revision (`If-Match`); jangan melewati transaksi `FOR UPDATE` + pengecekan kuota.
- File original dari Drive tidak boleh ditulis ke disk atau storage permanen — streaming Drive → Sharp → R2 saja.
- Komentar klien adalah plain text (maks 300 karakter); jangan render sebagai HTML.

## Secret

- **Jangan pernah commit** `.env`, `.env.production`, API key, kredensial R2/Resend/Turnstile, token Tunnel, atau signing secret. Hanya `.env.example` (berisi placeholder) yang boleh di-commit.
- Jika butuh variabel environment baru, tambahkan placeholder dan komentarnya ke `.env.example`.
- Jangan scraping halaman Google Drive; gunakan Drive API resmi.

## Batas MVP (jangan diubah tanpa persetujuan)

Maks 300 foto per galeri (level teratas folder); JPEG/PNG/WebP, maks 25 MB dan 60 MP; PIN 6 digit; komentar maks 300 karakter; expiry default 30 hari, maks 90 hari; varian WebP thumb 480 / grid 960 / preview 1600.

## Bahasa

Teks UI dan pesan error untuk pengguna dalam **Bahasa Indonesia**. Nama variabel, fungsi, dan commit message dalam bahasa Inggris.
