# API v1

Base path: `/api/v1`. Semua error memakai `{ error: { code, message, details, request_id } }` dan response menyertakan `X-Request-ID`.

## Photographer

| Method | Path | Fungsi |
|---|---|---|
| GET/POST | `/galleries` | daftar / buat galeri |
| GET/PATCH/DELETE | `/galleries/:id` | detail / edit / soft delete |
| POST | `/galleries/:id/import` | import atau resync manual |
| POST | `/galleries/:id/publish` | membuka galeri READY |
| POST | `/galleries/:id/unlock` | membuka kembali hasil final |
| GET | `/galleries/:id/results` | pilihan dan komentar |
| GET | `/galleries/:id/events` | audit timeline |

Tenant selalu diambil dari database session + membership.

Import manual hanya menerima `DRAFT`, `READY`, `FAILED`, dan `OPEN` yang belum kedaluwarsa, dihapus, dikunci, atau dikirim final (`locked_at`/`submitted_at`; bukan status enum). `PROCESSING` tetap menghasilkan `IMPORT_IN_PROGRESS`. Resync `OPEN` diperbolehkan agar studio dapat memperbarui folder sebelum final: galeri menjadi `PROCESSING`, lalu `READY` dan perlu dipublish lagi. ID foto dan feedback lama dipertahankan, termasuk feedback foto yang hilang dari Drive. Session klien yang sudah ada tetap dapat menyimpan feedback dengan aturan revision/kuota yang sama; resync tidak mereset atau menulis feedback. Pengecekan import memakai row lock yang sama dengan feedback/submit: final yang sudah tersimpan sebelum import ditolak; submit setelah permintaan resync tetap mengikuti alur final yang ada.

## Public gallery

| Method | Path | Fungsi |
|---|---|---|
| GET | `/public/galleries/:token` | metadata aman sebelum PIN |
| POST | `/public/galleries/:token/verify-pin` | verifikasi dan set cookie 12 jam |
| GET | `/public/galleries/:token/photos` | manifest cursor-based setelah PIN |
| POST | `/public/galleries/:token/feedback` | batch autosave |
| POST | `/public/galleries/:token/submit` | final lock |

Feedback wajib membawa `Idempotency-Key` dan `If-Match: <revision>`. Session klien hanya melalui cookie `Secure`, `HttpOnly`, `SameSite=Lax`; header session custom tidak didukung.

## Platform admin

| Method | Path | Fungsi |
|---|---|---|
| GET/POST | `/admin/tenants` | daftar / buat tenant + owner invite |
| PATCH | `/admin/tenants/:id/status` | suspend/activate |
| POST | `/admin/tenants/:id/invitations` | undang anggota |
| GET | `/invitations/:token` | metadata undangan |
| POST | `/invitations/:token/accept` | terima undangan |

## Kode konflik penting

- `409 STALE_REVISION`: data berubah di tab lain.
- `409 SELECTION_LIMIT_EXCEEDED`: pilihan melampaui kuota.
- `409 IMPORT_IN_PROGRESS`: impor galeri masih diproses.
- `409 GALLERY_NOT_IMPORTABLE`: status atau kondisi galeri tidak mengizinkan import/resync.
- `409 GALLERY_LOCKED`: hasil sudah dikirim final.
- `429 PIN_RATE_LIMITED`: lima percobaan per 15 menit terlampaui.
