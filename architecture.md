# Arsitektur Sistem — Frameselect

| Item | Keterangan |
|---|---|
| **Nama Produk** | Frameselect |
| **Jenis Dokumen** | Software Architecture Document (SAD) |
| **Versi** | 1.0 |
| **Status** | Final Draft — untuk review teknis |
| **Arsitek** | Tim Engineering |
| **Cakupan** | Arsitektur logis, komponen, aliran data, keamanan, skalabilitas, operasional |

---

## 1. Ringkasan Eksekutif

**Frameselect** adalah aplikasi berbasis web (SaaS multi-tenant) yang memungkinkan **photographer** membagikan galeri foto hasil wisuda kepada **client** melalui tautan unik yang dilindungi PIN, tanpa client perlu membuat akun. Foto tidak diunggah ulang ke platform, melainkan **diambil langsung dari Google Drive** yang sudah dimiliki photographer, lalu ditampilkan sebagai **derivatif WebP** yang di-cache pada object storage agar cepat, hemat bandwidth, dan tidak membebani kuota Google Drive API.

Client memilih foto dengan **kombinasi penanda pilihan (selection) dan komentar**, dibatasi oleh **kuota pilihan per galeri** yang ditentukan photographer. Seluruh pilihan, komentar, dan riwayat aktivitas tersimpan permanen sehingga photographer memiliki jejak audit yang jelas.

**Keputusan arsitektur inti:**

- **Modular monolith** (bukan microservices) pada fase awal — kompleksitas domain masih terkendali, tim kecil, dan batas modul dijaga secara disiplin agar dapat diekstraksi di masa depan.
- **PostgreSQL dengan Row-Level Security (RLS)** sebagai isolasi tenant utama.
- **Read-only Google Drive + cache derivatif di object storage** sebagai strategi utama performa dan ketahanan terhadap rate limit.
- **Queue-based media pipeline** untuk transcode WebP secara asinkron dan *pre-warm* saat galeri dipublikasikan.
- **Magic link + PIN** sebagai model autentikasi client (zero-friction, tanpa akun).

---

## 2. Tujuan dan Ruang Lingkup

### 2.1 Tujuan Arsitektur

- Menyajikan galeri **100–300 foto** per tautan dengan waktu muat awal **< 2,5 detik** pada jaringan 4G.
- Menjamin **isolasi data antar-tenant** (studio photographer) pada level database dan storage.
- Menyediakan **jejak audit lengkap** atas pilihan dan komentar client.
- Menjaga biaya operasional tetap rendah dengan **caching agresif** dan **tanpa penyimpanan foto original** jangka panjang.

### 2.2 Di Dalam Ruang Lingkup

- Dashboard photographer (kelola galeri, tautan, kuota pilihan, review hasil).
- Halaman galeri client berbasis tautan + PIN.
- Pemilihan foto, komentar, dan pembatasan jumlah pilihan.
- Riwayat aktivitas dan audit trail.
- Panel admin platform (tenant management, kuota, monitoring).

### 2.3 Di Luar Ruang Lingkup (Fase 1)

- Editing foto, retouching, atau pengiriman file final ke client.
- Pembayaran/eskrow otomatis (hanya integrasi manual di fase awal).
- Aplikasi mobile native (fokus pada **responsive web**).
- Sinkronisasi dua arah ke Google Drive (Drive bersifat **read-only source of truth**).

---

## 3. Asumsi dan Batasan

| Kategori | Asumsi / Batasan | Dampak Arsitektur |
|---|---|---|
| **Sumber Foto** | Folder Google Drive dibagikan ke **Service Account** sebagai *Viewer* | Menghindari ketergantungan pada link publik "anyone with link" |
| **Volume** | 100–300 foto per galeri, ± 3–8 MB per foto original | Derivatif WebP wajib, original tidak disimpan permanen |
| **Format Tampilan** | Hanya **WebP** yang disajikan ke browser | Fallback JPEG opsional untuk browser legacy |
| **Autentikasi Client** | Tanpa akun, tautan unik + PIN | Token harus *unforgeable* dan tidak dapat dienumerasi |
| **Musiman** | Lonjakan trafik pada musim wisuda (puncak 5–10× baseline) | Autoscaling + pre-warm cache + kapasitas CDN |
| **Kuota Google API** | Rate limit per project dan per user | Wajib batching, backoff eksponensial, dan caching |

---

## 4. Aktor dan Peran

| Aktor | Autentikasi | Tanggung Jawab Utama |
|---|---|---|
| **Client** | Tautan unik + PIN (tanpa akun) | Melihat galeri, memilih foto, memberi komentar |
| **Photographer** | Email + password / Google OAuth, RBAC `photographer` | Membuat galeri, menempelkan link Drive, mengatur kuota pilihan, meninjau hasil |
| **Admin Platform** | MFA wajib, RBAC `platform_admin` | Mengelola tenant, kuota, penagihan, audit lintas tenant |
| **Sistem (Worker)** | Service credential internal | Sinkronisasi Drive, transcode WebP, notifikasi, retensi data |

> **Catatan RBAC:** Photographer hanya dapat mengakses data dengan `tenant_id` miliknya. Admin platform memiliki akses lintas tenant **hanya melalui jalur terkontrol** (read-only + audit log wajib).

---

## 5. Kebutuhan Fungsional Utama

| ID | Kebutuhan | Prioritas |
|---|---|---|
| **FR-01** | Photographer menempelkan URL folder Drive; sistem memvalidasi & mengekstrak `folderId` | Must |
| **FR-02** | Sistem men-generate **tautan unik** per galeri (`/g/{token}`) | Must |
| **FR-03** | Client membuka tautan → diminta PIN → verifikasi → galeri tampil | Must |
| **FR-04** | Galeri menampilkan grid foto WebP dengan lazy loading dan lightbox | Must |
| **FR-05** | Client menandai foto sebagai **dipilih** dan menambahkan **komentar** | Must |
| **FR-06** | Sistem menolak pilihan melebihi `max_select` galeri | Must |
| **FR-07** | Photographer melihat rekap pilihan + komentar + riwayat aktivitas | Must |
| **FR-08** | Photographer dapat menonaktifkan/memperpanjang masa berlaku tautan | Should |
| **FR-09** | Notifikasi email/WhatsApp ke client saat galeri siap | Should |
| **FR-10** | Ekspor rekap pilihan (CSV/PDF) untuk keperluan produksi cetak | Could |

---

## 6. Kebutuhan Non-Fungsional (NFR)

| Aspek | Target | Mekanisme |
|---|---|---|
| **Ketersediaan** | **99,9%** bulanan (galeri client) | Multi-AZ, health check, graceful degradation |
| **Latensi API** | p95 **< 300 ms** (non-media) | Redis cache, indeks DB, connection pooling |
| **Waktu Muat Galeri** | LCP **< 2,5 s** pada 4G | WebP derivatif, CDN, lazy loading, LQIP |
| **Skalabilitas** | 10.000 galeri aktif, 500 req/s puncak | Stateless API + HPA + queue workers |
| **Keamanan** | OWASP Top 10 terpenuhi, PIN brute-force resistant | Rate limit, argon2id, signed URL |
| **Durabilitas Data** | **RPO ≤ 5 menit**, **RTO ≤ 1 jam** | PITR PostgreSQL, backup harian, DR runbook |
| **Observabilitas** | Trace 100% request, alert < 5 menit | OpenTelemetry, metrics, log terstruktur |
| **Kepatuhan** | Retensi data dapat dikonfigurasi, hak hapus | Soft delete + purge job |

---

## 7. Pola Arsitektur yang Digunakan

| Pola | Penerapan | Alasan |
|---|---|---|
| **Modular Monolith** | Satu deployable API dengan modul `auth`, `gallery`, `selection`, `media`, `billing` | Kompleksitas domain belum membenarkan microservices; boundary tetap tegas |
| **Multi-Tenancy Shared Schema + RLS** | Kolom `tenant_id` + PostgreSQL RLS | Biaya operasional rendah, isolasi kuat di level DB |
| **Backend-for-Frontend (BFF)** | Next.js route handler sebagai BFF tipis | SSR untuk halaman galeri, agregasi respons |
| **Cache-Aside + Write-Through Metadata** | Redis untuk metadata galeri & manifest foto | Mengurangi query DB berulang |
| **Queue-Based Load Leveling** | BullMQ/SQS untuk transcode & notifikasi | Meredam lonjakan, retry terkontrol |
| **Strangler-Friendly Boundary** | Modul `media` diisolasi dengan antarmuka internal | Siap diekstraksi menjadi service mandiri |
| **Transactional Outbox** | Tabel `outbox` untuk event domain | Konsistensi event tanpa dual-write |
| **Tokenized Public Access** | Tautan opaque + PIN + signed CDN URL | Akses tanpa akun tetap aman |
| **CQRS Ringan** | Read model manifest galeri dipisah dari write model seleksi | Grid 300 foto cepat dibaca |

---

## 8. Diagram Topologi Sistem

```mermaid
graph TD
    subgraph Users["Aktor Pengguna"]
        C1["Browser Client<br/>Mobile / Desktop"]
        C2["Browser Photographer<br/>Dashboard"]
        C3["Browser Admin Platform"]
    end

    subgraph Edge["Edge & Delivery Layer"]
        CDN["CDN + WAF<br/>Static Assets, WebP, Signed URL"]
        LB["API Gateway / Load Balancer<br/>TLS, Rate Limit, AuthN"]
    end

    subgraph App["Application Layer"]
        WEB["Web App<br/>Next.js SSR/ISR"]
        API["Core API<br/>Modular Monolith REST"]
        AUTH["Modul Auth & Tenant<br/>JWT, PIN, RBAC"]
        GAL["Modul Gallery & Selection"]
        MEDIA["Media Worker<br/>Drive Fetch + WebP Transcode"]
        NOTIF["Notification Worker"]
    end

    subgraph Data["Data & Messaging Layer"]
        PG[("PostgreSQL<br/>Multi-tenant + RLS<br/>Read Replica")]
        REDIS[("Redis<br/>Cache, Session,<br/>Rate Limit, Lock")]
        OBJ[("Object Storage<br/>WebP Derivatives<br/>+ LQIP")]
        Q[["Message Queue<br/>Transcode / Notify / Purge"]]
    end

    subgraph Ext["Layanan Eksternal"]
        GD["Google Drive API v3<br/>Service Account"]
        MSG["Email / WhatsApp Gateway"]
        OBS["Observability<br/>Logs, Metrics, Traces"]
    end

    C1 --> CDN
    C2 --> CDN
    C3 --> CDN
    CDN --> LB
    LB --> WEB
    LB --> API
    WEB --> API
    API --> AUTH
    API --> GAL
    AUTH --> PG
    AUTH --> REDIS
    GAL --> PG
    GAL --> REDIS
    GAL --> OBJ
    GAL --> Q
    Q --> MEDIA
    Q --> NOTIF
    MEDIA --> GD
    MEDIA --> OBJ
    MEDIA --> PG
    NOTIF --> MSG
    CDN --> OBJ
    API --> OBS
    MEDIA --> OBS
    NOTIF --> OBS
```

### 8.1 Penjelasan Lapisan

- **Edge Layer** — CDN menangani aset statis dan **seluruh trafik gambar WebP** (hit ratio target > 95%). WAF memfilter bot/scraper; API Gateway menegakkan rate limit per IP, per token galeri, dan per tenant.
- **Application Layer** — Web App (SSR) menyajikan halaman galeri dengan metadata awal agar *first paint* cepat; Core API menangani seluruh logika bisnis; Worker terpisah untuk pekerjaan berat (Drive fetch, transcode, notifikasi).
- **Data Layer** — PostgreSQL sebagai sumber kebenaran; Redis untuk cache & counter; Object Storage untuk derivatif WebP dengan prefix per tenant; Queue untuk job asinkron.
- **External Layer** — Google Drive diakses **hanya oleh Media Worker**, tidak pernah langsung dari browser client (kredensial tidak pernah terekspos).

---

## 9. Komponen Utama

| Komponen | Tanggung Jawab | Teknologi Rekomendasi | Skala |
|---|---|---|---|
| **Web App** | Render halaman galeri (SSR), dashboard, lightbox, state seleksi | Next.js (React), TanStack Query | Stateless, HPA |
| **Core API** | Validasi, otorisasi, orkestrasi domain | Node.js (NestJS/Fastify) atau Go | Stateless, HPA |
| **Auth & Tenant Module** | Login photographer, JWT, RBAC, verifikasi PIN, session client | Argon2id, JOSE | In-process |
| **Gallery & Selection Module** | CRUD galeri, manifest foto, aturan kuota, komentar, audit | Prisma/TypeORM | In-process |
| **Media Worker** | List folder Drive, unduh, transcode WebP multi-ukuran, upload ke storage, tulis metadata | Sharp/libvips, googleapis | Queue-driven, 2–10 replika |
| **Notification Worker** | Email/WA saat galeri siap, reminder, ekspor | Nodemailer, WA Business API | Queue-driven |
| **Purge/Retention Worker** | Hapus derivatif & data kedaluwarsa | Cron + queue | Scheduled |
| **Object Storage** | Menyimpan derivatif WebP + placeholder LQIP | S3-compatible / Cloudflare R2 | Terkelola |
| **PostgreSQL** | Data transaksional, RLS, audit | PostgreSQL 16 + PgBouncer | Primary + 1 replica |
| **Redis** | Cache manifest, session client, counter PIN, distributed lock | Redis 7 (cluster mode) | Terkelola |

### 9.1 Detail Media Worker (Komponen Paling Kritis)

1. **Resolusi link** — ekstraksi `folderId` dari berbagai format URL Drive (`/folders/{id}`, `?id={id}`, `open?id={id}`).
2. **Enumerasi** — `files.list` dengan `q="'{folderId}' in parents and mimeType contains 'image/'"`, paginasi 100 item, `fields` dibatasi agar respons ringan.
3. **Idempotensi** — kunci unik `(gallery_id, drive_file_id)`; jika `drive_modified_time` tidak berubah, derivatif tidak dibuat ulang.
4. **Transcode** — 3 varian: `thumb` (320w), `grid` (768w), `lightbox` (1600w), WebP kualitas 72–80, `effort=4`, strip EXIF.
5. **Placeholder** — LQIP base64 (± 300 byte) atau `blurhash` untuk mencegah layout shift.
6. **Publikasi** — galeri berstatus `READY` hanya setelah **≥ 95%** foto berhasil diproses; sisanya direkonsiliasi oleh job retry.

---

## 10. Aliran Data

### 10.1 Alur Publikasi Galeri (Photographer → Drive → Cache)

1. Photographer membuat galeri, menempelkan URL folder Drive, mengatur `max_select`, PIN, dan masa berlaku.
2. API memvalidasi format URL, mengecek apakah folder dapat diakses Service Account (`files.get` pada folder).
3. API menyimpan galeri berstatus `PROCESSING` dan mem-publish event ke **outbox** → queue.
4. Media Worker meng-enumerasi file, membuat derivatif WebP, mengunggah ke object storage dengan key `tenant/{tenantId}/gallery/{galleryId}/{photoId}/{variant}.webp`.
5. Worker menulis metadata foto (dimensi, ukuran, hash, urutan) ke PostgreSQL.
6. Status galeri menjadi `READY`; Notification Worker mengirim tautan + PIN ke client.
7. Cache manifest di Redis di-*invalidate* dan di-*warm* ulang.

### 10.2 Alur Akses Client (Tautan + PIN)

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (Browser)
    participant W as Web App (SSR)
    participant A as Core API
    participant R as Redis
    participant D as PostgreSQL
    participant CDN as CDN / Object Storage

    C->>W: GET /g/{token}
    W->>A: GET /api/v1/public/galleries/{token}
    A->>D: Lookup gallery by token_hash
    D-->>A: Metadata (status, pin_required, max_select, expires_at)
    A-->>W: Metadata minimal (tanpa daftar foto)
    W-->>C: Halaman input PIN
    C->>W: POST PIN
    W->>A: POST /galleries/{token}/verify-pin
    A->>R: INCR pin_attempts:{token}:{ip}
    R-->>A: Counter
    A->>D: Verifikasi argon2id(pin, pin_hash)
    alt PIN valid
        A->>R: SET client_session (TTL 2 jam)
        A->>D: INSERT access_session (audit)
        A-->>W: Session token + manifest foto (WebP URL + signed)
        W-->>C: Galeri tampil, lazy load via CDN
        C->>CDN: GET {variant}.webp?signature=...
    else PIN salah / terkunci
        A-->>W: 401 / 429 dengan retry-after
    end
```

**Prinsip penting:**

- **Manifest foto tidak dikirim sebelum PIN terverifikasi** — mencegah enumerasi foto hanya dari tautan.
- URL gambar menggunakan **signed URL berumur pendek** (15 menit) yang terikat pada `client_session`, sehingga tautan gambar tidak dapat disebar ulang secara bebas.
- Session client disimpan di Redis dengan TTL dan diperpanjang *sliding* selama aktif.

### 10.3 Alur Seleksi dan Komentar

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as Core API
    participant D as PostgreSQL
    participant Q as Queue

    C->>A: PATCH /galleries/{token}/selections (batch)
    A->>A: Validasi session + tenant + kuota
    A->>D: BEGIN
    A->>D: SELECT count(*) FROM selections WHERE gallery_id=$1 AND state='SELECTED' FOR UPDATE
    alt count + delta > max_select
        A-->>C: 409 CONFLICT (quota_exceeded)
    else dalam kuota
        A->>D: UPSERT selections (gallery_id, photo_id)
        A->>D: INSERT selection_events (append-only)
        A->>D: INSERT outbox (SelectionChanged)
        A->>D: COMMIT
        A-->>C: 200 OK + sisa kuota
        Q->>Q: Proses event (notifikasi digest, cache invalidate)
    end
```

### 10.4 Alur Review Photographer

1. Photographer membuka dashboard → daftar galeri dengan indikator progres (`dipilih / max_select`).
2. Sistem menyajikan rekap: foto terpilih (thumbnail WebP), komentar, timestamp, dan **riwayat perubahan** (termasuk pembatalan pilihan).
3. Photographer dapat mengekspor rekap (CSV/PDF) dan menandai galeri sebagai `LOCKED` agar client tidak dapat mengubah pilihan.

---

## 11. Model Data

```mermaid
erDiagram
    TENANT ||--o{ USER : "memiliki"
    TENANT ||--o{ GALLERY : "memiliki"
    GALLERY ||--o{ GALLERY_PHOTO : "berisi"
    GALLERY ||--o{ SELECTION : "menerima"
    GALLERY_PHOTO ||--o{ SELECTION : "dirujuk"
    GALLERY ||--o{ ACCESS_SESSION : "dicatat"
    GALLERY ||--o{ AUDIT_EVENT : "mencatat"
    TENANT ||--o{ SUBSCRIPTION : "berlangganan"
```

| Tabel | Kolom Kunci | Catatan |
|---|---|---|
| **tenants** | `id`, `name`, `slug`, `status`, `plan` | Satu baris = satu studio photographer |
| **users** | `id`, `tenant_id`, `email`, `role`, `password_hash`, `mfa_enabled` | `platform_admin` memiliki `tenant_id = NULL` |
| **galleries** | `id`, `tenant_id`, `title`, `drive_folder_id`, `token_hash`, `pin_hash`, `max_select`, `status`, `expires_at` | `token_hash` = SHA-256, token asli hanya ditampilkan sekali |
| **gallery_photos** | `id`, `gallery_id`, `drive_file_id`, `name`, `width`, `height`, `lqip`, `status`, `sort_order` | Unik pada `(gallery_id, drive_file_id)` |
| **photo_derivatives** | `id`, `photo_id`, `variant`, `storage_key`, `bytes`, `checksum` | `variant` ∈ {`thumb`,`grid`,`lightbox`} |
| **selections** | `id`, `gallery_id`, `photo_id`, `state`, `comment`, `updated_by`, `updated_at` | Unik pada `(gallery_id, photo_id)` |
| **selection_events** | `id`, `gallery_id`, `photo_id`, `action`, `actor`, `payload`, `created_at` | **Append-only**, sumber riwayat |
| **access_sessions** | `id`, `gallery_id`, `ip_hash`, `user_agent_hash`, `created_at`, `expires_at` | Tanpa PII mentah |
| **audit_events** | `id`, `tenant_id`, `actor_type`, `actor_id`, `action`, `resource`, `metadata` | Retensi 12 bulan |
| **outbox** | `id`, `aggregate_type`, `aggregate_id`, `event_type`, `payload`, `published_at` | Untuk event domain andal |

**Kebijakan RLS (contoh):**

```sql
ALTER TABLE galleries ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON galleries
  USING (tenant_id = current_setting('app.tenant_id')::uuid);
```

Setiap koneksi aplikasi menetapkan `app.tenant_id` dari klaim JWT sebelum query dijalankan, sehingga **kebocoran lintas tenant tertahan di level database**, bukan hanya di kode aplikasi.

---

## 12. Desain API (Ringkas)

| Method | Endpoint | Akses | Deskripsi |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Publik | Login photographer/admin |
| `POST` | `/api/v1/galleries` | Photographer | Buat galeri + tempel link Drive |
| `POST` | `/api/v1/galleries/{id}/publish` | Photographer | Trigger pipeline media |
| `GET` | `/api/v1/galleries` | Photographer | Daftar galeri + progres seleksi |
| `GET` | `/api/v1/galleries/{id}/report` | Photographer | Rekap pilihan + komentar |
| `POST` | `/api/v1/galleries/{id}/lock` | Photographer | Kunci pilihan client |
| `GET` | `/api/v1/public/galleries/{token}` | Client (pra-PIN) | Metadata minimal galeri |
| `POST` | `/api/v1/public/galleries/{token}/verify-pin` | Client | Verifikasi PIN → session |
| `GET` | `/api/v1/public/galleries/{token}/photos` | Client (pasca-PIN) | Manifest foto + signed URL |
| `PATCH` | `/api/v1/public/galleries/{token}/selections` | Client (pasca-PIN) | Batch pilih/batal + komentar |
| `GET` | `/api/v1/admin/tenants` | Admin | Manajemen tenant |

**Konvensi:** versioning via path (`/v1`), error format konsisten (`code`, `message`, `details`), idempotency key pada operasi seleksi batch, dan pagination berbasis cursor untuk manifest.

---

## 13. Strategi Multi-Tenancy

| Aspek | Pendekatan |
|---|---|
| **Isolasi Data** | Shared schema + `tenant_id` + PostgreSQL RLS |
| **Isolasi Storage** | Prefix key `tenant/{tenantId}/...`; bucket policy per prefix |
| **Isolasi Cache** | Redis key namespace `t:{tenantId}:...` |
| **Isolasi Rate Limit** | Kuota per tenant (mis. 60 req/menit untuk API, 500 req/menit untuk media) |
| **Isolasi Kredensial** | Satu Service Account Google dengan akses per folder; kredensial tidak pernah keluar dari backend |
| **Noisy Neighbor** | Queue per prioritas tenant; worker pool terpisah untuk tenant `enterprise` (opsional) |
| **Penagihan** | Tabel `subscriptions` + metrik `galleries_count`, `photos_processed`, `storage_bytes` |

> **Rencana evolusi:** jika muncul kebutuhan *data residency* atau tenant enterprise dengan volume ekstrem, arsitektur siap bergeser ke **schema-per-tenant** tanpa mengubah kontrak API.

---

## 14. Pipeline Media dan Optimasi WebP

### 14.1 Varian Derivatif

| Varian | Lebar Maks | Pemakaian | Target Ukuran |
|---|---|---|---|
| `lqip` | 24 px | Placeholder blur | **< 400 byte** (base64) |
| `thumb` | 320 px | Grid mobile | **± 20–35 KB** |
| `grid` | 768 px | Grid desktop | **± 60–90 KB** |
| `lightbox` | 1600 px | Tampilan penuh | **± 180–280 KB** |

### 14.2 Strategi Cache

- **Cache key:** `{galleryId}/{photoId}/{variant}.webp` dengan `Cache-Control: public, max-age=31536000, immutable`.
- **Invalidasi:** hanya terjadi bila `drive_modified_time` berubah (jarang) — karena itu `immutable` aman.
- **Pre-warm:** saat galeri `READY`, worker mengirim `HEAD`/warm request ke CDN untuk 30 foto pertama (di atas lipatan).
- **Hit ratio target:** **> 95%**; miss hanya pada kunjungan pertama pasca-publikasi.

### 14.3 Anggaran Performa Halaman Galeri (300 foto)

| Metrik | Target | Cara |
|---|---|---|
| Foto dimuat saat *first paint* | **≤ 24** (viewport + buffer) | Virtualized grid + IntersectionObserver |
| Payload awal (HTML+CSS+JS+24 thumb) | **≤ 1,8 MB** | Code splitting, WebP thumb, HTTP/2-3 |
| LCP | **< 2,5 s** | SSR shell + LQIP + preconnect ke CDN |
| CLS | **< 0,05** | Rasio aspek diketahui dari metadata |
| Memori DOM | **< 150 MB** | Virtualisasi, recycle node |

---

## 15. Keamanan dan Privasi

| Kontrol | Implementasi |
|---|---|
| **Token Galeri** | 128-bit CSPRNG, disimpan sebagai `SHA-256`; tidak dapat ditebak/di-enumerasi |
| **PIN** | 6 digit, hash **Argon2id**, tidak pernah dikirim balik ke client |
| **Brute Force** | Maks **5 percobaan / 15 menit** per `(token, IP)`; lockout progresif + CAPTCHA setelah 3 gagal |
| **Session Client** | Cookie `HttpOnly`, `Secure`, `SameSite=Lax`, TTL 2 jam, terikat pada `token_hash` |
| **Signed URL Gambar** | HMAC berumur **15 menit**, terikat session; mencegah hotlinking |
| **Anti-Scraping** | Rate limit per session, `robots: noindex`, deteksi pola akses berurutan, watermark opsional |
| **Pencegahan Kebocoran Tenant** | RLS + validasi `tenant_id` di setiap layer + test otomatis lintas tenant |
| **Manajemen Rahasia** | Secret manager (Vault/Secrets Manager), rotasi 90 hari, tanpa secret di repo |
| **Data PII** | Hanya nama client + kontak; IP disimpan sebagai hash; retensi dapat dikonfigurasi |
| **Hak Penghapusan** | Soft delete → purge job menghapus derivatif di object storage dalam **≤ 30 hari** |
| **Audit** | Semua aksi photographer/admin tercatat immutable |

---

## 16. Skalabilitas dan Performa

| Lapisan | Strategi |
|---|---|
| **Web/API** | Stateless, horizontal autoscaling (CPU 65% / RPS), connection pooling via PgBouncer |
| **Database** | Primary untuk write, **read replica** untuk manifest & laporan; indeks komposit `(gallery_id, state)` pada `selections` |
| **Redis** | Cluster mode, eviction `allkeys-lru`, TTL manifest 10 menit |
| **Media Worker** | Autoscale berdasarkan **kedalaman queue**; konkurensi dibatasi per tenant untuk keadilan |
| **Object Storage + CDN** | Skala tidak terbatas; biaya linear terhadap volume |
| **Musim Wisuda** | *Pre-scaling* terjadwal (H-7), *load test* 3× puncak historis, *warm pool* worker |
| **Bottleneck Watch** | Google Drive API quota adalah batas nyata → mitigasi: batching, caching, backoff, dan antrean per tenant |

---

## 17. Resiliensi dan Disaster Recovery

| Skenario | Dampak | Mitigasi |
|---|---|---|
| **Google Drive API down / quota habis** | Pipeline berhenti | Retry eksponensial + circuit breaker; galeri tetap tampil dari cache yang ada |
| **Folder Drive di-unshare** | Foto gagal dimuat | Validasi berkala (health check per galeri), notifikasi ke photographer |
| **DB primary gagal** | Write terhenti | Failover otomatis (< 60 s), read tetap jalan via replica |
| **Object storage regional outage** | Gambar tidak tersedia | Replikasi lintas region (opsional untuk tenant premium) |
| **Queue backlog** | Publikasi tertunda | Autoscale worker, prioritas FIFO + SLA alert |
| **Kesalahan deploy** | Galeri tidak dapat diakses | Canary release 10% → 100%, rollback < 5 menit |

- **Backup:** PostgreSQL PITR (WAL) + snapshot harian, retensi 30 hari; uji restore **bulanan**.
- **RPO/RTO:** **RPO ≤ 5 menit**, **RTO ≤ 1 jam** untuk layanan inti.

---

## 18. Observability dan SLO

| Kategori | Implementasi |
|---|---|
| **Metrics** | RED (Rate, Error, Duration) per endpoint; USE untuk infra; metrik bisnis (`galleries_published`, `selections_created`) |
| **Logs** | JSON terstruktur, `trace_id`, `tenant_id`, `gallery_id`; PII di-redact |
| **Traces** | OpenTelemetry end-to-end (browser → API → worker → Drive) |
| **Alerting** | Error rate > 1% (5 menit), p95 API > 500 ms, queue depth > 500, PIN failure spike |
| **SLO** | Availability 99,9%; sukses publikasi galeri 99% dalam < 10 menit untuk 300 foto |
| **Error Budget** | 43 menit/bulan; pelanggaran memicu *freeze* fitur baru |

---

## 19. Deployment dan Environment

| Environment | Tujuan | Data |
|---|---|---|
| **dev** | Pengembangan lokal (Docker Compose) | Dummy + folder Drive uji |
| **staging** | UAT, load test, rehearsal migrasi | Anonimisasi |
| **production** | Live | Multi-AZ, backup aktif |

- **CI/CD:** pipeline `lint → test → build image → scan (SAST/DAST) → migrate → canary deploy → smoke test`.
- **Migrasi DB:** *expand-contract*, backward compatible, tidak ada `DROP` pada deploy yang sama.
- **IaC:** Terraform untuk seluruh resource; tidak ada perubahan manual di production.
- **Feature Flag:** untuk rollout bertahap (mis. varian AVIF, watermark).

---

## 20. Keputusan Arsitektur (ADR Ringkas)

| ID | Keputusan | Alternatif Ditolak | Alasan |
|---|---|---|---|
| **ADR-01** | Modular monolith | Microservices | Tim kecil, domain belum stabil, biaya operasional lebih rendah |
| **ADR-02** | Drive sebagai read-only + cache derivatif | Proxy gambar real-time | Menghindari rate limit & latensi tinggi; UX jauh lebih baik |
| **ADR-03** | Shared schema + RLS | DB per tenant | Biaya & kompleksitas migrasi jauh lebih tinggi |
| **ADR-04** | Tautan + PIN tanpa akun | Login client | Mengurangi friksi; client wisuda cenderung one-shot |
| **ADR-05** | WebP multi-varian | Original JPEG langsung | Bandwidth turun ± 60–70%, LCP lebih cepat |
| **ADR-06** | Transcode asinkron via queue | Sinkron saat upload | Mencegah timeout & memungkinkan retry |
| **ADR-07** | Append-only `selection_events` | Hanya state akhir | Kebutuhan riwayat eksplisit dari photographer |

---

## 21. Risiko dan Mitigasi

| Risiko | Probabilitas | Dampak | Mitigasi |
|---|---|---|---|
| Kuota Google Drive API terlampaui saat musim wisuda | Tinggi | Tinggi | Caching agresif, batching, backoff, kuota per tenant, monitoring kuota |
| Tautan galeri tersebar ke pihak tak berwenang | Sedang | Sedang | PIN, masa berlaku, signed URL, watermark, audit akses |
| PIN ditebak (6 digit) | Sedang | Tinggi | Rate limit ketat, lockout, notifikasi anomali |
| Perubahan kebijakan Google Drive API | Rendah | Tinggi | Abstraksi `StorageProvider` agar dapat beralih ke S3/Dropbox |
| Biaya storage membengkak | Sedang | Sedang | Retensi derivatif berbasis paket, purge otomatis, kompresi optimal |
| Data lintas tenant bocor | Rendah | Kritis | RLS, test isolasi otomatis, code review wajib |

---

## 22. Rencana Implementasi

| Fase | Durasi | Deliverable |
|---|---|---|
| **Fase 0 — Fondasi** | 2 minggu | Infra, CI/CD, skema DB, auth photographer, RLS |
| **Fase 1 — Core Gallery** | 4 minggu | Input link Drive, pipeline WebP, halaman galeri + PIN |
| **Fase 2 — Selection** | 3 minggu | Pilih/komentar, kuota, riwayat, dashboard review |
| **Fase 3 — Hardening** | 2 minggu | Rate limit, observability, load test, DR drill |
| **Fase 4 — Enhancement** | 3 minggu | Notifikasi WA, ekspor PDF, panel admin platform, billing |

---

## 23. Lampiran: Glosarium

| Istilah | Definisi |
|---|---|
| **Tenant** | Satu studio/photographer yang berlangganan; batas isolasi data |
| **Galeri** | Kumpulan foto untuk satu client, terhubung ke satu folder Drive |
| **Derivatif** | Versi turunan foto (WebP) yang disajikan ke browser |
| **LQIP** | *Low-Quality Image Placeholder* untuk mencegah layout shift |
| **RLS** | *Row-Level Security* PostgreSQL |
| **Signed URL** | URL gambar dengan tanda tangan HMAC dan masa berlaku |
| **Outbox Pattern** | Penulisan event ke tabel yang sama dengan transaksi bisnis untuk konsistensi |

---

**Kesimpulan:** Arsitektur Frameselect dirancang untuk **kesederhanaan operasional** tanpa mengorbankan keamanan dan performa. Kombinasi **modular monolith + PostgreSQL RLS + cache derivatif WebP di object storage + queue-based media pipeline** menghasilkan sistem yang mampu melayani 100–300 foto per galeri dengan waktu muat di bawah 2,5 detik, tetap aman untuk akses client tanpa akun, dan siap diskalakan pada lonjakan musim wisuda.
