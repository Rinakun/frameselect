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
- Tabel bisnis memiliki `tenant_id`, RLS aktif, dimiliki role migrasi terpisah, dan role runtime memakai `NOBYPASSRLS`. Role runtime tidak pernah menjadi pemilik tabel.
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
