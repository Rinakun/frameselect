# Arsitektur MVP Frameselect

Dokumen ini adalah sumber kebenaran arsitektur closed beta.

## Topologi

```text
Browser ─ Cloudflare DNS/WAF/Tunnel ─ Next.js web/API
                                      ├─ PostgreSQL 18 + RLS
                                      └─ Redis 8.2 / BullMQ
                                             │
Media worker ─ Google Drive API ─ Sharp ─ private Cloudflare R2

Browser galeri ─ signed HttpOnly cookie ─ Cloudflare Worker ─ R2
```

Web/API adalah modular monolith. Hanya pipeline media dipisahkan menjadi worker karena kebutuhan CPU/RAM dan skalabilitasnya berbeda.

## Batas kepercayaan

- Tenant berasal dari Better Auth session dan membership database, tidak pernah dari `X-Tenant-ID`.
- Tabel bisnis memiliki `tenant_id` dan `ENABLE ROW LEVEL SECURITY`, serta dimiliki role migrasi terpisah. Role runtime `frameselect_app` bukan pemilik tabel dan memakai `NOBYPASSRLS`, sehingga policy RLS berlaku untuk query aplikasi. Role owner `frameselect_owner` melewati RLS sebagai pemilik tabel dan hanya dipakai migrasi; kredensialnya tidak boleh mencapai aplikasi. `FORCE ROW LEVEL SECURITY` sebagai defense-in-depth masih menjadi hardening terbuka.
- Lookup token publik hanya mengembalikan `gallery_id` dan `tenant_id`; query berikutnya selalu memakai konteks tenant dan gallery.
- Worker menerima tenant dari outbox database dan menjalankan setiap job dalam transaction context tenant.
- Platform admin melewati jalur terpisah dan tindakan operasional penting menghasilkan event.

## Model media

Google Drive hanya sumber ingest. Worker membaca file level teratas melalui Drive API, memvalidasi metadata dan magic bytes, menerapkan orientasi, membuang EXIF, lalu membuat:

| Variant | Lebar | WebP quality |
|---|---:|---:|
| thumb | 480 px | 70 |
| grid | 960 px | 76 |
| preview | 1600 px | 80 |

Object key bersifat immutable: `tenant/{tenantId}/gallery/{galleryId}/{photoId}/{checksum}/{variant}.webp`. R2 private; edge worker memeriksa cookie HMAC, gallery ID pada key, origin, dan expiry sebelum membuka object. Cache hanya diperiksa setelah otorisasi berhasil.

### Akses Google Drive

- **Service account (utama).** Worker dan web (validasi folder saat galeri dibuat) mengautentikasi sebagai service account Google: JWT RS256 ditandatangani sendiri dengan `node:crypto` (scope `drive.readonly`) ditukar di `https://oauth2.googleapis.com/token`. Access token di-cache sampai ±1 menit sebelum kedaluwarsa dan diperbarui sekali bila Drive membalas `401`. Kredensial dibaca dari `GOOGLE_SERVICE_ACCOUNT_KEY_B64` (production) atau `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` (lokal). Kode bersama ada di `@frameselect/core/google-drive`.
- Studio membagikan folder ke email service account sebagai **Viewer**; folder tidak perlu publik. Halaman buat galeri menampilkan email tersebut (dibaca server-side; key tidak pernah dikirim ke browser). Folder di shared drive didukung (`supportsAllDrives`).
- **API key (fallback dev).** Bila service account tidak dikonfigurasi, `GOOGLE_DRIVE_API_KEY` dipakai dan folder harus “Anyone with the link”. Header `X-Goog-Drive-Resource-Keys` tetap dikirim di kedua mode.
- Sebelum listing, worker membaca metadata folder: folder yang tidak dibagikan ke service account menghasilkan `404 notFound` (listing sendiri akan mengembalikan daftar kosong).

### Throttling dan circuit breaker

| Respons Drive | Klasifikasi | Perilaku |
|---|---|---|
| `429`, `403` dengan `rateLimitExceeded` / `userRateLimitExceeded` / `downloadQuotaExceeded`, halaman HTML “automated queries” / “unusual traffic” | throttled | backoff eksponensial + jitter (4 s, 8 s; ≥ `Retry-After`), maks 3 percobaan per request |
| `404 notFound`, `403 insufficientFilePermissions` | not shared | impor berhenti, `last_import_error`: folder harus dibagikan ke `<email service account>` sebagai Viewer |
| `401` | auth | token diperbarui sekali, lalu gagal sebagai error autentikasi |
| 5xx / jaringan / Sharp / R2 | transient | retry 3× dengan backoff pendek (0,5 s, 1 s) |
| 4xx lain (mis. `cannotDownloadFile`), file >25 MB / >60 MP | permanen | foto `failed`, tidak di-retry |

Circuit breaker berlaku per job impor: setelah 6 respons throttled **berturut-turut** (lintas foto) atau `Retry-After` > 60 s, worker berhenti memanggil Drive. Foto yang sudah `ready` tetap tersimpan, foto yang sedang diproses kembali `pending`, galeri menjadi `FAILED` dengan `last_import_error` berbahasa Indonesia, event `IMPORT_THROTTLED` dicatat, dan impor ulang otomatis dijadwalkan lewat `outbox_events.available_at` (15, 30, lalu 60 menit; maksimal 3 kali, setelah itu studio menyinkronkan ulang manual). Job otomatis dilewati bila galeri sudah tidak `FAILED` (mis. studio sudah resync). Resync idempotent: foto dengan checksum sama dan status `ready` tidak diunduh ulang. Jeda antar unduhan diatur `DRIVE_DOWNLOAD_PACE_MS` (default 200 ms).

## Konsistensi pilihan

Autosave mengirim batch dengan `Idempotency-Key` dan `If-Match`. Database mengunci row galeri (`FOR UPDATE`), membandingkan revision, meng-upsert feedback, menghitung pilihan dalam transaction, lalu menaikkan revision. Kelebihan kuota dan konflik lintas tab menghasilkan `409` tanpa partial commit.

## Outbox dan recovery

Permintaan import/purge ditulis ke `outbox_events` dalam transaction yang sama dengan perubahan galeri. Dispatcher worker memasukkan event ke BullMQ dengan job ID sama dengan outbox ID. Redis bukan sumber kebenaran; event yang belum `published_at` akan dicoba lagi.

## Scale-up

1. Single VPS selama CPU <70%, RAM <75%, p95 API <500 ms, dan job tertua <15 menit.
2. Pindahkan media worker ke VPS kedua terlebih dahulu.
3. Upgrade ke 4 vCPU/16 GB atau database managed dengan PITR jika web/database menjadi bottleneck.
4. Tambah replica web stateless menggunakan PostgreSQL/Redis bersama.
5. Pertimbangkan Kubernetes hanya saat ada minimal tiga node dan kebutuhan autoscaling/rolling deployment nyata.
