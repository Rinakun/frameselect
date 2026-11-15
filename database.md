# 📸 Frameselect — Skema Database Lengkap

**Dokumen:** Enterprise Database Design Specification
**Aplikasi:** Frameselect — Web-based Photo Selection Platform
**Arsitektur:** Multi-tenant SaaS
**Versi Dokumen:** 1.0

---

## 1. Ringkasan Eksekutif

**Frameselect** adalah aplikasi berbasis web yang memungkinkan **photographer** mengirimkan galeri foto hasil wisuda (yang tersimpan di **Google Drive**) kepada **client** melalui **link unik tanpa login**, diamankan dengan **PIN**. Client dapat **memilih foto** (dengan batas kuota) dan **memberikan komentar**. Sistem menyimpan **pilihan** dan **riwayat aktivitas** agar photographer dapat menindaklanjuti.

### Karakteristik Utama Sistem
- **Multi-tenant**: Mendukung banyak photographer dalam satu platform.
- **Akses client tanpa login**: Menggunakan **unique token + PIN**.
- **Sumber foto**: Google Drive (link per client), ditampilkan sebagai **WebP**.
- **Kapasitas galeri**: **100–300 foto** per link.
- **Kuota pilihan**: Dibatasi per galeri/sesi.
- **Audit trail**: Semua aktivitas client dicatat.

---

## 2. Aktor & Peran

| Aktor | Deskripsi | Autentikasi |
|---|---|---|
| **Platform Admin** | Mengelola tenant, photographer, dan konfigurasi platform | Login (email + password) |
| **Photographer** | Mengelola client, galeri, link GDrive, dan melihat hasil pilihan | Login (email + password) |
| **Client** | Memilih foto & memberi komentar | Link unik + PIN (tanpa login) |

---

## 3. Entity-Relationship Diagram

```mermaid
erDiagram
    TENANTS ||--o{ PHOTOGRAPHERS : "memiliki"
    TENANTS ||--o{ CLIENTS : "memiliki"
    TENANTS ||--o{ GALLERIES : "memiliki"
    TENANTS ||--o{ PLATFORM_ADMINS : "dikelola oleh"

    PHOTOGRAPHERS ||--o{ CLIENTS : "mengelola"
    PHOTOGRAPHERS ||--o{ GALLERIES : "membuat"
    PHOTOGRAPHERS ||--o{ ACTIVITY_LOGS : "mencatat"

    CLIENTS ||--o{ GALLERIES : "menerima"
    CLIENTS ||--o{ ACCESS_SESSIONS : "melakukan"

    GALLERIES ||--o{ PHOTOS : "berisi"
    GALLERIES ||--o{ SELECTIONS : "memiliki"
    GALLERIES ||--o{ ACCESS_SESSIONS : "diakses via"
    GALLERIES ||--o{ ACTIVITY_LOGS : "menghasilkan"

    PHOTOS ||--o{ SELECTIONS : "dipilih dalam"
    PHOTOS ||--o{ COMMENTS : "dikomentari"

    SELECTIONS ||--o{ COMMENTS : "memiliki"
    ACCESS_SESSIONS ||--o{ ACTIVITY_LOGS : "menghasilkan"

    TENANTS {
        uuid id PK
        string name
        string slug UK
        string plan
        boolean is_active
        timestamp created_at
        timestamp updated_at
    }

    PLATFORM_ADMINS {
        uuid id PK
        uuid tenant_id FK
        string email UK
        string password_hash
        string full_name
        string role
        boolean is_active
        timestamp last_login_at
        timestamp created_at
    }

    PHOTOGRAPHERS {
        uuid id PK
        uuid tenant_id FK
        string email UK
        string password_hash
        string full_name
        string studio_name
        string phone
        string gdrive_root_folder_id
        boolean is_active
        timestamp last_login_at
        timestamp created_at
        timestamp updated_at
    }

    CLIENTS {
        uuid id PK
        uuid tenant_id FK
        uuid photographer_id FK
        string name
        string email
        string phone
        string institution
        string notes
        timestamp created_at
        timestamp updated_at
    }

    GALLERIES {
        uuid id PK
        uuid tenant_id FK
        uuid photographer_id FK
        uuid client_id FK
        string title
        string description
        string gdrive_folder_url
        string gdrive_folder_id
        string access_token UK
        string pin_hash
        int pin_attempts
        int max_selections
        int total_photos
        string status
        timestamp expires_at
        timestamp published_at
        timestamp created_at
        timestamp updated_at
    }

    PHOTOS {
        uuid id PK
        uuid gallery_id FK
        string gdrive_file_id UK
        string file_name
        string webp_url
        string thumbnail_url
        int width
        int height
        bigint file_size
        int sort_order
        boolean is_available
        timestamp synced_at
        timestamp created_at
    }

    SELECTIONS {
        uuid id PK
        uuid gallery_id FK
        uuid photo_id FK
        uuid client_id FK
        string status
        string client_note
        timestamp selected_at
        timestamp updated_at
    }

    COMMENTS {
        uuid id PK
        uuid selection_id FK
        uuid photo_id FK
        uuid gallery_id FK
        string author_type
        uuid author_id
        text message
        timestamp created_at
    }

    ACCESS_SESSIONS {
        uuid id PK
        uuid gallery_id FK
        uuid client_id FK
        string session_token UK
        string ip_address
        string user_agent
        boolean is_verified
        timestamp verified_at
        timestamp expires_at
        timestamp created_at
    }

    ACTIVITY_LOGS {
        uuid id PK
        uuid tenant_id FK
        uuid gallery_id FK
        uuid client_id FK
        uuid photographer_id FK
        uuid session_id FK
        string action
        jsonb metadata
        string ip_address
        timestamp created_at
    }
```

---

## 4. Detail Tabel / Koleksi

### 4.1 `tenants`
Menyimpan data tenant (organisasi/photographer studio) untuk mendukung arsitektur **multi-tenant**.

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **name** | `VARCHAR(150)` | Nama tenant/organisasi |
| **slug** | `VARCHAR(100)` (UNIQUE) | Identifier unik untuk URL/subdomain |
| **plan** | `VARCHAR(50)` | Paket langganan: `free`, `pro`, `enterprise` |
| **is_active** | `BOOLEAN` | Status aktif tenant |
| **created_at** | `TIMESTAMP` | Waktu dibuat |
| **updated_at** | `TIMESTAMP` | Waktu diperbarui |

---

### 4.2 `platform_admins`
Admin platform yang mengelola tenant dan konfigurasi global.

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **tenant_id** | `UUID` (FK → tenants.id) | Tenant terkait (nullable untuk super admin) |
| **email** | `VARCHAR(150)` (UNIQUE) | Email login |
| **password_hash** | `VARCHAR(255)` | Hash password (bcrypt/argon2) |
| **full_name** | `VARCHAR(150)` | Nama lengkap |
| **role** | `VARCHAR(50)` | `super_admin`, `tenant_admin` |
| **is_active** | `BOOLEAN` | Status aktif |
| **last_login_at** | `TIMESTAMP` | Login terakhir |
| **created_at** | `TIMESTAMP` | Waktu dibuat |

---

### 4.3 `photographers`
Akun photographer yang mengelola client dan galeri.

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **tenant_id** | `UUID` (FK → tenants.id) | Tenant pemilik |
| **email** | `VARCHAR(150)` (UNIQUE) | Email login |
| **password_hash** | `VARCHAR(255)` | Hash password |
| **full_name** | `VARCHAR(150)` | Nama lengkap |
| **studio_name** | `VARCHAR(150)` | Nama studio (opsional) |
| **phone** | `VARCHAR(30)` | Nomor telepon |
| **gdrive_root_folder_id** | `VARCHAR(255)` | ID folder root Google Drive |
| **is_active** | `BOOLEAN` | Status aktif |
| **last_login_at** | `TIMESTAMP` | Login terakhir |
| **created_at** | `TIMESTAMP` | Waktu dibuat |
| **updated_at** | `TIMESTAMP` | Waktu diperbarui |

---

### 4.4 `clients`
Data client (pemesan jasa fotografi wisuda).

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **tenant_id** | `UUID` (FK → tenants.id) | Tenant terkait |
| **photographer_id** | `UUID` (FK → photographers.id) | Photographer pengelola |
| **name** | `VARCHAR(150)` | Nama client |
| **email** | `VARCHAR(150)` | Email client |
| **phone** | `VARCHAR(30)` | Nomor telepon/WhatsApp |
| **institution** | `VARCHAR(150)` | Universitas/sekolah |
| **notes** | `TEXT` | Catatan tambahan |
| **created_at** | `TIMESTAMP` | Waktu dibuat |
| **updated_at** | `TIMESTAMP` | Waktu diperbarui |

---

### 4.5 `galleries`
Inti sistem — menyimpan link GDrive, token akses, PIN, dan kuota pilihan.

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **tenant_id** | `UUID` (FK → tenants.id) | Tenant terkait |
| **photographer_id** | `UUID` (FK → photographers.id) | Photographer pembuat |
| **client_id** | `UUID` (FK → clients.id) | Client penerima |
| **title** | `VARCHAR(200)` | Judul galeri (mis. "Wisuda UI 2024") |
| **description** | `TEXT` | Deskripsi galeri |
| **gdrive_folder_url** | `TEXT` | URL folder Google Drive |
| **gdrive_folder_id** | `VARCHAR(255)` | ID folder GDrive (untuk API) |
| **access_token** | `VARCHAR(64)` (UNIQUE) | Token unik untuk URL akses client |
| **pin_hash** | `VARCHAR(255)` | Hash PIN (4–6 digit) |
| **pin_attempts** | `INTEGER` | Jumlah percobaan PIN gagal |
| **max_selections** | `INTEGER` | Batas maksimal foto yang bisa dipilih |
| **total_photos** | `INTEGER` | Jumlah foto tersinkron |
| **status** | `VARCHAR(30)` | `draft`, `published`, `locked`, `expired` |
| **expires_at** | `TIMESTAMP` | Batas waktu akses |
| **published_at** | `TIMESTAMP` | Waktu dipublikasikan |
| **created_at** | `TIMESTAMP` | Waktu dibuat |
| **updated_at** | `TIMESTAMP` | Waktu diperbarui |

**Index yang disarankan:**
- `UNIQUE (access_token)`
- `INDEX (photographer_id, status)`
- `INDEX (client_id)`

---

### 4.6 `photos`
Metadata foto yang disinkronkan dari Google Drive (versi WebP).

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **gallery_id** | `UUID` (FK → galleries.id) | Galeri induk |
| **gdrive_file_id** | `VARCHAR(255)` (UNIQUE) | ID file di Google Drive |
| **file_name** | `VARCHAR(255)` | Nama file asli |
| **webp_url** | `TEXT` | URL versi WebP (untuk display) |
| **thumbnail_url** | `TEXT` | URL thumbnail WebP |
| **width** | `INTEGER` | Lebar gambar (px) |
| **height** | `INTEGER` | Tinggi gambar (px) |
| **file_size** | `BIGINT` | Ukuran file (bytes) |
| **sort_order** | `INTEGER` | Urutan tampil |
| **is_available** | `BOOLEAN` | Status ketersediaan |
| **synced_at** | `TIMESTAMP` | Waktu sinkronisasi terakhir |
| **created_at** | `TIMESTAMP` | Waktu dibuat |

**Catatan performa:**
- Semua foto disimpan/ditampilkan dalam format **WebP** untuk mempercepat loading.
- Gunakan **lazy loading** + **pagination** (mis. 30–50 foto per halaman).
- Index: `INDEX (gallery_id, sort_order)`.

---

### 4.7 `selections`
Menyimpan pilihan foto oleh client beserta catatan.

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **gallery_id** | `UUID` (FK → galleries.id) | Galeri terkait |
| **photo_id** | `UUID` (FK → photos.id) | Foto yang dipilih |
| **client_id** | `UUID` (FK → clients.id) | Client pemilih |
| **status** | `VARCHAR(30)` | `selected`, `rejected`, `pending` |
| **client_note** | `TEXT` | Catatan singkat client |
| **selected_at** | `TIMESTAMP` | Waktu dipilih |
| **updated_at** | `TIMESTAMP` | Waktu diperbarui |

**Constraint penting:**
- `UNIQUE (gallery_id, photo_id)` — mencegah duplikasi pilihan.
- Validasi kuota: `COUNT(selections WHERE gallery_id = X AND status = 'selected') <= galleries.max_selections`.

---

### 4.8 `comments`
Komentar client terhadap foto/pilihan (mendukung kombinasi pilihan + komentar).

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **selection_id** | `UUID` (FK → selections.id) | Pilihan terkait |
| **photo_id** | `UUID` (FK → photos.id) | Foto terkait |
| **gallery_id** | `UUID` (FK → galleries.id) | Galeri terkait |
| **author_type** | `VARCHAR(20)` | `client` atau `photographer` |
| **author_id** | `UUID` | ID author (client/photographer) |
| **message** | `TEXT` | Isi komentar |
| **created_at** | `TIMESTAMP` | Waktu dibuat |

---

### 4.9 `access_sessions`
Sesi akses client (setelah verifikasi PIN) untuk keamanan & audit.

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **gallery_id** | `UUID` (FK → galleries.id) | Galeri yang diakses |
| **client_id** | `UUID` (FK → clients.id) | Client terkait |
| **session_token** | `VARCHAR(128)` (UNIQUE) | Token sesi (JWT/opaque) |
| **ip_address** | `VARCHAR(45)` | IP address (IPv4/IPv6) |
| **user_agent** | `TEXT` | Info browser/device |
| **is_verified** | `BOOLEAN` | Status verifikasi PIN |
| **verified_at** | `TIMESTAMP` | Waktu verifikasi |
| **expires_at** | `TIMESTAMP` | Waktu kedaluwarsa sesi |
| **created_at** | `TIMESTAMP` | Waktu dibuat |

---

### 4.10 `activity_logs`
Audit trail lengkap untuk photographer (riwayat aktivitas).

| Kolom | Tipe Data | Keterangan |
|---|---|---|
| **id** | `UUID` (PK) | Primary key |
| **tenant_id** | `UUID` (FK → tenants.id) | Tenant terkait |
| **gallery_id** | `UUID` (FK → galleries.id) | Galeri terkait |
| **client_id** | `UUID` (FK → clients.id) | Client terkait |
| **photographer_id** | `UUID` (FK → photographers.id) | Photographer terkait |
| **session_id** | `UUID` (FK → access_sessions.id) | Sesi terkait |
| **action** | `VARCHAR(50)` | `pin_verified`, `photo_selected`, `photo_deselected`, `comment_added`, `gallery_viewed`, `quota_reached` |
| **metadata** | `JSONB` | Data tambahan (photo_id, dsb.) |
| **ip_address** | `VARCHAR(45)` | IP address |
| **created_at** | `TIMESTAMP` | Waktu kejadian |

**Index:** `INDEX (gallery_id, created_at DESC)` untuk query riwayat cepat.

---

## 5. Relasi Antar Tabel (Ringkasan)

| Relasi | Kardinalitas | Deskripsi |
|---|---|---|
| `tenants` → `photographers` | 1 : N | Satu tenant punya banyak photographer |
| `tenants` → `clients` | 1 : N | Satu tenant punya banyak client |
| `photographers` → `clients` | 1 : N | Photographer mengelola banyak client |
| `photographers` → `galleries` | 1 : N | Photographer membuat banyak galeri |
| `clients` → `galleries` | 1 : N | Client bisa menerima banyak galeri |
| `galleries` → `photos` | 1 : N | Galeri berisi 100–300 foto |
| `galleries` → `selections` | 1 : N | Galeri punya banyak pilihan |
| `photos` → `selections` | 1 : N | Foto bisa dipilih (unik per galeri) |
| `selections` → `comments` | 1 : N | Pilihan bisa punya banyak komentar |
| `galleries` → `access_sessions` | 1 : N | Galeri diakses via banyak sesi |
| `galleries` → `activity_logs` | 1 : N | Semua aktivitas tercatat |

---

## 6. Aturan Bisnis & Validasi

- **Kuota pilihan**: Jumlah `selections` dengan status `selected` **tidak boleh melebihi** `galleries.max_selections`.
- **Keamanan PIN**: PIN disimpan sebagai **hash**; maksimal **5 percobaan** sebelum galeri dikunci sementara.
- **Token unik**: `access_token` di-generate acak (mis. 32 karakter) dan **tidak dapat ditebak**.
- **Format WebP**: Semua foto dikonversi ke WebP saat sinkronisasi untuk performa.
- **Multi-tenant isolation**: Setiap query **wajib** difilter berdasarkan `tenant_id`.
- **Audit trail**: Setiap aksi penting client dicatat di `activity_logs`.
- **Expiry**: Galeri otomatis `expired` setelah `expires_at` terlewati.

---

## 7. Rekomendasi Teknis

- **Database**: PostgreSQL 15+ (mendukung `UUID`, `JSONB`, dan indexing lanjutan).
- **Caching**: Redis untuk session token & rate limiting PIN.
- **Storage**: Google Drive API + konversi WebP via worker (mis. Sharp/ImageMagick).
- **Pagination**: Cursor-based pagination untuk galeri 100–300 foto.
- **Backup**: Snapshot harian + WAL archiving.
- **Keamanan**: HTTPS wajib, rate limiting, dan enkripsi token.

---

## 8. Penutup

Skema ini dirancang untuk mendukung kebutuhan **Frameselect** secara **enterprise-grade**: multi-tenant, aman (PIN + token), skalabel (WebP + pagination), serta memiliki **audit trail** lengkap. Struktur ini siap diimplementasikan pada PostgreSQL dengan penyesuaian minor sesuai stack teknologi yang dipilih.
