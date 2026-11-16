# API v1

Base path: `/api/v1`. Semua error memakai `{ error: { code, message, details, request_id } }` dan response menyertakan `X-Request-ID`.

## Photographer

| Method | Path | Fungsi |
|---|---|---|
| POST | `/galleries` | buat galeri |
| PATCH/DELETE | `/galleries/:id` | edit / soft delete |
| POST | `/galleries/:id/import` | import atau resync manual |
| POST | `/galleries/:id/publish` | membuka galeri READY |
| POST | `/galleries/:id/unlock` | membuka kembali hasil final |
| POST | `/galleries/:id/media-session` | set cookie media `fs_media_auth` 1 jam untuk pratinjau halaman hasil studio |

Tenant selalu diambil dari database session + membership.

Galeri aktif dihitung dari status `DRAFT`, `PROCESSING`, `READY`, `OPEN`, atau `FAILED` dengan `deleted_at IS NULL`. Penanda final maupun `expires_at` yang sudah lewat belum membebaskan slot sampai status menjadi `EXPIRED`/`DELETED` atau galeri dihapus. Batas saat membuat galeri, angka dashboard, dan daftar tenant admin memakai definisi yang sama; batas default adalah 10. Batas tercapai menghasilkan `409 ACTIVE_GALLERY_LIMIT`.

Daftar/detail galeri, hasil pilihan, timeline, metadata sebelum PIN, dan daftar tenant dibaca langsung oleh halaman server. Enam GET API yang sebelumnya mencerminkan pembacaan tersebut telah dihapus; metode tulis dan GET manifest foto tetap tersedia.

`POST /galleries` memverifikasi folder Drive sebelum menyimpan galeri (security review H4): (1) bila galeri non-deleted milik studio **lain** sudah memakai `drive_folder_id` yang sama, request ditolak `409 DRIVE_FOLDER_CLAIMED` tanpa menyebut studio mana dan baris `DRIVE_FOLDER_CLAIM_CONFLICT` dicatat di `platform_audit_events` (studio yang sama boleh memakai ulang foldernya); (2) folder harus dapat dibaca service account; (3) folder itu sendiri atau folder induk langsungnya harus berisi file non-trash bernama `frameselect-<kode studio>` (tidak peka huruf besar/kecil, ekstensi diabaikan, Google Doc juga berlaku). Tanpa file itu responsnya `422 DRIVE_FOLDER_NOT_VERIFIED` dengan pesan yang menyebut nama file persisnya dan `details.markerName`. Worker memeriksa aturan yang sama sebelum listing/unduhan setiap import dan resync; folder yang tidak terverifikasi membuat galeri `FAILED` dengan panduan yang sama di `lastImportError`. Tidak ada endpoint yang mengubah `drive_folder_id` setelah galeri dibuat. Hanya development tanpa kredensial Drive sama sekali yang melewati pemeriksaan folder; production tidak pernah.

`PATCH /galleries/:id` hanya mengubah field yang dikirim: `clientEmail` tidak disentuh jika tidak ada di body, dan `clientEmail: ""` menghapusnya. `expiresAt` dibatasi maksimal 90 hari dari sekarang, sama seperti saat membuat galeri (`422 EXPIRY_TOO_LONG`). Galeri `DELETED`/`EXPIRED` (atau yang punya `deleted_at`) tidak dapat diubah (`409 GALLERY_NOT_EDITABLE`).

Publish memakai row lock dan menerima `READY` atau publish ulang `OPEN` yang belum dikunci/dikirim final, dihapus, atau kedaluwarsa (termasuk `expires_at` yang sudah lewat). Status selain `READY`/`OPEN` menghasilkan `409 GALLERY_NOT_READY`; kondisi dihapus/kedaluwarsa/final menghasilkan `409 GALLERY_NOT_EDITABLE`. Unlock memakai row lock yang sama dan hanya menerima galeri dengan `locked_at` atau `submitted_at`, belum dihapus, dan belum kedaluwarsa (termasuk final yang dikirim saat resync, meskipun impor masih berjalan atau gagal); kondisi lain menghasilkan `409 GALLERY_NOT_EDITABLE`. Unlock menghapus kedua penanda final dan menaikkan revision sekali.

`POST /galleries/:id/media-session` dipanggil halaman hasil studio sebelum menampilkan gambar: domain media privat hanya melayani request dengan cookie `fs_media_auth` milik galeri itu. Cookie berlaku 1 jam, ditandatangani dengan signer yang sama dengan cookie klien, dan hanya diberikan untuk galeri milik tenant session yang belum dihapus.

Import manual hanya menerima `DRAFT`, `READY`, `FAILED`, dan `OPEN` yang belum kedaluwarsa, dihapus, dikunci, atau dikirim final (`locked_at`/`submitted_at`; bukan status enum). `PROCESSING` tetap menghasilkan `IMPORT_IN_PROGRESS`. Resync `OPEN` diperbolehkan agar studio dapat memperbarui folder sebelum final: galeri menjadi `PROCESSING`, lalu `READY` dan perlu dipublish lagi. ID foto dan feedback lama dipertahankan, termasuk feedback foto yang hilang dari Drive. Session klien yang sudah ada tetap dapat menyimpan feedback dengan aturan revision/kuota yang sama; resync tidak mereset atau menulis feedback. Pengecekan import memakai row lock yang sama dengan feedback/submit: final yang sudah tersimpan sebelum import ditolak; submit setelah permintaan resync tetap mengikuti alur final yang ada.

## Public gallery

| Method | Path | Fungsi |
|---|---|---|
| POST | `/public/galleries/:token/verify-pin` | verifikasi dan set cookie 12 jam |
| GET | `/public/galleries/:token/photos` | manifest cursor-based setelah PIN |
| POST | `/public/galleries/:token/feedback` | batch autosave |
| POST | `/public/galleries/:token/submit` | final lock |

Verifikasi PIN: maksimal 5 percobaan per 15 menit per galeri+IP (Turnstile wajib mulai percobaan ke-4 dari IP yang sama) dan maksimal 30 percobaan per 15 menit per galeri dari semua IP. Mulai percobaan ke-11 per galeri dalam satu jendela, Turnstile wajib untuk semua IP; request tanpa Turnstile yang valid ditolak sebelum dihitung. Saat ambang itu tercapai, event `PIN_BRUTE_FORCE_SUSPECTED` dicatat sekali per jendela dan tampil di timeline galeri studio.

Feedback wajib membawa `Idempotency-Key` dan `If-Match: <revision>`. Session klien hanya melalui cookie `Secure`, `HttpOnly`, `SameSite=Lax`; header session custom tidak didukung.

Submit memeriksa kembali jumlah pilihan di bawah row lock terhadap `max_selections` terbaru; jika studio menurunkan kuota hingga pilihan melampauinya, submit ditolak dengan `409 SELECTION_LIMIT_EXCEEDED` tanpa mengunci galeri. Submit ulang yang sudah final tetap idempotent.

## Platform admin

| Method | Path | Fungsi |
|---|---|---|
| POST | `/admin/tenants` | buat tenant + owner invite |
| PATCH | `/admin/tenants/:id/status` | suspend/activate |
| POST | `/admin/tenants/:id/invitations` | undang anggota |
| GET | `/invitations/:token` | metadata undangan |
| POST | `/invitations/:token/accept` | terima undangan |

## Publik lain

| Method | Path | Fungsi |
|---|---|---|
| POST | `/beta-requests` | permintaan akses beta; wajib `turnstileToken`, maksimal 5 per jam per IP (hash HMAC) |

## Aturan umum

- Body request di atas 128 KB ditolak dengan `413 PAYLOAD_TOO_LARGE` (cek `Content-Length` lalu pembacaan stream terbatas di `withApi`). Batas ini memberi ruang untuk batch feedback terbesar (100 item dengan komentar 300 karakter).
- Parameter rute `:id` wajib UUID; nilai lain langsung `404 NOT_FOUND`.
- Error server (500) tidak pernah mencatat teks query atau parameter SQL; log hanya berisi SQLSTATE dan pesan driver.

## Kode konflik penting

- `409 STALE_REVISION`: data berubah di tab lain.
- `409 SELECTION_LIMIT_EXCEEDED`: pilihan melampaui kuota.
- `409 IMPORT_IN_PROGRESS`: impor galeri masih diproses.
- `409 GALLERY_NOT_IMPORTABLE`: status atau kondisi galeri tidak mengizinkan import/resync.
- `409 GALLERY_LOCKED`: hasil sudah dikirim final.
- `409 GALLERY_NOT_READY`: galeri belum berstatus `READY`/`OPEN` untuk publish.
- `409 GALLERY_NOT_EDITABLE`: kondisi galeri tidak mengizinkan edit/publish/unlock (dihapus, kedaluwarsa, atau penanda final tidak sesuai operasi).
- `409 DRIVE_FOLDER_CLAIMED`: folder Drive sudah dipakai galeri aktif studio lain (studio lain tidak disebut); hubungi admin.
- `403 TURNSTILE_REQUIRED` / `403 TURNSTILE_FAILED`: verifikasi Turnstile diperlukan atau gagal (verify-pin, beta request).
- `413 PAYLOAD_TOO_LARGE`: body melebihi 128 KB.
- `422 EXPIRY_TOO_LONG`: masa berlaku melebihi 90 hari.
- `422 DRIVE_FOLDER_NOT_VERIFIED`: folder dan folder induk langsungnya tidak berisi file `frameselect-<kode studio>`; `details.markerName` berisi nama file yang harus dibuat.
- `422 INVALID_CURSOR`: cursor halaman foto tidak valid.
- `429 PIN_RATE_LIMITED`: batas percobaan PIN per galeri+IP (5/15 menit) atau per galeri (30/15 menit) terlampaui.
- `429 RATE_LIMITED`: batas permintaan beta per IP terlampaui.
