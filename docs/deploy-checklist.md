# Checklist deploy pertama Frameselect

Panduan ini untuk satu VPS Ubuntu 24.04 LTS, 2 vCPU, RAM 8 GB, SSD minimal 80 GB.
Gunakan [operasi](operations.md) untuk kebijakan backup, rollback, monitoring, dan retensi;
lihat [arsitektur MVP](architecture-mvp.md) untuk topologi. Ganti `example.com`, alamat IP,
URL repo, serta alamat email contoh dengan milik Anda. Jangan tempel secret ke tiket atau chat.

## 1. Beli VPS dan siapkan akses pemulihan

1. Pilih Ubuntu 24.04 LTS amd64/arm64, IP publik tetap, dan penyimpanan terenkripsi dari provider.
   Script membuat swap file biasa 2 GiB bila belum ada swap; ia tidak mengenkripsi disk/swap.
   Konfirmasikan enkripsi dengan provider atau minta operator menyiapkan swap terenkripsi sesuai
   [Provisioning VPS](operations.md#provisioning-vps) sebelum memasukkan data produksi.
2. Aktifkan MFA akun provider, simpan akses console/recovery, dan pasang SSH public key saat membuat VPS.
   Private key tetap di komputer Anda. Di firewall provider, izinkan SSH TCP 22 hanya dari IP admin,
   termasuk aturan IPv6 bila aktif. Tidak perlu membuka 80, 443, 3000, 5432, atau 6379.
3. Masuk `ssh root@IP_VPS`. Biarkan terminal ini terbuka sampai login deploy berhasil.
   Jangan mengubah port SSH pada deploy pertama; port khusus harus sudah dikonfigurasi dan diuji sebelumnya.

## 2. Jalankan provisioning, lalu uji user deploy

Ambil `ops/provision-vps.sh` dari commit/release yang Anda tinjau, salin dengan `scp` ke `/root/`,
dan jalankan dari console root. Script belum membutuhkan clone repo di `/opt`.

```bash
bash /root/provision-vps.sh --deploy-user deploy --ssh-port 22
```

Script bisa dijalankan ulang. Ia memasang Docker dari [repo apt resmi Docker](https://docs.docker.com/engine/install/ubuntu/),
Compose, age, [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html),
UFW, pembaruan keamanan otomatis, dan menyalin key root ke deploy bila ada.
User deploy memperoleh sudo tanpa password dan harus diperlakukan sebagai administrator setara root.
Ia tidak ditambahkan ke grup Docker. Script tidak menghapus aturan UFW lama; tinjau `ufw status verbose`.
Instalasi Docker distro yang bertentangan menyebabkan script berhenti agar tidak merusak workload lama.

Di terminal **kedua** pada komputer Anda:

```bash
ssh deploy@IP_VPS
sudo -n true
```

Jika keduanya berhasil, dari terminal root pertama:

```bash
bash /root/provision-vps.sh --deploy-user deploy --ssh-port 22 --harden-ssh
```

Flag ini hanya bekerja jika `authorized_keys` deploy tidak kosong; script memeriksa `sshd -t`
sebelum reload dan mengembalikan konfigurasi sebelumnya jika validasi gagal. Tanpa flag/key,
hardening dilewati dengan peringatan. Uji login key deploy sekali lagi sebelum menutup root.
Jangan memakai flag sampai key dan sudo sudah terbukti bekerja. Reboot keamanan tidak otomatis;
jadwalkan reboot dari console provider dan pastikan layanan kembali aktif.

## 3. Clone repo dan buat file secret

Sebagai deploy, gunakan akses GitHub read-only (deploy key bila repo private):

```bash
git clone https://github.com/Rinakun/frameselect.git /opt/frameselect
cd /opt/frameselect
git rev-parse HEAD
sudo install -o root -g root -m 0600 .env.example .env.production
sudoedit /opt/frameselect/.env.production
```

Perintah `install` di atas **hanya untuk pertama kali saat file belum ada**. Pada deploy berikutnya,
gunakan `sudoedit`; jangan timpa file secret. Provisioning hanya memperbaiki pemilik dan mode file
yang sudah ada. Jalankan perintah Compose berikut sebagai root (`sudo -i`, lalu `cd /opt/frameselect`)
karena file secret mode 0600 dan socket Docker membutuhkan akses root.
Jangan `source .env.production`: format dotenv bukan script shell. Jangan commit file tersebut.

`.env.production` hanya dipakai Compose untuk interpolasi (`--env-file`); isinya **tidak** diteruskan
utuh ke container. `infra/docker-compose.yml` mendaftar variabel per service: `web` tidak menerima
kunci R2, password owner PostgreSQL, maupun token Tunnel; `worker` menerima kunci R2 tetapi bukan
password owner; hanya `postgres`/`migrate` yang memakai password owner dan hanya `cloudflared`
yang memakai token Tunnel. Variabel baru yang dibaca aplikasi harus ditambahkan ke daftar service
yang bersangkutan di Compose.

## 4. Siapkan layanan eksternal

Kerjakan bagian ini sebelum mengisi nilai akhir environment atau menjalankan aplikasi.

1. **DNS dan Tunnel:** tambahkan domain ke Cloudflare dan aktifkan DNS-nya. Di Zero Trust → Networks →
   Tunnels (atau Connectors), buat Cloudflare Tunnel jenis cloudflared. Ambil hanya token tunnel ke
   `CLOUDFLARE_TUNNEL_TOKEN`. Buat public hostname aplikasi, misalnya `app.example.com`, dengan service
   HTTP `http://web:3000`. Container cloudflared di Compose menjalankan tunnel; tidak perlu instal
   daemon kedua di host. Jangan arahkan tunnel ke localhost atau IP database.
2. **R2:** buat bucket private `frameselect-media` dan `frameselect-backups`; matikan public access/r2.dev.
   Buat **dua** R2 API token terpisah (object read/write): token **media** hanya untuk bucket
   `frameselect-media` (masuk `.env.production`, dipakai worker), dan token **backup** hanya untuk bucket
   `frameselect-backups` (masuk `/etc/frameselect-backup.env`, langkah 8; tidak pernah masuk container
   aplikasi). Dengan begitu kompromi worker tidak membuka backup, dan kompromi token backup tidak
   membuka media. Simpan Access Key ID dan Secret Access Key tiap token, serta Account ID dan endpoint S3.
   Pada bucket backup, buat lifecycle prefix
   `daily/` hapus setelah 7 hari, `weekly/` setelah 28 hari. Jangan pasang aturan penghapusan serupa
   pada bucket media; lifecycle aplikasi mengurusnya. Atur alert penggunaan sesuai [operasi](operations.md#layanan-eksternal).
3. **Google Cloud (service account Drive):**
   1. Buat atau pilih project, lalu APIs & Services → Library → aktifkan **Google Drive API**.
   2. IAM & Admin → Service Accounts → **Create service account** (mis. `frameselect-drive-importer`).
      Lewati langkah pemberian role: **tidak perlu project role apa pun**; akses berasal dari folder
      yang dibagikan studio.
   3. Buka service account → tab **Keys** → Add key → Create new key → **JSON**. Simpan file di luar
      repo (mis. `/root/frameselect-sa.json` mode 0600), jangan commit, lalu hapus salinan lain.
   4. Encode satu baris untuk `.env.production`: `base64 -w0 /root/frameselect-sa.json` (macOS:
      `base64 -i key.json | tr -d '\n'`). Isi hasilnya ke `GOOGLE_SERVICE_ACCOUNT_KEY_B64`. Web dan worker
      menerima nilai ini lewat daftar environment masing-masing di Compose.
   5. Catat email service account (`...@<project>.iam.gserviceaccount.com`). Studio membagikan folder ke
      email ini sebagai **Viewer**; halaman buat galeri menampilkannya otomatis.
   6. Uji: buat galeri dari folder yang dibagikan, pastikan impor berjalan; log worker menulis
      `drive_auth` dengan `mode: service_account`.
   7. Opsional (fallback dev saja): API key Drive dengan API restriction Google Drive API dan IP VPS.
      Bila service account dikonfigurasi, API key tidak dipakai. Jangan memakai scraping atau menyimpan
      file original.
4. **Turnstile:** buat widget untuk hostname aplikasi production; isi site key publik dan secret key
   server. Jangan pakai test key untuk production.
5. **Resend:** tambah domain pengirim, pasang DNS verifikasi yang diminta (SPF/DKIM dan kebijakan DMARC),
   tunggu verified, lalu buat API key untuk mengirim email. Gunakan alamat pengirim pada domain terverifikasi.

## 5. Isi semua variabel

Semua nama di `.env.example` tercakup di bawah. Nilai kosong opsional disebutkan secara eksplisit.
Gunakan password acak heksadesimal (contoh `openssl rand -hex 32`) agar aman dipakai dalam URL;
buat setiap password/secret secara terpisah. Jangan menyalin nilai contoh. Untuk nilai dengan spasi,
gunakan tanda kutip, misalnya `EMAIL_FROM="Frameselect <noreply@example.com>"`.

| Variabel | Nilai production dan asalnya |
|---|---|
| `NODE_ENV` | `production`. |
| `APP_URL` | URL HTTPS aplikasi, misalnya `https://app.example.com`, dari hostname Tunnel. |
| `NEXT_PUBLIC_APP_URL` | Sama dengan `APP_URL`; diperlukan saat build frontend. |
| `NEXT_PUBLIC_MEDIA_URL` | URL HTTPS Worker media, misalnya `https://media.example.com`; diperlukan saat build. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Site key widget Turnstile Cloudflare; diperlukan saat build. |
| `DATABASE_URL` | `postgresql://frameselect_app:PASSWORD_APP@postgres:5432/frameselect`; password sama dengan `FRAMESELECT_APP_PASSWORD`. Compose mengatur ulang URL runtime. |
| `MIGRATION_DATABASE_URL` | `postgresql://frameselect_owner:PASSWORD_OWNER@postgres:5432/frameselect`; password sama dengan `FRAMESELECT_OWNER_PASSWORD`. Hanya untuk migrasi manual dari host; di Compose, `migrate` menyusun URL ini sendiri dan `web`/`worker` tidak pernah menerimanya. |
| `DATABASE_MAX_CONNECTIONS` | `20`, mengikuti batas awal MVP. |
| `BETTER_AUTH_SECRET` | Secret acak independen minimal 32 byte dari `openssl rand -hex 32`. |
| `CLIENT_SESSION_SECRET` | Secret acak independen minimal 32 byte. |
| `MEDIA_COOKIE_SECRET` | Secret acak independen minimal 32 byte; nilai identik pada web dan secret Worker media. |
| `IP_HASH_SECRET` | Secret acak independen minimal 32 byte. |
| `BETTER_AUTH_URL` | Sama dengan `APP_URL`. |
| `PLATFORM_ADMIN_EMAILS` | Email pemilik/admin platform; gunakan email yang sama saat bootstrap. |
| `BETA_INBOX_EMAIL` | Alamat inbox penerima permintaan beta yang Anda pantau. |
| `MEDIA_COOKIE_DOMAIN` | Domain induk aplikasi dan media, misalnya `.example.com`, tanpa skema/path. |
| `REDIS_URL` | `redis://:PASSWORD_REDIS@redis:6379`, gunakan password yang sama dengan `REDIS_PASSWORD`. Compose mewajibkan password ini dan mengaktifkan autentikasi Redis. |
| `REDIS_PASSWORD` | Password Redis acak independen, misalnya dari `openssl rand -hex 32`; wajib diisi pada `.env.production`. |
| `MEDIA_WORKER_CONCURRENCY` | `1` untuk VPS awal. |
| `GOOGLE_SERVICE_ACCOUNT_KEY_B64` | Base64 satu baris dari key JSON service account (langkah 4.3). Wajib untuk production. |
| `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` | Kosong di production (dipakai untuk development lokal: path ke file key di luar repo). Jika keduanya diisi, B64 yang dipakai. |
| `GOOGLE_DRIVE_API_KEY` | Opsional; kosong bila service account dipakai. Hanya fallback bila service account tidak dikonfigurasi. |
| `DRIVE_DOWNLOAD_PACE_MS` | `200` (jeda antar unduhan Drive di worker). |
| `R2_ACCOUNT_ID` | Account ID di dashboard Cloudflare R2. |
| `R2_ACCESS_KEY_ID` | Access Key ID token S3 R2 **khusus bucket media**. Hanya worker yang menerimanya. |
| `R2_SECRET_ACCESS_KEY` | Secret Access Key dari token yang sama; bukan API token Cloudflare umum. |
| `R2_BUCKET` | Nama bucket media private, default `frameselect-media`. |
| `R2_ENDPOINT` | Endpoint S3 dari dashboard, misalnya `https://ACCOUNT_ID.r2.cloudflarestorage.com`. |
| `TURNSTILE_SECRET_KEY` | Secret key widget Turnstile. |
| `RESEND_API_KEY` | API key Resend untuk kirim email. Wajib di production bersama `EMAIL_FROM`: tanpa keduanya undangan/reset kata sandi gagal dengan error, bukan hilang diam-diam. |
| `EMAIL_FROM` | Nama/alamat pengirim pada domain Resend terverifikasi. |
| `LOG_LEVEL` | `info`. Jangan aktifkan logging secret. |
| `SENTRY_DSN` | Opsional; kosong bila belum memakai Sentry, atau DSN project Sentry Anda. |
| `HEALTH_TOKEN` | Wajib. Token acak independen untuk `/health/dependencies`; tanpa nilai ini endpoint menjawab 404 di production. Simpan di monitoring privat. |
| `FRAMESELECT_OWNER_PASSWORD` | Password PostgreSQL owner (superuser cluster) acak; hanya untuk `postgres` dan `migrate`. |
| `FRAMESELECT_APP_PASSWORD` | Password PostgreSQL app acak yang berbeda dari owner. |
| `CLOUDFLARE_TUNNEL_TOKEN` | Token connector tunnel pada langkah 4; hanya `cloudflared` (lewat variabel `TUNNEL_TOKEN`). |

Variabel backup (`BACKUP_AGE_RECIPIENT`, `R2_BACKUP_BUCKET`, `BACKUP_R2_ACCESS_KEY_ID`,
`BACKUP_R2_SECRET_ACCESS_KEY`) **tidak** ditaruh di `.env.production`; lihat langkah 8.

## 6. Deploy Worker media

Gunakan komputer operator dengan Node.js 24 dan pnpm 10.20, bukan server yang menyimpan semua secret.
Clone checkout yang sama, lalu `pnpm install --frozen-lockfile`. Di `workers/media-edge/wrangler.toml`,
atur `ALLOWED_ORIGIN` ke origin HTTPS aplikasi (tanpa slash akhir), dan binding `MEDIA_BUCKET` ke
bucket media private yang benar: `r2_buckets.bucket_name` wajib sama dengan `R2_BUCKET`
(default contoh `frameselect-media`). `https://example.com` adalah placeholder yang wajib diganti.
Tambahkan route berikut untuk zone DNS Anda:

```toml
[[routes]]
pattern = "media.example.com/*"
zone_name = "example.com"
```

Buat DNS proxied `media.example.com` pada zone tersebut (contoh AAAA `100::` sebagai origin dummy
untuk [route Worker](https://developers.cloudflare.com/workers/configuration/routing/routes/);
jangan arahkan ke VPS). Route media harus mencakup seluruh path.
`workers_dev = false` tetap dipakai. Dari root checkout operator:

```bash
pnpm --filter @frameselect/media-edge exec wrangler login
pnpm --filter @frameselect/media-edge exec wrangler secret put MEDIA_COOKIE_SECRET
pnpm --filter @frameselect/media-edge deploy
```

Saat diminta, masukkan nilai `MEDIA_COOKIE_SECRET` yang sama dengan web melalui prompt interaktif.
`MEDIA_BUCKET`, `ALLOWED_ORIGIN`, dan secret tersebut adalah konfigurasi Worker, bukan nama tambahan
untuk `.env.production`. Periksa `https://media.example.com/health` mengembalikan `{"status":"ok"}`.
Endpoint health sendiri tidak membuktikan akses object; uji foto berizin setelah aplikasi berjalan.

## 7. Build dan jalankan Compose

Compose meneruskan `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_MEDIA_URL`, dan
`NEXT_PUBLIC_TURNSTILE_SITE_KEY` dari `.env.production` ke tahap build Next.js. Dua URL wajib
diisi; site key boleh kosong jika Turnstile tidak digunakan. Nilai ini dibekukan saat build:
setelah mengubahnya, build ulang image web dan buat ulang containernya. Mengganti environment
runtime saja tidak cukup. Worker memakai network `egress` untuk mengakses Drive/R2, sementara
`backend` tetap internal dan tidak ada port host worker yang dipublikasikan.

Di VPS, masuk shell root agar file 0600 dapat dibaca. Gunakan `--env-file` di **setiap** perintah:

```bash
sudo -i
cd /opt/frameselect
docker compose --env-file .env.production -f infra/docker-compose.yml config --quiet
docker compose --env-file .env.production -f infra/docker-compose.yml build
docker compose --env-file .env.production -f infra/docker-compose.yml up -d
docker compose --env-file .env.production -f infra/docker-compose.yml ps -a
docker compose --env-file .env.production -f infra/docker-compose.yml logs --tail=100 web worker migrate
```

Jangan menampilkan `config` tanpa `--quiet`: output bisa memuat secret. PostgreSQL/Redis harus healthy,
`migrate` selesai dengan exit 0, lalu web/worker/tunnel berjalan. Perbaiki kegagalan sebelum lanjut;
jangan memakai `down -v` karena itu menghapus database. Tidak ada port host web/database yang dibuka.

Bootstrap admin sekali (password diminta tanpa tersimpan literal di shell history):

```bash
read -rsp 'Password admin (minimal 10 karakter): ' ADMIN_PASSWORD; echo
docker compose --env-file .env.production -f infra/docker-compose.yml run --rm -w /app worker \
  node node_modules/tsx/dist/cli.mjs ops/bootstrap-admin.ts admin@example.com "$ADMIN_PASSWORD" 'Nama Admin'
unset ADMIN_PASSWORD
```

Image runtime tidak memakai pnpm/corepack (user `worker` tidak punya home dan network `backend`
internal sehingga tidak bisa mengunduh apa pun), jadi perintah memanggil `node` langsung; ini
setara `pnpm admin:bootstrap` di mesin development. Jalankan dari sesi admin privat: password masih
menjadi argumen proses sementara. Jangan merekam
terminal atau membagikan output sensitif. Masuk dashboard melalui URL HTTPS dan pastikan email sesuai.

## 8. Konfigurasi backup dan identity restore

Jadwal mengikuti [kebijakan Backup](operations.md#backup): daily pukul 02:00 UTC (+0–30 menit),
weekly otomatis pada hari Minggu, restore setiap tanggal 1 pukul 04:00 UTC (+0–60 menit).
`Persistent=true` menjalankan jadwal yang terlewat setelah mesin hidup kembali; periksa hasilnya.

Di komputer aman dengan age terpasang, buat identity `age-keygen -o backup-age.key`.
Simpan private identity di password vault/offline agar kehilangan VPS tidak menghilangkan akses backup.
Ambil public recipient `age1...` dengan `age-keygen -y backup-age.key`.
Backup hanya membutuhkan public recipient. Restore timer memerlukan salinan private identity tanpa
passphrase pada VPS; ini memberi otomatisasi tetapi enkripsi backup tidak melindungi dari kompromi
root VPS. Simpan salinan offline juga. File identity untuk unattended restore tidak boleh meminta prompt.

Sebagai root VPS:

```bash
install -d -o root -g root -m 0700 /etc/frameselect
install -o root -g root -m 0600 /dev/null /etc/frameselect-backup.env
sudoedit /etc/frameselect-backup.env
```

Isi hanya (token R2 di sini adalah token **backup** dari langkah 4.2, terbatas pada bucket
`frameselect-backups`, bukan token media):

```dotenv
BACKUP_AGE_RECIPIENT=age1GANTI_DENGAN_PUBLIC_RECIPIENT_ANDA
R2_BACKUP_BUCKET=frameselect-backups
R2_ENDPOINT=https://ACCOUNT_ID.r2.cloudflarestorage.com
BACKUP_R2_ACCESS_KEY_ID=GANTI_DENGAN_ACCESS_KEY_TOKEN_BACKUP
BACKUP_R2_SECRET_ACCESS_KEY=GANTI_DENGAN_SECRET_TOKEN_BACKUP
```

Jangan jalankan `install /dev/null` di atas bila file sudah ada. Transfer private identity melalui
saluran SSH ke direktori root privat, lalu `install -o root -g root -m 0600 /path/backup-age.key
/etc/frameselect/backup-age.key` (satu baris); hapus salinan transfer setelah verifikasi.
Jangan simpan identity di repo. Unit **tidak** memuat `.env.production` (Compose membacanya sendiri lewat `COMPOSE_ENV_FILES`), sehingga
kunci R2 media tidak masuk lingkungan proses backup. Unit memetakan `BACKUP_R2_ACCESS_KEY_ID`/
`BACKUP_R2_SECRET_ACCESS_KEY` ke `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`, serta memakai region `auto`.

## 9. Pasang timer dan buktikan restore

Sebagai root, dari `/opt/frameselect`:

```bash
install -o root -g root -m 0644 ops/systemd/frameselect-backup.service /etc/systemd/system/
install -o root -g root -m 0644 ops/systemd/frameselect-backup.timer /etc/systemd/system/
install -o root -g root -m 0644 ops/systemd/frameselect-restore-test.service /etc/systemd/system/
install -o root -g root -m 0644 ops/systemd/frameselect-restore-test.timer /etc/systemd/system/
systemctl daemon-reload
systemctl start frameselect-backup.service
systemctl status frameselect-backup.service --no-pager
journalctl -u frameselect-backup.service -n 30 --no-pager
systemctl start frameselect-restore-test.service
systemctl status frameselect-restore-test.service --no-pager
journalctl -u frameselect-restore-test.service -n 30 --no-pager
systemctl enable --now frameselect-backup.timer frameselect-restore-test.timer
systemctl list-timers 'frameselect-*' --all
```

Oneshot yang sukses biasanya kembali `inactive (dead)`; periksa `Result=success` dan exit status 0
(`systemctl show frameselect-backup.service -p Result -p ExecMainStatus`, ulang untuk restore).
Pastikan object `.dump.age` muncul di prefix `daily/` R2, dan log restore menyatakan database sementara
berhasil diperiksa. Timer restore mengunduh backup daily terbaru, memanggil `ops/restore-test.sh`
dengan file itu, dan menyuntikkan opsi identity melalui fungsi Bash `age` agar script lama tidak
meminta passphrase. Script membuat database uji terpisah dan menghapusnya; database produksi tidak ditimpa.
Backup menyimpan ACL (`pg_dump --no-owner`, tanpa `--no-acl`) dan tidak menulis dump plaintext ke disk
(`pg_dump | age`). Restore test menjalankan query tenant-scoped sebagai role `frameselect_app`
(`SET ROLE`, `app.tenant_id` diisi) pada database hasil restore dan **gagal** bila role itu tidak
punya hak baca, sehingga backup tanpa grant tidak lolos. Backup lama yang dibuat dengan `--no-acl`
tidak memuat grant: jalankan `ops/backup.sh` sekali lagi sebelum restore test, atau untuk
backup lama pakai `ops/restore-test.sh --apply-grants file.dump.age` (menerapkan `ops/grants.sql`
yang idempotent; juga langkah wajib setelah memulihkan backup lama ke database sungguhan).
Ini menguji restore dasar dan akses role aplikasi, belum merupakan latihan pemulihan total seluruh layanan.
Script backup/restore lama tidak memilih `.env.production` secara eksplisit, sehingga unit menetapkan
`COMPOSE_FILE` dan `COMPOSE_ENV_FILES` absolut. Gunakan unit di atas untuk pengujian manual juga.

Periksa log setelah jadwal pertama; pasang pemantauan kegagalan timer dan uji pemulihan dari salinan
offline secara berkala. Jangan menganggap keberadaan timer saja sebagai bukti backup berhasil.

## 10. Pemeriksaan sebelum menerima klien

1. Dari komputer Anda, buka `https://app.example.com/health/ready` (HTTP 200) dan
   `https://media.example.com/health` (HTTP 200). Untuk dependensi privat, panggil
   `/health/dependencies` dengan header `Authorization: Bearer HEALTH_TOKEN` dari monitoring aman.
2. Uji login admin, email nyata melalui domain Resend, dan Turnstile dari browser production.
3. Buat galeri uji berisi foto non-klien dari folder Drive, tunggu import, lalu buka link privat dan
   PIN dari browser lain. Pastikan thumb/grid/preview tampil melalui media subdomain dan URL tanpa
   cookie ditolak. Uji kuota pilihan, komentar, dan final submit; original tidak boleh dapat diunduh.
4. Tinjau UFW/provider firewall dan Compose: tidak ada port publik 80/443/3000/5432/6379 maupun Docker
   TCP socket. Ingat publish port Docker dapat melewati UFW; jangan menambah `ports:` sembarangan.
5. Catat commit release, lokasi secret/offline identity, hasil backup/restore, dan kontak recovery.
   Aktifkan UptimeRobot dan alert kapasitas sesuai [Observability](operations.md#observability).
   Untuk pembaruan selanjutnya, ikuti [release dan rollback](operations.md#release-dan-rollback).
