# Threat Model MVP

## Aset utama

Foto klien, pilihan/komentar, PII galeri, kredensial studio, tenant boundary, key JSON service account Google (dan API key Drive fallback), credential R2, signing secret, dan backup.

## Ancaman dan kontrol

| Ancaman | Kontrol implementasi |
|---|---|
| Enumerasi link | UUID + HMAC token, hanya SHA-256 token disimpan |
| Brute-force PIN | Argon2id, 5/15 menit per galeri+HMAC IP (Turnstile setelah 3 percobaan), Turnstile untuk semua IP setelah 10 percobaan per galeri, aggregate 30/15 menit per galeri, event `PIN_BRUTE_FORCE_SUSPECTED` untuk studio |
| Kebocoran tenant | session membership, ENABLE ROW LEVEL SECURITY, runtime role non-owner dengan NOBYPASSRLS, tenant-scoped key |
| Akses R2 langsung | bucket private, edge HMAC cookie, gallery ID match, origin check |
| Race quota/multi-tab | `FOR UPDATE`, revision, `If-Match`, atomic count, idempotency |
| CSRF | SameSite cookie, Better Auth protection, Origin check mutation custom |
| XSS komentar | plain text 300 karakter, React escaping, CSP |
| Image bomb/corrupt | size/pixel limit, magic bytes, Sharp `limitInputPixels`, concurrency 1 |
| Secret/log leak | env root-only, log terstruktur, tidak mencatat PIN/token/Drive URL; error query hanya dicatat sebagai SQLSTATE + pesan driver (tanpa parameter), pesan error DB yang terlihat studio diganti pesan generik |
| Spam form publik / body besar | Turnstile + rate limit per IP pada `/beta-requests`, escape HTML di email, body > 128 KB ditolak di `withApi` |
| Queue loss | transactional outbox; Redis bukan source of truth |
| Galeri terhapus hidup kembali | impor dibatasi status dan `deleted_at`, update kondisional, berhenti saat status berubah; lookup publik menolak soft-delete; purge memeriksa status |
| Tenant suspended tetap aktif | lookup publik mensyaratkan tenant `active`; worker melewati job impor tenant nonaktif saat mulai |
| Original tertinggal | streaming Drive→Sharp→R2; tidak ditulis ke disk/storage |
| Kebocoran key service account | key hanya di env (`GOOGLE_SERVICE_ACCOUNT_KEY_B64`) atau file di luar repo; tidak dicatat di log/error; scope `drive.readonly`; tanpa IAM role project; hanya email service account yang ditampilkan ke studio |
| Confused deputy Drive (H4): studio memakai folder studio lain yang terbaca service account bersama | **Marker verifikasi**: tiap tenant punya `tenants.drive_verification_code` unik (8 karakter, tanpa 0/O/1/I/L); folder diterima hanya bila folder itu atau folder induk langsungnya berisi file non-trash `frameselect-<kode>` (membuktikan akses tulis oleh studio yang mengetahui kodenya). Dicek saat `POST /galleries` (`422 DRIVE_FOLDER_NOT_VERIFIED`) dan oleh worker sebelum listing/unduhan setiap import/resync (galeri `FAILED`, tanpa unduhan). **Tripwire first-claim**: fungsi `SECURITY DEFINER` `drive_folder_claimed_by_other_tenant()` (tenant dari `app.tenant_id`, hanya mengembalikan boolean, advisory lock per folder) menolak folder yang sudah dipakai galeri non-deleted studio lain (`409 DRIVE_FOLDER_CLAIMED`) dan mencatat `DRIVE_FOLDER_CLAIM_CONFLICT` (hash SHA-256 folder ID) di `platform_audit_events` |
| Diblokir anti-abuse Google | autentikasi service account, klasifikasi 429/403 rate-limit/halaman HTML, backoff + jitter, `Retry-After`, circuit breaker per impor, retry otomatis terbatas via outbox |

## Asumsi tersisa

- Dengan service account, folder cukup dibagikan ke satu email sebagai Viewer. Folder “Anyone with the link” (mode fallback API key, atau bila studio tetap membuatnya publik) dapat diakses siapa pun yang memperoleh link di luar Frameselect.
- Satu service account membaca folder **semua** tenant. Sejak marker verifikasi (H4), studio hanya dapat mengimpor folder yang berisi file `frameselect-<kode studio>` di folder itu atau folder induk langsungnya. Risiko sisa: (a) siapa pun yang punya akses **tulis** ke folder studio lain (editor bersama, mis. second shooter yang juga memakai Frameselect, atau shared drive bersama) dapat menaruh marker studionya sendiri — tripwire first-claim menolak dan mencatatnya selama galeri studio pemilik masih ada, tetapi bukan untuk folder yang belum pernah diklaim; (b) marker di folder induk berlaku untuk **semua** subfolder langsungnya, jadi studio yang memberi akses tulis ke folder induk kepada pihak lain memberi akses ke semua subfolder; (c) Drive memutuskan siapa yang boleh menulis, bukan Frameselect; (d) tripwire tidak menangkap klaim lintas tenant yang dilakukan sebelum migrasi 0002 — jalankan query audit di `docs/operations.md` sekali setelah deploy. Kontrol yang lebih bersih (service account per tenant, sehingga berbagi ke email studio sendiri adalah otorisasinya) dijadwalkan setelah beta.
- Key service account yang bocor memberi akses baca ke semua folder yang dibagikan ke email tersebut sampai key dicabut. Rotasi: buat key baru, perbarui `.env.production`, restart web+worker, hapus key lama di Google Cloud.
- Kuota/throttling Google tetap dapat menunda impor; circuit breaker hanya mencegah memperparah blokir.
- Fallback API key Drive hanya tersedia di luar production; production wajib service account. Suspend/delete tidak mencabut cookie media yang sudah diterbitkan, dan unggahan yang sedang berjalan dapat selesai sebelum worker mendeteksi perubahan status galeri.
- Single VPS adalah single point of failure. Backup memberi RPO 24 jam, bukan high availability.
- Compromise host/owner database berada di luar perlindungan RLS.
- Migrasi saat ini hanya mengaktifkan RLS; role pemilik tabel `frameselect_owner` melewati policy sebagai owner, sedangkan runtime `frameselect_app` bukan owner dan `NOBYPASSRLS`. Kredensial owner hanya untuk migrasi dan tidak boleh tersedia bagi aplikasi. Mengaktifkan FORCE RLS sebagai defense-in-depth masih menjadi hardening terbuka.

## Checklist sebelum beta

- Uji denial lintas tenant dan lintas galeri media.
- Verifikasi cookie produksi `Secure`, `HttpOnly`, `SameSite=Lax`.
- Uji rate limit per IP dan aggregate gallery.
- Pastikan API publik tidak mengembalikan Drive ID/URL atau original.
- Cari PIN, token, URL Drive, dan isi key service account (`PRIVATE KEY`) pada log.
- Putar seluruh secret setelah latihan incident response.
