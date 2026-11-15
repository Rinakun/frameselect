# Product Requirements Document (PRD)
## Frameselect — Aplikasi Pemilihan Foto Wisuda Berbasis Web

| Field | Detail |
|---|---|
| **Nama Produk** | Frameselect |
| **Versi Dokumen** | 1.0 |
| **Status** | Draft untuk Review |
| **Tanggal** | 2025 |
| **Pemilik Produk** | Product Management |
| **Klasifikasi** | Internal — Enterprise PRD |

---

## 1. Executive Summary

**Frameselect** adalah aplikasi berbasis web yang dirancang untuk mempermudah proses **pemilihan foto hasil wisuda** antara photographer dan client. Saat ini, proses pemilihan foto sering dilakukan secara manual melalui transfer file, chat, atau folder Google Drive yang tidak terstruktur, sehingga menyulitkan client dalam menandai pilihan dan menyulitkan photographer dalam melacak keputusan client.

Frameselect menyelesaikan masalah ini dengan pendekatan berikut:

- **Photographer** mengunggah **link Google Drive per client** melalui dashboard admin.
- **Client** mengakses galeri melalui **link unik tanpa login**, diamankan dengan **PIN**.
- Foto ditampilkan dalam **format WebP** untuk performa tampilan yang optimal.
- Client dapat **memilih foto** dan **memberikan komentar**, dengan **batas jumlah foto** yang dapat dipilih.
- Sistem **menyimpan data pilihan dan riwayat** agar photographer dapat meninjau keputusan client kapan saja.

Produk ini menyasar model **multi-tenant**, melayani tiga jenis pengguna: **Client**, **Photographer**, dan **Admin Platform**. Dengan kapasitas **100–300 foto per galeri**, Frameselect dirancang untuk menjadi solusi standar industri dalam kurasi foto wisuda.

---

## 2. Latar Belakang & Problem Statement

### 2.1 Masalah Utama

| Masalah | Dampak |
|---|---|
| Proses pemilihan foto tidak terstruktur (chat, folder Drive mentah) | Client bingung, photographer kesulitan melacak |
| Tidak ada batas jumlah pilihan | Client memilih terlalu banyak, memperlambat produksi |
| Tidak ada riwayat pilihan | Photographer lupa keputusan client |
| Galeri Drive berat dimuat | Pengalaman client buruk, terutama di mobile |
| Tidak ada kontrol akses | Foto dapat diakses pihak yang tidak berwenang |

### 2.2 Peluang

- Standarisasi alur pemilihan foto wisuda yang **cepat, aman, dan terukur**.
- Mengurangi komunikasi bolak-balik antara photographer dan client.
- Meningkatkan kepuasan client melalui pengalaman pemilihan yang modern.

---

## 3. Tujuan Produk (Goals & Objectives)

### 3.1 Tujuan Bisnis
- Menjadi platform standar pemilihan foto wisuda bagi photographer.
- Meningkatkan efisiensi operasional photographer hingga **≥ 50%**.
- Mendukung model **multi-tenant** untuk skala platform.

### 3.2 Tujuan Pengguna
- Client dapat memilih foto dengan **mudah, cepat, dan aman**.
- Photographer dapat **mengelola galeri dan memantau pilihan** dalam satu dashboard.
- Admin platform dapat **mengelola tenant dan pengguna** secara terpusat.

### 3.3 Non-Goals (Di Luar Cakupan)
- Editing foto atau retouching di dalam aplikasi.
- Pembayaran langsung di dalam aplikasi (fase awal).
- Aplikasi mobile native (fokus web responsif).

---

## 4. Target Users

### 4.1 Persona Pengguna

| Persona | Deskripsi | Kebutuhan Utama | Tingkat Teknis |
|---|---|---|---|
| **Client** | Wisudawan/keluarga yang memilih foto | Akses cepat via link + PIN, tampilan ringan, pilih & komentar | Rendah |
| **Photographer** | Fotografer wisuda yang mengelola galeri | Upload link Drive, atur batas pilih, lihat pilihan & riwayat | Menengah |
| **Admin Platform** | Pengelola platform multi-tenant | Kelola tenant, photographer, monitoring, konfigurasi | Tinggi |

### 4.2 User Journey Ringkas

**Client:**
1. Menerima link unik + PIN dari photographer.
2. Membuka link → memasukkan PIN.
3. Melihat galeri (WebP) → memilih foto → memberi komentar.
4. Menyimpan pilihan → menerima konfirmasi.

**Photographer:**
1. Login ke dashboard.
2. Membuat galeri client → mengunggah link Google Drive → mengatur PIN & batas pilih.
3. Membagikan link ke client.
4. Memantau pilihan & riwayat client.

**Admin Platform:**
1. Login ke panel admin.
2. Mengelola tenant, photographer, dan konfigurasi platform.

---

## 5. Functional Requirements

### 5.1 Modul Autentikasi & Akses

| ID | Requirement | Prioritas | Deskripsi |
|---|---|---|---|
| FR-AUTH-01 | Login Photographer | **Must** | Login via email & password |
| FR-AUTH-02 | Login Admin Platform | **Must** | Login via email & password dengan role admin |
| FR-AUTH-03 | Akses Client via Link Unik | **Must** | Client mengakses galeri via link unik tanpa login |
| FR-AUTH-04 | Proteksi PIN | **Must** | Galeri dilindungi PIN yang dibuat photographer |
| FR-AUTH-05 | Session Client | **Should** | Session client berlaku selama sesi pemilihan |
| FR-AUTH-06 | Reset PIN | **Should** | Photographer dapat mereset PIN galeri |

### 5.2 Modul Manajemen Galeri (Photographer)

| ID | Requirement | Prioritas | Deskripsi |
|---|---|---|---|
| FR-GAL-01 | Buat Galeri Client | **Must** | Photographer membuat galeri per client |
| FR-GAL-02 | Input Link Google Drive | **Must** | Photographer mengunggah link GDrive per client |
| FR-GAL-03 | Generate Link Unik | **Must** | Sistem membuat link unik untuk client |
| FR-GAL-04 | Set PIN | **Must** | Photographer menetapkan PIN galeri |
| FR-GAL-05 | Atur Batas Jumlah Pilih | **Must** | Photographer menentukan maksimum foto yang dapat dipilih |
| FR-GAL-06 | Edit/Hapus Galeri | **Should** | Photographer dapat mengubah atau menghapus galeri |
| FR-GAL-07 | Status Galeri | **Should** | Status: Draft, Aktif, Selesai |
| FR-GAL-08 | Bagikan Link | **Must** | Photographer dapat menyalin & membagikan link |

### 5.3 Modul Tampilan Galeri (Client)

| ID | Requirement | Prioritas | Deskripsi |
|---|---|---|---|
| FR-VIEW-01 | Ambil Foto dari GDrive | **Must** | Sistem mengambil foto dari link GDrive |
| FR-VIEW-02 | Konversi ke WebP | **Must** | Foto ditampilkan dalam format WebP |
| FR-VIEW-03 | Grid Galeri | **Must** | Tampilan grid responsif |
| FR-VIEW-04 | Preview Foto | **Must** | Klik foto untuk melihat versi besar |
| FR-VIEW-05 | Lazy Loading | **Should** | Foto dimuat bertahap untuk performa |
| FR-VIEW-06 | Pencarian/Filter | **Nice** | Filter berdasarkan status pilih |

### 5.4 Modul Pemilihan & Komentar (Client)

| ID | Requirement | Prioritas | Deskripsi |
|---|---|---|---|
| FR-SEL-01 | Pilih Foto | **Must** | Client menandai foto yang diinginkan |
| FR-SEL-02 | Batas Jumlah Pilih | **Must** | Sistem membatasi jumlah foto yang dapat dipilih |
| FR-SEL-03 | Indikator Batas | **Must** | Menampilkan sisa kuota pilih |
| FR-SEL-04 | Komentar per Foto | **Must** | Client dapat memberi komentar pada foto |
| FR-SEL-05 | Komentar Umum | **Should** | Client dapat memberi catatan umum |
| FR-SEL-06 | Simpan Pilihan | **Must** | Pilihan disimpan ke database |
| FR-SEL-07 | Konfirmasi Pilihan | **Should** | Konfirmasi sebelum submit final |
| FR-SEL-08 | Edit Pilihan | **Should** | Client dapat mengubah pilihan sebelum final |

### 5.5 Modul Riwayat & Monitoring (Photographer)

| ID | Requirement | Prioritas | Deskripsi |
|---|---|---|---|
| FR-HIS-01 | Lihat Pilihan Client | **Must** | Photographer melihat foto yang dipilih |
| FR-HIS-02 | Lihat Komentar | **Must** | Photographer melihat komentar client |
| FR-HIS-03 | Riwayat Aktivitas | **Must** | Log aktivitas client tersimpan |
| FR-HIS-04 | Export Pilihan | **Should** | Export daftar pilihan (CSV/PDF) |
| FR-HIS-05 | Notifikasi Pilihan | **Nice** | Notifikasi saat client menyelesaikan pilihan |

### 5.6 Modul Admin Platform (Multi-Tenant)

| ID | Requirement | Prioritas | Deskripsi |
|---|---|---|---|
| FR-ADM-01 | Kelola Tenant | **Must** | CRUD tenant |
| FR-ADM-02 | Kelola Photographer | **Must** | CRUD akun photographer |
| FR-ADM-03 | Monitoring Galeri | **Should** | Statistik galeri & aktivitas |
| FR-ADM-04 | Konfigurasi Platform | **Should** | Pengaturan global |
| FR-ADM-05 | Manajemen Role | **Must** | Role: Admin, Photographer, Client |

---

## 6. Non-Functional Requirements

### 6.1 Performa

| ID | Requirement | Target |
|---|---|---|
| NFR-PERF-01 | Waktu muat galeri awal | **≤ 3 detik** (100 foto) |
| NFR-PERF-02 | Waktu muat galeri besar | **≤ 5 detik** (300 foto) |
| NFR-PERF-03 | Format gambar | **WebP** |
| NFR-PERF-04 | Lazy loading | Wajib untuk galeri > 50 foto |
| NFR-PERF-05 | Responsivitas UI | **≤ 200 ms** per interaksi |

### 6.2 Skalabilitas & Kapasitas

| ID | Requirement | Target |
|---|---|---|
| NFR-SCL-01 | Foto per galeri | **100–300 foto** |
| NFR-SCL-02 | Concurrent users | **≥ 500** bersamaan |
| NFR-SCL-03 | Multi-tenant | Mendukung banyak tenant terisolasi |
| NFR-SCL-04 | Pertumbuhan galeri | Skalabel horizontal |

### 6.3 Keamanan

| ID | Requirement | Target |
|---|---|---|
| NFR-SEC-01 | Proteksi PIN | PIN ter-hash, rate limiting |
| NFR-SEC-02 | Link unik | Token acak, tidak dapat ditebak |
| NFR-SEC-03 | Enkripsi | HTTPS/TLS 1.2+ |
| NFR-SEC-04 | Isolasi tenant | Data tenant terpisah |
| NFR-SEC-05 | Audit log | Log akses & aktivitas |

### 6.4 Reliabilitas & Ketersediaan

| ID | Requirement | Target |
|---|---|---|
| NFR-REL-01 | Uptime | **≥ 99.5%** |
| NFR-REL-02 | Backup data | Harian |
| NFR-REL-03 | Recovery | RTO ≤ 4 jam, RPO ≤ 24 jam |

### 6.5 Usability & Kompatibilitas

| ID | Requirement | Target |
|---|---|---|
| NFR-USE-01 | Responsif | Mobile, tablet, desktop |
| NFR-USE-02 | Browser | Chrome, Safari, Firefox, Edge (2 versi terakhir) |
| NFR-USE-03 | Aksesibilitas | WCAG 2.1 Level AA (target) |
| NFR-USE-04 | Bahasa | Indonesia (utama), Inggris (opsional) |

### 6.6 Maintainability

| ID | Requirement | Target |
|---|---|---|
| NFR-MNT-01 | Modularitas | Arsitektur modular |
| NFR-MNT-02 | Dokumentasi | API & kode terdokumentasi |
| NFR-MNT-03 | Monitoring | Logging & alerting terpusat |

---

## 7. Arsitektur & Alur Sistem (Ringkas)

```
[Photographer] --(upload link GDrive + PIN + batas)--> [Dashboard]
                                                          |
                                                          v
[Client] --(link unik + PIN)--> [Web App] --(fetch & convert WebP)--> [Galeri]
                                     |
                                     v
                          [Pilih Foto + Komentar] --> [Database]
                                                          |
                                                          v
                                          [Photographer: Pilihan & Riwayat]
```

**Komponen Utama:**
- **Frontend Web** — galeri responsif, WebP rendering.
- **Backend API** — autentikasi, manajemen galeri, penyimpanan pilihan.
- **Integrasi Google Drive** — pengambilan foto dari link.
- **Database** — tenant, galeri, pilihan, komentar, riwayat.
- **Admin Panel** — manajemen multi-tenant.

---

## 8. Asumsi & Ketergantungan

### 8.1 Asumsi
- Photographer memiliki akses ke Google Drive dan dapat membagikan link.
- Client memiliki koneksi internet yang memadai.
- Foto di GDrive dapat diakses publik/terbatas sesuai izin link.

### 8.2 Ketergantungan
- **Google Drive API** untuk pengambilan foto.
- **Layanan konversi WebP** (server-side atau CDN).
- **Infrastruktur hosting** yang skalabel.

### 8.3 Risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Perubahan kebijakan Google Drive API | Tinggi | Abstraksi layer integrasi, fallback |
| Galeri besar lambat dimuat | Sedang | WebP + lazy loading + CDN |
| PIN bocor | Sedang | Rate limiting, reset PIN, audit log |
| Beban multi-tenant tinggi | Sedang | Isolasi & skalabilitas horizontal |

---

## 9. Success Metrics

### 9.1 Metrik Utama (KPI)

| Kategori | Metrik | Target |
|---|---|---|
| **Adopsi** | Jumlah photographer aktif | **≥ 100** dalam 6 bulan |
| **Adopsi** | Jumlah galeri dibuat | **≥ 1.000** dalam 6 bulan |
| **Engagement** | Tingkat penyelesaian pemilihan | **≥ 80%** |
| **Efisiensi** | Pengurangan waktu pemilihan | **≥ 50%** |
| **Kepuasan** | CSAT client | **≥ 4.5/5** |
| **Kepuasan** | NPS photographer | **≥ 50** |
| **Performa** | Waktu muat galeri | **≤ 3 detik** |
| **Reliabilitas** | Uptime | **≥ 99.5%** |
| **Retensi** | Retensi photographer (3 bulan) | **≥ 70%** |

### 9.2 Metrik Pendukung

- Rata-rata jumlah foto dipilih per galeri.
- Rata-rata waktu client menyelesaikan pemilihan.
- Tingkat penggunaan komentar per foto.
- Tingkat error akses (PIN salah, link invalid).

---

## 10. Roadmap & Fase Rilis

| Fase | Fokus | Fitur Utama |
|---|---|---|
| **Fase 1 (MVP)** | Core | Login, galeri, link unik + PIN, pilih foto, batas pilih, simpan pilihan |
| **Fase 2** | Enhancement | Komentar, riwayat, export, notifikasi |
| **Fase 3** | Scale | Multi-tenant penuh, admin panel, monitoring, optimasi performa |
| **Fase 4** | Advanced | Analitik, integrasi lanjutan, personalisasi |

---

## 11. Kriteria Penerimaan (Acceptance Criteria)

- Client dapat mengakses galeri via **link unik + PIN** tanpa login.
- Galeri menampilkan **100–300 foto** dalam **format WebP** dengan waktu muat **≤ 3–5 detik**.
- Client dapat **memilih foto** dengan **batas jumlah** yang ditentukan photographer.
- Client dapat **memberi komentar** pada foto.
- Pilihan dan komentar **tersimpan** dan dapat dilihat photographer.
- **Riwayat aktivitas** client tersimpan dan dapat ditelusuri.
- Admin platform dapat **mengelola tenant dan photographer**.
- Sistem memenuhi target **NFR** performa, keamanan, dan reliabilitas.

---

## 12. Glosarium

| Istilah | Definisi |
|---|---|
| **Galeri** | Kumpulan foto dari link Google Drive untuk satu client |
| **Link Unik** | URL khusus per client untuk mengakses galeri |
| **PIN** | Kode keamanan untuk mengakses galeri |
| **WebP** | Format gambar modern yang efisien |
| **Multi-Tenant** | Arsitektur yang melayani banyak organisasi dalam satu platform |
| **Tenant** | Entitas/organisasi pengguna platform |

---

*Dokumen ini bersifat living document dan akan diperbarui seiring perkembangan produk.*
