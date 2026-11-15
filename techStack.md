# Frameselect — Rekomendasi Tech Stack

**Versi Dokumen:** 1.0
**Klasifikasi:** Internal — Technical Architecture
**Konteks:** Aplikasi web pemilihan foto wisuda berbasis link Google Drive, dengan model multi-tenant (Photographer + Admin Platform) dan akses client tanpa login (PIN-protected).

---

## 1. Ringkasan Eksekutif

Frameselect adalah platform SaaS multi-tenant yang memungkinkan **photographer** mengunggah tautan Google Drive berisi hasil foto wisuda per klien, lalu **client** mengakses galeri melalui tautan unik yang diamankan PIN, memilih foto (dengan batas kuota), memberi komentar, dan hasilnya tersimpan sebagai riwayat yang dapat dilihat photographer.

Karakteristik teknis kunci:

| Aspek | Karakteristik | Implikasi Teknis |
|---|---|---|
| **Model tenancy** | Multi-tenant (platform → photographer → client) | Isolasi data per tenant, RBAC, row-level security |
| **Akses client** | Tanpa login, PIN-protected unique link | Token berbasis slug + PIN hashing + rate limiting |
| **Sumber foto** | Google Drive per client (link eksternal) | Integrasi Drive API, caching, konversi WebP |
| **Volume per galeri** | 100–300 foto | Image optimization pipeline, lazy loading, CDN |
| **Format tampilan** | WebP | Konversi on-ingest, caching, fallback |
| **Interaksi client** | Seleksi + komentar + kuota pilihan | State management, optimistic UI, validasi server-side |
| **Riwayat** | Data pilihan & riwayat akses tersimpan | Audit log, versioning, retensi |

---

## 2. Prinsip Arsitektur

- **Security-first**: PIN tidak disimpan plaintext, token unik tidak dapat ditebak (cryptographically random), rate limiting pada endpoint publik.
- **Tenant isolation**: Setiap query data wajib ter-scope ke `tenant_id` (photographer) dan `gallery_id`.
- **Cost-aware**: Google Drive adalah sumber data eksternal; gunakan caching agresif agar tidak membebani Drive API quota.
- **Performance**: Gambar di-serve sebagai WebP via CDN, bukan langsung dari Drive.
- **Observability**: Logging terstruktur, error tracking, dan audit trail untuk riwayat.

---

## 3. Rekomendasi Tech Stack (High-Level)

| Layer | Rekomendasi Utama | Alternatif |
|---|---|---|
| **Frontend** | Next.js 14+ (App Router) + TypeScript | Remix, Nuxt 3 |
| **UI / Styling** | Tailwind CSS + shadcn/ui | Chakra UI, Mantine |
| **State & Data Fetching** | TanStack Query + Zustand | SWR + Context |
| **Backend API** | Next.js Route Handlers / NestJS (separate service) | Fastify, Hono |
| **Database** | PostgreSQL 16 (Neon / Supabase / RDS) | MySQL 8 |
| **ORM** | Prisma | Drizzle ORM |
| **Autentikasi (Photographer/Admin)** | Auth.js (NextAuth) + Credentials/OAuth | Clerk, Supabase Auth |
| **Penyimpanan Gambar Cache** | S3-compatible (Cloudflare R2 / AWS S3) | Supabase Storage |
| **CDN & Image Delivery** | Cloudflare (R2 + CDN) + Next/Image | CloudFront + Imgix |
| **Image Processing** | Sharp (Node.js) di background worker | Cloudinary, imgproxy |
| **Background Jobs** | BullMQ + Redis | Inngest, Trigger.dev |
| **Cache / Rate Limit** | Redis (Upstash) | Memcached |
| **Integrasi Drive** | Google Drive API v3 (OAuth service account / user OAuth) | rclone bridge |
| **Email / Notifikasi** | Resend / Postmark | SendGrid |
| **Deployment** | Vercel (frontend/API) + Fly.io/Railway (worker) | AWS ECS, GCP Cloud Run |
| **Monitoring** | Sentry + Axiom/Better Stack | Datadog |
| **Analytics** | PostHog | Plausible |

---

## 4. Detail per Layer

### 4.1 Frontend

| Komponen | Pilihan | Alasan |
|---|---|---|
| **Framework** | **Next.js 14+ (App Router)** | SSR/ISR untuk galeri publik (SEO-friendly, cepat), RSC untuk mengurangi JS bundle |
| **Bahasa** | **TypeScript** | Type safety lintas frontend–backend |
| **Styling** | **Tailwind CSS** + **shadcn/ui** | Konsistensi desain, komponen aksesibel, cepat dikembangkan |
| **Data Fetching** | **TanStack Query** | Caching, retry, optimistic updates untuk seleksi foto |
| **State Lokal** | **Zustand** | State ringan untuk kuota seleksi & filter galeri |
| **Image UI** | **next/image** + WebP | Lazy loading, placeholder blur, responsive srcset |
| **Form & Validasi** | **React Hook Form** + **Zod** | Validasi PIN, komentar, form admin |
| **Galeri** | **PhotoSwipe / react-photo-view** | Lightbox performan untuk 100–300 foto |

**Pertimbangan UX client (mobile-first):** mayoritas client mengakses via ponsel; gunakan galeri grid responsif, gesture swipe, indikator kuota sticky, dan progres seleksi yang jelas.

---

### 4.2 Backend

| Komponen | Pilihan | Catatan |
|---|---|---|
| **API Layer** | **Next.js Route Handlers** untuk MVP → migrasi ke **NestJS** jika kompleks | NestJS memberi modularitas, DI, dan validasi enterprise |
| **Validasi** | **Zod** (shared schema client/server) | Single source of truth |
| **Pola Arsitektur** | Modular monolith → service extraction bila perlu | Menghindari over-engineering di awal |
| **Auth Session** | **Auth.js** dengan JWT/session DB | Multi-role: `admin_platform`, `photographer` |
| **Akses Publik Client** | Custom token middleware (slug + PIN) | Tanpa user account |

**Endpoint publik client** harus melalui middleware khusus yang menangani:
- Validasi slug galeri (random, non-enumerable)
- Verifikasi PIN (bcrypt/argon2)
- Session cookie pendek (misal 12–24 jam) agar PIN tidak diminta setiap request
- Rate limiting per IP + per galeri

---

### 4.3 Database

**Rekomendasi: PostgreSQL 16** (Neon / Supabase / AWS RDS).

Alasan:
- Relasi kompleks (tenant → gallery → photo → selection → comment)
- Dukungan **JSONB** untuk metadata Drive (fileId, thumbnail link, dll.)
- **Row-Level Security (RLS)** untuk isolasi tenant
- Full-text search untuk komentar/riwayat

**Skema inti (ringkas):**

| Tabel | Fungsi Kunci |
|---|---|
| `tenants` / `photographers` | Data photographer (tenant) |
| `galleries` | Per client: `slug`, `pin_hash`, `drive_folder_id`, `max_selection` |
| `photos` | Metadata + `webp_url`, `drive_file_id`, urutan |
| `selections` | Foto yang dipilih client (unique per gallery+photo) |
| `comments` | Komentar per foto/galeri |
| `access_logs` | Riwayat akses client (IP, timestamp, user-agent) |
| `audit_logs` | Aksi photographer/admin |

**Index wajib:** `(tenant_id)`, `(gallery_id)`, unique `(gallery_id, photo_id)` pada selections, index pada `slug`.

---

### 4.4 Integrasi Google Drive & Image Pipeline

Ini adalah **titik kritis** performa dan biaya.

**Alur:**
1. Photographer menempelkan link/folder Drive di dashboard.
2. Sistem mem-parse `folder_id` dan memvalidasi akses.
3. Worker menarik daftar file (Drive API `files.list`) → simpan metadata.
4. Untuk tiap file: konversi ke **WebP** (Sharp) + generate thumbnail (300px, 800px, 1600px).
5. Simpan hasil ke **R2/S3**, simpan URL di DB.
6. Galeri client menyajikan WebP dari CDN — **Drive hanya diakses saat ingest/refresh**.

**Pilihan teknis:**

| Komponen | Pilihan | Alasan |
|---|---|---|
| **Drive Access** | Google Drive API v3, OAuth per photographer | Menghormati quota & hak akses |
| **Re-ingest** | Cron / manual refresh | Menangani foto baru |
| **Image Processor** | **Sharp** di worker | Cepat, hemat memori, output WebP native |
| **Storage** | **Cloudflare R2** | Zero egress fee — sangat hemat untuk galeri gambar |
| **CDN** | Cloudflare CDN di depan R2 | Latensi rendah, cache immutable |
| **Cache key** | `photo_id/width.format` | Immutable + cache-control panjang |

> **Catatan biaya:** Menyajikan langsung dari Drive `thumbnail` link tidak scalable (rate limit, tidak WebP, tidak bisa dikontrol). Selalu **cache ke storage sendiri**.

---

### 4.5 Background Jobs & Caching

| Kebutuhan | Solusi |
|---|---|
| **Job queue** (ingest, konversi, notifikasi) | **BullMQ + Redis (Upstash)** |
| **Scheduler** (refresh Drive, cleanup) | BullMQ repeatable jobs / cron |
| **Rate limiting** | **Upstash Redis** + `@upstash/ratelimit` |
| **Session & PIN throttle cache** | Redis |
| **App cache** (metadata galeri) | Redis / Next revalidation |

**Job yang perlu dijalankan:**
- `drive.ingest` — tarik & proses foto
- `image.convert` — WebP + thumbnail
- `gallery.expire` — auto-arsip galeri lama
- `notify.photographer` — notifikasi saat client selesai memilih

---

### 4.6 Multi-Tenancy & RBAC

| Role | Akses |
|---|---|
| **Admin Platform** | Kelola photographer, monitoring sistem, billing |
| **Photographer** | CRUD galeri miliknya, lihat pilihan & riwayat client |
| **Client** | Hanya galeri yang di-share (scope via token) |

**Implementasi:**
- Setiap tabel ber-tenant punya `tenant_id` (photographer_id).
- Terapkan **RLS** di PostgreSQL sebagai lapisan pertahanan kedua.
- Middleware otorisasi di API: `requireRole('photographer')` + `assertTenantOwnership(resourceId)`.

---

### 4.7 Keamanan

| Area | Kontrol |
|---|---|
| **PIN** | **Argon2id** hashing, min 4–6 digit, rate limit 5x/menit, lockout sementara |
| **Slug** | 128-bit random (`nanoid` custom alphabet), **tidak sequential** |
| **Session client** | HttpOnly, Secure, SameSite=Lax cookie, TTL 12–24 jam |
| **Rate limiting** | Per IP + per slug + per PIN attempt |
| **Bot protection** | Cloudflare Turnstile pada form PIN |
| **Data at rest** | Enkripsi DB (provider-level), secrets via Vault/1Password |
| **Audit trail** | Log semua aksi photographer & akses client |
| **PII** | Minimalisasi data; retensi akses log terbatas |
| **CSP & headers** | Helmet / Next security headers |

---

### 4.8 Performa & Skalabilitas

Target: galeri 100–300 foto, WebP, mobile-first.

| Teknik | Detail |
|---|---|
| **Image variants** | Thumb (300w), medium (800w), full (1600w) — semuanya WebP |
| **Lazy loading** | `next/image` + intersection observer; hanya load viewport |
| **Pagination / virtualisasi** | Muat bertahap (misal 30/scroll) untuk 300 foto |
| **Preload / prefetch** | Prefetch saat foto masuk viewport |
| **CDN caching** | `Cache-Control: public, max-age=31536000, immutable` |
| **DB pooling** | PgBouncer / Neon pooling |
| **Read replicas** | Opsional bila trafik tinggi |

**Estimasi:** 300 foto × ~3 varian × ~80KB WebP ≈ ~72MB/galeri — sangat ringan di CDN.

---

### 4.9 Riwayat & Audit

- **`access_logs`**: setiap akses client (slug, waktu, IP hashed, UA) untuk melacak aktivitas.
- **`selection_history`**: snapshot pilihan (append-only) → photographer bisa melihat perubahan pilihan.
- **`comment`**: tersimpan dengan timestamp, dapat di-respons photographer.
- Ekspor riwayat ke CSV/PDF untuk photographer (job async).

---

## 5. Arsitektur Deployment (Rekomendasi)

```
┌─────────────┐
│  Client     │──┐
│ (Browser)   │  │
└─────────────┘  │    ┌───────────────────────┐
                 ├───▶│  Cloudflare (CDN/WAF) │
┌─────────────┐  │    └───────────┬───────────┘
│ Photographer│──┘                │
│ / Admin UI  │                   ▼
└─────────────┘        ┌───────────────────────┐
                       │  Next.js (Vercel)     │
                       │  SSR + API Handlers   │
                       └───┬───────────┬───────┘
                           │           │
              ┌────────────▼──┐   ┌────▼─────────┐
              │ PostgreSQL    │   │ Redis        │
              │ (Neon)        │   │ (Upstash)    │
              └───────────────┘   └────┬─────────┘
                                       │
                         ┌─────────────▼──────────┐
                         │ Worker (Fly.io/Railway)│
                         │ BullMQ + Sharp         │
                         └──────┬─────────┬───────┘
                                │         │
                     ┌──────────▼──┐  ┌───▼──────────┐
                     │ R2 / S3     │  │ Google Drive │
                     │ (WebP cache)│  │ API v3       │
                     └─────────────┘  └──────────────┘
```

---

## 6. Estimasi Biaya (skala awal — indikatif)

| Layanan | Tier | Estimasi Bulanan |
|---|---|---|
| Vercel | Pro | ~$20 |
| Neon PostgreSQL | Launch/Scale | $0–$19 |
| Upstash Redis | Pay-as-you-go | ~$5–15 |
| Cloudflare R2 | Storage + ops | ~$1–10 (zero egress) |
| Cloudflare CDN/WAF | Free/Pro | $0–20 |
| Fly.io Worker | Shared CPU | ~$10–20 |
| Sentry + Resend | Free/Startup | $0–26 |
| **Total indikatif** | | **~$50–130/bulan** |

---

## 7. Rekomendasi MVP vs Enterprise

| Fase | Scope |
|---|---|
| **MVP (Fase 1)** | Photographer upload link Drive + slug/PIN; client galeri WebP + pilih + kuota + komentar; dashboard photographer lihat pilihan & riwayat. |
| **Fase 2** | Multi-tenant billing, notifikasi email/WA, ekspor CSV/PDF, refresh Drive otomatis. |
| **Fase 3** | Admin platform analytics, white-label, API publik, integrasi WhatsApp. |

---

## 8. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Drive API quota / rate limit | Ingest gagal/lambat | Cache ke R2, retry dengan backoff, batch list |
| File dihapus/dipindah di Drive | Gambar broken | Cek berkala via job, tandai status, alert photographer |
| Brute force PIN | Akses tidak sah | Rate limit + Turnstile + lockout |
| Tenant data leak | Kritis | RLS + ownership check + audit + penetration test |
| Beban 300 foto di mobile | UX buruk | WebP varian, lazy load, virtualisasi |
| Biaya egress gambar | Membengkak | R2 zero egress + CDN cache immutable |

---

## 9. Kesimpulan

Tech stack yang direkomendasikan mengoptimalkan **kesederhanaan operasional** (Next.js + PostgreSQL + R2) sekaligus memenuhi kebutuhan **enterprise** (multi-tenant, RLS, audit, rate limiting). Inti desainnya adalah:

1. **Google Drive sebagai sumber, bukan delivery** — semua gambar di-cache ke R2 sebagai WebP.
2. **Akses client berbasis token + PIN** dengan session cookie pendek dan proteksi brute-force.
3. **PostgreSQL + RLS** untuk isolasi tenant, **Redis/BullMQ** untuk job & throttle.
4. **Cloudflare + R2** untuk performa gambar dan biaya egress nol.
