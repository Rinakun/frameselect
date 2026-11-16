# Operasional dan Deployment

## Provisioning VPS

Target awal: Ubuntu 24.04 LTS, 2 vCPU, RAM 8 GB, SSD minimal 80 GB.

1. Buat user deploy non-root dengan sudo terbatas.
2. Gunakan SSH key-only; nonaktifkan password dan root login.
3. Batasi SSH ke IP admin. Jangan membuka port web; Cloudflare Tunnel memakai koneksi outbound.
4. Instal Docker Engine + Compose, `age`, AWS CLI, dan pembaruan keamanan otomatis.
5. Sediakan swap terenkripsi 2 GB sesuai prosedur distribusi/provider.
6. Clone ke `/opt/frameselect`, lalu simpan `.env.production` sebagai `root:root` mode `0600`.

Docker socket tidak boleh dipublikasikan atau dimount ke container web/worker.

## Layanan eksternal

### Cloudflare

- Buat Tunnel menuju `http://web:3000`; simpan token pada `.env.production` (`CLOUDFLARE_TUNNEL_TOKEN`). Hanya container `cloudflared` yang menerimanya, lewat variabel `TUNNEL_TOKEN`.
- Buat R2 bucket media private dan bucket backup terpisah, dengan **dua R2 API token terpisah**: token media (hanya bucket media; `.env.production`, dipakai worker) dan token backup (hanya bucket backup; `/etc/frameselect-backup.env`, hanya dipakai unit systemd backup/restore-test). Satu token untuk keduanya berarti kompromi worker membuka backup database.
- Deploy `workers/media-edge`, set route media subdomain, binding R2, `ALLOWED_ORIGIN`, dan secret `MEDIA_COOKIE_SECRET` yang sama dengan web. `r2_buckets.bucket_name` di `wrangler.toml` wajib sama dengan `R2_BUCKET` (default contoh: `frameselect-media`). `ALLOWED_ORIGIN` wajib diganti dari placeholder `https://example.com` ke origin HTTPS aplikasi tanpa slash akhir.
- Respons media ke browser memakai `Cache-Control: private, max-age=31536000, immutable`; key derivative memuat checksum sumber, ID foto, dan varian. Cache internal Worker menyimpan salinan dengan `public` agar Cache API dapat menyimpannya, tetapi autentikasi cookie dan pemeriksaan Origin selalu berjalan sebelum cache lookup; respons cache diubah kembali menjadi `private`.
- Set `MEDIA_COOKIE_DOMAIN=.domain-anda.tld` agar cookie berlaku di media subdomain.
- Aktifkan Turnstile dan isi site/secret key.
- Pasang alert manual pada R2 70% dan 90%; evaluasi Workers pada 70.000 request/hari.

### Google Cloud

Aktifkan Drive API dan buat service account dengan scope baca Drive. Simpan key JSON di luar repository: set `GOOGLE_SERVICE_ACCOUNT_KEY_B64` (base64 satu baris; pilihan production) atau `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` (path lokal ke file). Bila keduanya diatur, B64 diprioritaskan. Studio membagikan folder sumber ke email service account sebagai **Viewer**; folder tidak perlu publik. `GOOGLE_DRIVE_API_KEY` hanya fallback development bila service account tidak dikonfigurasi dan folder harus “Anyone with the link”. Pantau response `403/429` dan penggunaan kuota.

Redis Compose dilindungi password. Tetapkan `REDIS_PASSWORD` yang kuat dan pastikan nilainya cocok dengan password pada `REDIS_URL`; jangan gunakan endpoint Redis tanpa autentikasi.

Pada `NODE_ENV=production`, API key Drive diabaikan. Tanpa kredensial service account, akses Drive gagal dengan `DRIVE_NOT_CONFIGURED`; operator harus mengatur service account, bukan meminta studio membuat folder publik.

### Verifikasi folder Drive (security review H4)

Karena satu service account membaca folder semua studio, setiap studio punya kode verifikasi tetap (`tenants.drive_verification_code`, dibuat otomatis saat tenant dibuat; tenant lama diisi oleh migrasi 0002). Studio melihat nama file `frameselect-<kode>` beserta tombol salin di form galeri baru dan halaman Pengaturan. Langkah studio:

1. Bagikan folder galeri (atau folder induknya) ke email service account sebagai **Viewer**.
2. Buat file kosong atau Google Doc bernama `frameselect-<kode>` di folder galeri, atau sekali saja di folder induk langsung (mis. "Klien 2026") agar berlaku untuk semua subfolder langsung di bawahnya. Folder di atas induk tidak berlaku. Nama tidak peka huruf besar/kecil dan ekstensi diabaikan. Bila marker ada di folder induk, folder induk itulah yang harus dibagikan agar service account dapat melihat marker.
3. Tempel tautan folder galeri.

Web menolak folder tanpa marker dengan `422 DRIVE_FOLDER_NOT_VERIFIED`; worker memeriksa ulang sebelum setiap import/resync dan menandai galeri `FAILED` (event `IMPORT_FAILED` dengan `code: DRIVE_FOLDER_NOT_VERIFIED`) tanpa listing atau unduhan, jadi menghapus marker menghentikan resync berikutnya. File bernama seperti marker tidak pernah diimpor sebagai foto dan tidak dihitung sebagai file yang diabaikan. Development tanpa kredensial Drive sama sekali melewati pemeriksaan; production tidak pernah.

**Konflik klaim folder.** Bila studio membuat galeri dari folder yang masih dipakai galeri non-deleted studio lain, request ditolak `409 DRIVE_FOLDER_CLAIMED` (studio lain tidak disebut) dan satu baris `platform_audit_events` dengan `action = 'DRIVE_FOLDER_CLAIM_CONFLICT'` dicatat: `tenant_id`/`metadata.requestingTenantId` = studio peminta, `actor_id` = user peminta, `metadata.existingTenantIds` = studio yang sudah memakai folder, `metadata.folderIdSha256` = SHA-256 hex folder ID (folder ID mentah tidak disimpan). Tinjau baris ini sebagai potensi insiden lintas tenant:

```sql
-- koneksi owner: konflik terbaru
SELECT created_at, tenant_id, actor_id, metadata FROM platform_audit_events
WHERE action = 'DRIVE_FOLDER_CLAIM_CONFLICT' ORDER BY created_at DESC LIMIT 50;
-- galeri yang memakai folder tersebut
SELECT id, tenant_id, status, deleted_at, created_at FROM galleries
WHERE encode(sha256(convert_to(drive_folder_id, 'UTF8')), 'hex') = '<folderIdSha256>';
-- sekali setelah deploy 0002: klaim lintas tenant yang sudah ada sebelum tripwire
SELECT drive_folder_id, count(DISTINCT tenant_id) FROM galleries
WHERE deleted_at IS NULL AND status <> 'DELETED' GROUP BY 1 HAVING count(DISTINCT tenant_id) > 1;
```

Hubungi kedua studio. Bila folder memang milik studio peminta (mis. pemakaian lama sudah selesai), studio lama menghapus galerinya (soft delete melepas klaim) lalu studio peminta mencoba lagi. Bila tidak ada penjelasan sah, perlakukan sebagai percobaan akses lintas tenant: suspend tenant peminta, periksa galerinya, dan minta studio pemilik meninjau siapa yang punya akses tulis ke folder. Studio yang sama boleh memakai folder yang sama untuk beberapa galeri.

### Email dan monitoring

Verifikasi domain Resend. UptimeRobot memantau landing, `/health/ready`, media `/health`, dan synthetic gallery khusus tanpa data klien nyata.

## Deploy pertama

```bash
cd /opt/frameselect
docker compose --env-file .env.production -f infra/docker-compose.yml build
docker compose --env-file .env.production -f infra/docker-compose.yml up -d
docker compose --env-file .env.production -f infra/docker-compose.yml ps
docker compose --env-file .env.production -f infra/docker-compose.yml logs --tail=100 web worker
```

Compose menunggu PostgreSQL/Redis sehat, menjalankan migrasi sebagai owner, lalu memulai web dan worker sebagai user non-root. Container web tidak mempublikasikan port host.

`.env.production` hanya dipakai untuk interpolasi Compose (`--env-file`), bukan `env_file:` container. Setiap service menerima daftar variabel miliknya sendiri: `web` tanpa kunci R2/password owner/token Tunnel, `worker` dengan kunci R2 media tetapi tanpa password owner, `migrate` dengan URL owner, `cloudflared` dengan token Tunnel. Setelah mengubah Compose, periksa tanpa mencetak secret: `docker compose --env-file .env.production -f infra/docker-compose.yml config | grep -E 'R2_|OWNER|owner|TUNNEL'` — baris di bawah `web:` tidak boleh muncul. Image worker/migrate tidak memakai pnpm/corepack saat runtime (tidak ada home dan network `backend` internal), jadi semua perintah memanggil `node node_modules/tsx/dist/cli.mjs ...` langsung.

`NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_MEDIA_URL`, dan `NEXT_PUBLIC_TURNSTILE_SITE_KEY` diteruskan dari `.env.production` sebagai build args dan ditanam ke image web saat build Next.js. Dua URL wajib diisi; site key Turnstile boleh kosong jika tidak digunakan. Setelah mengubah nilai tersebut, build ulang image web dan buat ulang containernya; mengganti environment runtime saja tidak cukup.

Network `backend` tetap internal untuk PostgreSQL, Redis, dan migrasi. Worker juga terhubung ke network `egress` agar dapat mengakses Google Drive API dan R2 tanpa mempublikasikan port host; hanya worker yang menggunakan network ini.

Buat admin pertama satu kali:

```bash
docker compose --env-file .env.production -f infra/docker-compose.yml run --rm -w /app worker \
  node node_modules/tsx/dist/cli.mjs ops/bootstrap-admin.ts admin@domain.tld 'kata-sandi-kuat' 'Nama Admin'
```

## Release dan rollback

Sebelum release: jalankan CI, backup database, build image dengan tag commit, lalu `docker compose --env-file .env.production -f infra/docker-compose.yml up -d`. Jangan mengubah migration yang sudah diterapkan. Rollback aplikasi memakai tag image sebelumnya. Jika migration tidak backward-compatible, gunakan migration perbaikan baru; restore database hanya untuk insiden data.

## Backup

Jalankan `ops/backup.sh` setiap hari via systemd timer. Script membuat `pg_dump` custom (`--no-owner`, **dengan** ACL), langsung mengalirkannya ke age (tanpa dump plaintext di disk), dan mengunggah ke R2 backup memakai token R2 khusus bucket backup dari `/etc/frameselect-backup.env`. ACL harus disimpan karena `GRANT` untuk role `frameselect_app` hanya ada di migrasi dan tidak dijalankan ulang saat restore. Atur lifecycle bucket:

- prefix `daily/`: 7 hari;
- prefix `weekly/`: 28 hari.

Jalankan `ops/restore-test.sh` minimal bulanan. Script me-restore ke database sementara lalu menjalankan query tenant-scoped sebagai `frameselect_app` (`SET ROLE`, `app.tenant_id` diisi); ia gagal bila grant hilang atau role tersebut superuser/`BYPASSRLS`. Backup lama yang dibuat dengan `--no-acl` tidak memuat grant: gunakan `ops/restore-test.sh --apply-grants` atau terapkan `ops/grants.sql` (idempotent, owner) setelah memulihkannya ke database sungguhan, dan perbarui `ops/grants.sql` bila migrasi baru menambah grant. Redis tidak dibackup sebagai sumber kebenaran.

## Observability

- `/health/live`: proses web hidup;
- `/health/ready`: database dapat diakses;
- `/health/dependencies`: database + Redis, dilindungi `HEALTH_TOKEN` (wajib di production: tanpa token endpoint menjawab 404);
- port worker 4001 internal: status media worker.

Pantau CPU/RAM/disk, koneksi PostgreSQL, queue depth/oldest job, import success/failure, p95 API, error rate, PIN failures (event galeri `PIN_BRUTE_FORCE_SUSPECTED`), jumlah klien Redis (web memakai satu koneksi per proses), R2, dan galeri aktif. Log JSON diputar menurut ukuran dan disimpan 14 hari.

Trigger investigasi/upgrade: CPU >70% atau RAM >75% selama 15 menit; disk database >70%; p95 >500 ms atau error >1% selama 10 menit; job tertua >15 menit; R2 >8 GB; Workers >70.000 request/hari.

## Retensi

Lifecycle worker menandai expiry, menjadwalkan purge derivatif 30 hari kemudian, dan menjalankan pruning harian untuk feedback/audit 12 bulan serta access log/outbox teknis 90 hari. Verifikasi backup sebelum penghapusan batch pertama di produksi.

Job impor hanya dimulai untuk tenant `active` dan galeri `PROCESSING` tanpa `deleted_at`. Pengecualian: job retry throttle dengan `autoRetry > 0` mengklaim galeri `FAILED` yang belum dihapus menjadi `PROCESSING` secara kondisional; cooldown 15/30/60 menit dan batas tiga retry tetap berlaku. Retry BullMQ biasa tidak menghidupkan kembali galeri `FAILED`. Semua penulisan status/progress impor mensyaratkan `PROCESSING` dan `deleted_at IS NULL`; perubahan status menghentikan job dengan log `import_stopped`. Foto yang sedang diunggah dapat selesai, tetapi foto/retry berikutnya tidak dimulai setelah perubahan terdeteksi.

Lookup publik menolak galeri dengan `deleted_at` terisi atau tenant nonaktif, sekalipun status galeri masih `READY`/`OPEN`. Suspend memblokir lookup/API publik dan job impor yang mulai sesudahnya; cookie media yang sudah diterbitkan tetap berlaku sampai kedaluwarsa. Job purge hanya berjalan untuk galeri `DELETED`, `EXPIRED`, atau memiliki `deleted_at`; job lama untuk galeri aktif dilewati. DELETE berulang pada galeri `DELETED` mengembalikan 404 tanpa menjadwalkan purge tambahan.

## Recovery impor terhenti

Worker memeriksa maksimal 100 kandidat `PROCESSING` saat startup dan setiap menit. `IMPORT_STALE_MINUTES` menentukan batas tanpa kemajuan (default 30 menit, rentang 1-1440; nilai tidak valid kembali ke default). `galleries.updated_at` diperbarui oleh Drizzle pada setiap hasil foto, awal listing, dan akhir impor; aktivitas lain pada galeri juga menunda recovery secara konservatif. Tidak perlu migrasi atau timestamp baru.

Discovery memakai `withPlatformAdmin`, lalu setiap galeri dikunci dan dicek ulang di `withTenant`. Kandidat yang baru mengalami kemajuan atau sudah berganti status dilewati. Semua outbox import galeri diperiksa: event belum terbit (termasuk `available_at` di masa depan) atau job BullMQ selain `completed`/`failed` mencegah recovery. Dengan demikian job aktif, antrean, retry/stalled, dan cooldown throttling tetap dikelola BullMQ/outbox. Bila Redis gagal dibaca, transaksi tidak mengubah galeri dan worker mencatat `import_recovery_failed`. Job aktif yang macet tetapi masih memegang lock BullMQ sengaja tidak disentuh; investigasi worker sebelum menghentikannya.

Jika tidak ada pekerjaan tertunda/aktif, galeri stale menjadi `FAILED`, `last_import_error` berbahasa Indonesia meminta sinkronisasi ulang, dan event `IMPORT_RECOVERED` menyimpan waktu kemajuan terakhir. Foto/feedback dan hitungan tidak dihapus. Recovery tidak membuat retry otomatis; studio mencoba ulang manual sehingga tidak ada loop recovery atau duplikasi retry circuit breaker. Dua worker recovery diserialisasi oleh row lock dan pemeriksaan status. Pengecekan antrean dilakukan saat lock galeri dipegang: permintaan import baru tidak bisa terbit di antaranya, dan job yang masih dapat mulai/resume menyebabkan recovery dilewati. Ini mengasumsikan job berasal dari dispatcher outbox; jangan menjalankan ulang job terminal secara manual di Redis bersamaan dengan recovery.
