# Kebijakan Privasi — Frameselect

**Versi:** 1.0
**Tanggal Berlaku:** [Tanggal]
**Terakhir Diperbarui:** [Tanggal]

---

## 1. Pendahuluan

Selamat datang di **Frameselect** ("Aplikasi", "Kami"). Frameselect adalah aplikasi berbasis web yang memfasilitasi proses pemilihan foto hasil wisuda antara **Photographer** dan **Client** melalui integrasi tautan Google Drive.

Kebijakan Privasi ini menjelaskan bagaimana Kami mengumpulkan, menggunakan, menyimpan, melindungi, dan mengungkapkan informasi Anda ketika Anda menggunakan layanan Frameselect. Kebijakan ini berlaku bagi seluruh pengguna, termasuk **Client**, **Photographer**, dan **Admin Platform**.

Dengan mengakses atau menggunakan Frameselect, Anda menyetujui praktik yang dijelaskan dalam Kebijakan Privasi ini. Jika Anda tidak menyetujui ketentuan ini, mohon untuk tidak menggunakan Aplikasi.

---

## 2. Definisi

| Istilah | Definisi |
|---|---|
| **Aplikasi** | Platform web Frameselect beserta seluruh fitur dan layanannya. |
| **Client** | Pengguna akhir (misalnya wisudawan/keluarga) yang mengakses galeri foto untuk memilih foto. |
| **Photographer** | Pengguna yang mengunggah tautan Google Drive dan mengelola galeri foto untuk Client. |
| **Admin Platform** | Pengguna yang mengelola operasional platform dalam lingkungan multi-tenant. |
| **Galeri Foto** | Kumpulan foto yang tersimpan di Google Drive dan ditampilkan melalui Aplikasi. |
| **Data Pribadi** | Informasi yang dapat mengidentifikasi seseorang, baik secara langsung maupun tidak langsung. |
| **Tenant** | Entitas atau organisasi terpisah yang menggunakan Aplikasi dalam skema multi-tenant. |

---

## 3. Data yang Kami Kumpulkan

Kami mengumpulkan data dengan prinsip **minimalisasi data**, yaitu hanya mengumpulkan informasi yang diperlukan untuk menjalankan layanan.

### 3.1 Data dari Client

| Kategori Data | Contoh | Tujuan |
|---|---|---|
| **Identitas Akses** | PIN akses, tautan unik | Autentikasi tanpa login |
| **Data Pemilihan Foto** | ID foto, status pilih/tidak pilih | Menyimpan preferensi Client |
| **Komentar** | Catatan/komentar pada foto | Memberikan umpan balik kepada Photographer |
| **Data Teknis** | Alamat IP, jenis perangkat, browser, waktu akses | Keamanan dan analitik |

> **Catatan:** Client **tidak diwajibkan** membuat akun atau login. Akses diberikan melalui **tautan unik** yang diamankan dengan **PIN**.

### 3.2 Data dari Photographer

| Kategori Data | Contoh | Tujuan |
|---|---|---|
| **Data Akun** | Nama, email, nomor telepon | Identifikasi dan komunikasi |
| **Data Galeri** | Tautan Google Drive, jumlah foto | Pengelolaan galeri |
| **Riwayat Aktivitas** | Log unggah, perubahan galeri | Audit dan pemulihan data |

### 3.3 Data dari Admin Platform

| Kategori Data | Contoh | Tujuan |
|---|---|---|
| **Data Akun** | Nama, email, kredensial | Manajemen akses |
| **Data Tenant** | Nama tenant, konfigurasi | Pengelolaan multi-tenant |
| **Log Sistem** | Aktivitas administratif | Keamanan dan kepatuhan |

### 3.4 Data yang Tidak Kami Kumpulkan

- Kami **tidak** menyimpan file foto asli di server Kami. Foto tetap tersimpan di **Google Drive** milik Photographer.
- Kami **tidak** mengumpulkan data biometrik, data kesehatan, atau data sensitif lainnya.
- Kami **tidak** mengumpulkan data pembayaran dalam versi ini.

---

## 4. Cara Kami Menggunakan Data

Data yang dikumpulkan digunakan untuk:

- **Menyediakan Layanan** — Menampilkan galeri foto dan memfasilitasi pemilihan foto.
- **Autentikasi** — Memverifikasi akses Client melalui PIN dan tautan unik.
- **Penyimpanan Preferensi** — Merekam pilihan dan komentar Client agar dapat dilihat Photographer.
- **Riwayat Aktivitas** — Menyimpan riwayat pemilihan agar Photographer memiliki catatan yang akurat.
- **Keamanan** — Mendeteksi dan mencegah akses tidak sah.
- **Peningkatan Layanan** — Menganalisis performa dan kapasitas galeri (100–300 foto per tautan).
- **Komunikasi** — Menghubungi pengguna terkait pembaruan layanan.

---

## 5. Dasar Hukum Pemrosesan

Kami memproses Data Pribadi berdasarkan:

- **Persetujuan** — Anda menyetujui pemrosesan saat menggunakan Aplikasi.
- **Pelaksanaan Kontrak** — Pemrosesan diperlukan untuk menyediakan layanan.
- **Kepentingan Sah** — Untuk keamanan dan pencegahan penyalahgunaan.
- **Kepatuhan Hukum** — Untuk memenuhi kewajiban hukum yang berlaku.

---

## 6. Penyimpanan Data

### 6.1 Lokasi Penyimpanan

| Jenis Data | Lokasi Penyimpanan | Keterangan |
|---|---|---|
| **Foto Asli** | Google Drive Photographer | Tidak disalin ke server Kami |
| **Tampilan Foto** | Server Frameselect (format **WebP**) | Hanya versi terkompresi untuk tampilan web |
| **Data Pemilihan** | Basis data Frameselect | Disimpan untuk akses Photographer |
| **Riwayat Aktivitas** | Basis data Frameselect | Disimpan untuk audit |
| **Data Akun** | Basis data Frameselect | Terenkripsi |

### 6.2 Format Tampilan

Untuk efisiensi dan performa, foto ditampilkan dalam format **WebP** yang lebih ringan. Foto asli tetap berada di Google Drive dan tidak dimodifikasi.

### 6.3 Durasi Penyimpanan

| Jenis Data | Durasi Penyimpanan |
|---|---|
| Data Pemilihan & Komentar | Selama masa aktif proyek + **12 bulan** |
| Riwayat Aktivitas | **24 bulan** |
| Data Akun Photographer/Admin | Selama akun aktif |
| Log Teknis | **6 bulan** |

Setelah periode tersebut, data akan dihapus atau dianonimkan secara permanen.

---

## 7. Keamanan Data

Kami menerapkan langkah-langkah keamanan berikut:

- **Enkripsi** — Data sensitif dienkripsi saat transit (HTTPS/TLS) dan saat disimpan.
- **PIN Akses** — Galeri Client dilindungi PIN untuk mencegah akses tidak sah.
- **Tautan Unik** — Setiap Client mendapatkan tautan unik yang tidak dapat ditebak.
- **Kontrol Akses** — Hak akses dibatasi berdasarkan peran (Client, Photographer, Admin).
- **Isolasi Tenant** — Data antar-tenant dipisahkan secara ketat dalam skema multi-tenant.
- **Pemantauan** — Log aktivitas dipantau untuk mendeteksi anomali.

> Meskipun Kami berupaya maksimal, tidak ada metode transmisi atau penyimpanan yang 100% aman. Kami tidak dapat menjamin keamanan absolut.

---

## 8. Berbagi Data dengan Pihak Ketiga

Kami **tidak menjual** Data Pribadi Anda. Kami dapat membagikan data kepada:

| Pihak | Tujuan | Dasar |
|---|---|---|
| **Google Drive** | Penyimpanan dan pengambilan foto | Integrasi layanan |
| **Penyedia Hosting** | Infrastruktur server | Operasional |
| **Penyedia Analitik** | Analisis penggunaan | Peningkatan layanan |
| **Otoritas Hukum** | Kepatuhan hukum | Kewajiban hukum |

Semua pihak ketiga terikat perjanjian kerahasiaan dan hanya memproses data sesuai instruksi Kami.

---

## 9. Hak Pengguna

Anda memiliki hak-hak berikut terkait Data Pribadi Anda:

### 9.1 Hak Client

- **Hak Akses** — Melihat data pemilihan dan komentar yang tersimpan.
- **Hak Koreksi** — Memperbaiki pilihan atau komentar yang keliru.
- **Hak Penghapusan** — Meminta penghapusan data pemilihan setelah proyek selesai.
- **Hak Pembatasan** — Membatasi pemrosesan data tertentu.

### 9.2 Hak Photographer

- **Hak Akses** — Melihat data akun dan galeri yang dikelola.
- **Hak Koreksi** — Memperbarui informasi akun dan tautan galeri.
- **Hak Penghapusan** — Menghapus akun dan data terkait.
- **Hak Portabilitas** — Mengunduh data dalam format yang dapat dibaca mesin.

### 9.3 Hak Admin Platform

- **Hak Akses** — Melihat log sistem dan data tenant.
- **Hak Koreksi** — Memperbarui konfigurasi tenant.
- **Hak Penghapusan** — Menghapus data tenant sesuai kebijakan.

### 9.4 Cara Mengajukan Permintaan

Permintaan dapat diajukan melalui:

- **Email:** [email@frameselect.com]
- **Formulir:** [tautan formulir permintaan data]

Kami akan merespons dalam **30 hari kalender** sejak permintaan diterima.

---

## 10. Cookie dan Teknologi Pelacakan

Frameselect menggunakan cookie dan teknologi serupa untuk:

- **Sesi** — Menjaga status autentikasi Client.
- **Preferensi** — Mengingat pengaturan tampilan.
- **Analitik** — Memahami pola penggunaan.

Anda dapat mengelola cookie melalui pengaturan browser. Menonaktifkan cookie tertentu dapat memengaruhi fungsionalitas Aplikasi.

---

## 11. Privasi Anak

Frameselect tidak ditujukan untuk anak di bawah usia **13 tahun**. Kami tidak dengan sengaja mengumpulkan data dari anak-anak. Jika Kami mengetahui adanya data anak yang terkumpul, Kami akan menghapusnya segera.

---

## 12. Transfer Data Internasional

Data Anda dapat ditransfer dan diproses di luar negara tempat tinggal Anda. Kami memastikan transfer tersebut mematuhi hukum yang berlaku dan dilindungi oleh perjanjian yang sesuai.

---

## 13. Perubahan Kebijakan

Kami dapat memperbarui Kebijakan Privasi ini dari waktu ke waktu. Perubahan material akan diberitahukan melalui:

- **Email** kepada pengguna terdaftar.
- **Notifikasi** di dalam Aplikasi.
- **Pembaruan tanggal** di bagian atas dokumen ini.

Penggunaan berkelanjutan setelah perubahan berarti Anda menyetujui kebijakan yang diperbarui.

---

## 14. Kontak

Untuk pertanyaan, keluhan, atau permintaan terkait privasi, hubungi:

| Kanal | Detail |
|---|---|
| **Email** | [email@frameselect.com] |
| **Alamat** | [Alamat Kantor] |
| **Petugas Perlindungan Data** | [Nama DPO] |

---

## 15. Ringkasan Cepat

| Aspek | Ringkasan |
|---|---|
| **Data yang Dikumpulkan** | PIN, pilihan foto, komentar, data teknis |
| **Tujuan** | Menyediakan layanan pemilihan foto |
| **Penyimpanan Foto** | Google Drive (asli), server (WebP) |
| **Berbagi** | Tidak dijual; hanya dengan pihak ketiga terpercaya |
| **Hak Pengguna** | Akses, koreksi, penghapusan, portabilitas |
| **Keamanan** | Enkripsi, PIN, tautan unik, isolasi tenant |
| **Durasi** | 6–24 bulan tergantung jenis data |

---

*Dokumen ini merupakan draf dan perlu ditinjau oleh penasihat hukum sebelum dipublikasikan secara resmi.*
