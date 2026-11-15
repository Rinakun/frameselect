# 📸 Frameselect — API Contracts & Endpoints Documentation

**Version:** 1.0.0
**Base URL:** `https://api.frameselect.app/v1`
**Document Status:** Enterprise Draft
**Last Updated:** 2024

---

## 1. Overview

**Frameselect** adalah aplikasi web berbasis multi-tenant untuk membantu proses pemilihan foto hasil wisuda. Photographer mengunggah link Google Drive per klien melalui dashboard admin, kemudian klien mengakses galeri melalui **link unik tanpa login** yang diamankan dengan **PIN**.

### 1.1 Aktor & Peran

| Aktor | Deskripsi | Autentikasi |
|---|---|---|
| **Client** | Pemilih foto (klien wisuda) | Link unik + PIN (tanpa login) |
| **Photographer** | Pengelola galeri & link GDrive | JWT (login) |
| **Admin Platform** | Pengelola multi-tenant | JWT (login) |

### 1.2 Prinsip Desain API

- **Stateless** — setiap request membawa kredensial (JWT / session PIN token).
- **Multi-tenant** — setiap request photographer/admin wajib menyertakan `X-Tenant-ID`.
- **Idempotent** untuk operasi `PUT`/`DELETE`.
- **Thumbnail-first** — gambar selalu disajikan dalam format **WebP**.
- **Batas pilihan** (`max_selections`) divalidasi di sisi server.

### 1.3 Konvensi Umum

| Item | Konvensi |
|---|---|
| Format | `application/json` (kecuali upload/stream gambar) |
| Tanggal | ISO 8601 (`2024-05-01T10:00:00Z`) |
| ID | UUID v4 |
| Pagination | `?page=1&per_page=20` |
| Error envelope | `{ "error": { "code", "message", "details" } }` |

### 1.4 Standard HTTP Status Codes

| Code | Meaning |
|---|---|
| **200** | OK |
| **201** | Created |
| **204** | No Content |
| **400** | Bad Request (validasi gagal) |
| **401** | Unauthorized (token/PIN salah) |
| **403** | Forbidden (limit tercapai / akses ditolak) |
| **404** | Not Found |
| **409** | Conflict (duplikat) |
| **422** | Unprocessable Entity |
| **429** | Too Many Requests (rate limit) |
| **500** | Internal Server Error |

### 1.5 Authentication Headers

```http
Authorization: Bearer <JWT_TOKEN>          # Photographer & Admin
X-Tenant-ID: <uuid>                        # Photographer & Admin
X-Client-Session: <pin_session_token>      # Client (setelah verifikasi PIN)
```

---

## 2. Ringkasan Endpoint Utama

| # | Method | Endpoint | Aktor | Deskripsi |
|---|---|---|---|---|
| 1 | `POST` | `/auth/login` | Photographer / Admin | Login dan peroleh JWT |
| 2 | `POST` | `/galleries` | Photographer | Buat galeri + link GDrive per klien |
| 3 | `POST` | `/public/galleries/{slug}/verify-pin` | Client | Verifikasi PIN, terima session token |
| 4 | `GET` | `/public/galleries/{slug}/photos` | Client | Ambil daftar foto (WebP) |
| 5 | `POST` | `/public/galleries/{slug}/selections` | Client | Tandai foto pilihan + komentar |
| 6 | `GET` | `/galleries/{gallery_id}/selections` | Photographer | Lihat rekap pilihan klien |
| 7 | `GET` | `/galleries/{gallery_id}/audit-logs` | Photographer | Riwayat aktivitas client |
| 8 | `DELETE` | `/galleries/{gallery_id}` | Admin Platform | Hapus galeri (multi-tenant control) |

---

## 3. Detail Endpoint

---

### 🔐 Endpoint 1 — `POST /auth/login`

**Deskripsi:** Autentikasi untuk **Photographer** dan **Admin Platform**. Mengembalikan JWT untuk mengakses endpoint privat.

**Akses:** Publik

**Request**

```http
POST /v1/auth/login
Content-Type: application/json

{
  "email": "andi@studio.com",
  "password": "S3cur3P@ss",
  "role": "photographer"
}
```

| Field | Tipe | Wajib | Keterangan |
|---|---|---|---|
| `email` | string | ✅ | Email terdaftar |
| `password` | string | ✅ | Password (min. 8 karakter, server-side hash) |
| `role` | enum | ✅ | `photographer` \| `admin` |

**Response — 200 OK**

```json
{
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "token_type": "Bearer",
    "expires_in": 3600,
    "user": {
      "id": "7b9e2c88-1a2b-4c3d-9e8f-000000000001",
      "name": "Andi Studio",
      "email": "andi@studio.com",
      "role": "photographer",
      "tenant_id": "a1b2c3d4-0000-0000-0000-000000000010"
    }
  }
}
```

**Response — 401 Unauthorized**

```json
{
  "error": {
    "code": "INVALID_CREDENTIALS",
    "message": "Email atau password salah.",
    "details": null
  }
}
```

**Response — 429 Too Many Requests**

```json
{
  "error": {
    "code": "RATE_LIMITED",
    "message": "Terlalu banyak percobaan login. Coba lagi dalam 60 detik.",
    "details": { "retry_after": 60 }
  }
}
```

| Status | Kondisi |
|---|---|
| **200** | Login berhasil |
| **400** | Payload tidak valid |
| **401** | Kredensial salah |
| **429** | Rate limit terlampaui (5x/menit) |

---

### 🗂️ Endpoint 2 — `POST /galleries`

**Deskripsi:** Photographer membuat galeri baru per klien, mengisi **link Google Drive**, **PIN akses**, dan **batas maksimal pilihan foto**.

**Akses:** Photographer (JWT)

**Request**

```http
POST /v1/galleries
Authorization: Bearer <JWT_TOKEN>
X-Tenant-ID: a1b2c3d4-0000-0000-0000-000000000010
Content-Type: application/json

{
  "client_name": "Rina Wijaya",
  "client_email": "rina@mail.com",
  "graduation_date": "2024-05-20",
  "gdrive_folder_url": "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz",
  "pin": "482913",
  "max_selections": 25,
  "expires_at": "2024-06-30T23:59:59Z",
  "notes": "Sesi foto wisuda UI 2024"
}
```

| Field | Tipe | Wajib | Validasi |
|---|---|---|---|
| `client_name` | string | ✅ | 2–120 karakter |
| `client_email` | string | ❌ | Format email valid |
| `graduation_date` | string (date) | ✅ | `YYYY-MM-DD` |
| `gdrive_folder_url` | string (url) | ✅ | Harus domain `drive.google.com` |
| `pin` | string | ✅ | **6 digit numerik** |
| `max_selections` | integer | ✅ | 1–500 |
| `expires_at` | string (datetime) | ❌ | ISO 8601, > now |
| `notes` | string | ❌ | Maks 500 karakter |

**Response — 201 Created**

```json
{
  "data": {
    "id": "f3e2d1c0-1111-2222-3333-444455556666",
    "slug": "rina-wijaya-x8k2p",
    "client_name": "Rina Wijaya",
    "client_email": "rina@mail.com",
    "graduation_date": "2024-05-20",
    "gdrive_folder_url": "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz",
    "max_selections": 25,
    "current_selections": 0,
    "status": "active",
    "public_url": "https://frameselect.app/g/rina-wijaya-x8k2p",
    "pin_enabled": true,
    "expires_at": "2024-06-30T23:59:59Z",
    "photos_synced": 0,
    "created_at": "2024-05-01T10:00:00Z"
  }
}
```

**Response — 422 Unprocessable Entity**

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Data tidak valid.",
    "details": [
      { "field": "pin", "issue": "PIN harus 6 digit numerik" },
      { "field": "gdrive_folder_url", "issue": "URL Google Drive tidak valid" }
    ]
  }
}
```

| Status | Kondisi |
|---|---|
| **201** | Galeri berhasil dibuat |
| **400** | Payload rusak |
| **401** | Token tidak valid |
| **403** | Tenant mismatch |
| **422** | Validasi gagal |

---

### 🔑 Endpoint 3 — `POST /public/galleries/{slug}/verify-pin`

**Deskripsi:** Klien membuka link unik galeri, lalu memverifikasi **PIN** untuk memperoleh **session token** (tanpa login). Session token berlaku 2 jam.

**Akses:** Publik (via link unik)

**Request**

```http
POST /v1/public/galleries/rina-wijaya-x8k2p/verify-pin
Content-Type: application/json

{
  "pin": "482913"
}
```

**Response — 200 OK**

```json
{
  "data": {
    "session_token": "clt_9f8e7d6c5b4a...",
    "expires_in": 7200,
    "gallery": {
      "slug": "rina-wijaya-x8k2p",
      "client_name": "Rina Wijaya",
      "graduation_date": "2024-05-20",
      "max_selections": 25,
      "current_selections": 3,
      "total_photos": 214
    }
  }
}
```

**Response — 401 Unauthorized**

```json
{
  "error": {
    "code": "INVALID_PIN",
    "message": "PIN salah. Sisa percobaan: 2.",
    "details": { "remaining_attempts": 2 }
  }
}
```

**Response — 403 Forbidden**

```json
{
  "error": {
    "code": "PIN_LOCKED",
    "message": "Akun terkunci karena 5 kali PIN salah. Hubungi photographer.",
    "details": { "locked_until": "2024-05-01T10:15:00Z" }
  }
}
```

| Status | Kondisi |
|---|---|
| **200** | PIN benar |
| **401** | PIN salah (maks 5 percobaan) |
| **403** | Galeri kedaluwarsa / terkunci |
| **404** | Slug tidak ditemukan |
| **429** | Rate limit (10x/menit per IP) |

---

### 🖼️ Endpoint 4 — `GET /public/galleries/{slug}/photos`

**Deskripsi:** Mengambil daftar foto galeri untuk ditampilkan di web. **Semua gambar disajikan dalam format WebP** dengan multiple resolusi (thumbnail + preview). Mendukung paginasi untuk galeri 100–300 foto.

**Akses:** Client (session token)

**Request**

```http
GET /v1/public/galleries/rina-wijaya-x8k2p/photos?page=1&per_page=50&sort=name_asc
X-Client-Session: clt_9f8e7d6c5b4a...
```

| Query Param | Default | Keterangan |
|---|---|---|
| `page` | `1` | Halaman |
| `per_page` | `50` | Maks **100** |
| `sort` | `name_asc` | `name_asc` \| `name_desc` \| `captured_at_asc` |
| `filter` | `all` | `all` \| `selected` \| `unselected` |

**Response — 200 OK**

```json
{
  "data": {
    "gallery": {
      "slug": "rina-wijaya-x8k2p",
      "max_selections": 25,
      "current_selections": 3
    },
    "photos": [
      {
        "id": "ph_0001",
        "file_name": "DSC_0001.jpg",
        "captured_at": "2024-05-20T09:12:00Z",
        "width": 1920,
        "height": 1280,
        "is_selected": true,
        "comment": "Suka ekspresi di foto ini!",
        "urls": {
          "thumbnail_webp": "https://cdn.frameselect.app/t/rina-x8k2p/ph_0001_320.webp",
          "preview_webp": "https://cdn.frameselect.app/p/rina-x8k2p/ph_0001_1024.webp",
          "original": null
        }
      },
      {
        "id": "ph_0002",
        "file_name": "DSC_0002.jpg",
        "captured_at": "2024-05-20T09:13:00Z",
        "width": 1920,
        "height": 1280,
        "is_selected": false,
        "comment": null,
        "urls": {
          "thumbnail_webp": "https://cdn.frameselect.app/t/rina-x8k2p/ph_0002_320.webp",
          "preview_webp": "https://cdn.frameselect.app/p/rina-x8k2p/ph_0002_1024.webp",
          "original": null
        }
      }
    ]
  },
  "meta": {
    "page": 1,
    "per_page": 50,
    "total": 214,
    "total_pages": 5
  }
}
```

> **Catatan:** Kolom `original` bernilai `null` di sisi client untuk menghemat bandwidth; URL asli hanya tersedia untuk photographer.

| Status | Kondisi |
|---|---|
| **200** | Sukses |
| **401** | Session token tidak valid / kedaluwarsa |
| **403** | PIN belum diverifikasi |
| **404** | Galeri tidak ditemukan |

---

### ✅ Endpoint 5 — `POST /public/galleries/{slug}/selections`

**Deskripsi:** Klien **menandai foto pilihan** sekaligus mengirim **komentar**. Server memvalidasi **batas `max_selections`** secara atomik. Mendukung operasi *bulk* (pilih beberapa foto sekaligus).

**Akses:** Client (session token)

**Request**

```http
POST /v1/public/galleries/rina-wijaya-x8k2p/selections
X-Client-Session: clt_9f8e7d6c5b4a...
Content-Type: application/json

{
  "selections": [
    { "photo_id": "ph_0001", "selected": true,  "comment": "Suka ekspresi di foto ini!" },
    { "photo_id": "ph_0002", "selected": true,  "comment": null },
    { "photo_id": "ph_0005", "selected": false, "comment": "Ganti ke foto lain" }
  ]
}
```

| Field | Tipe | Wajib | Keterangan |
|---|---|---|---|
| `selections[]` | array | ✅ | Maks 100 item per request |
| `selections[].photo_id` | string | ✅ | ID foto dalam galeri |
| `selections[].selected` | boolean | ✅ | `true` = pilih, `false` = batalkan |
| `selections[].comment` | string | ❌ | Maks 300 karakter |

**Response — 200 OK**

```json
{
  "data": {
    "gallery_slug": "rina-wijaya-x8k2p",
    "max_selections": 25,
    "current_selections": 5,
    "remaining_slots": 20,
    "results": [
      { "photo_id": "ph_0001", "status": "selected",   "comment": "Suka ekspresi di foto ini!" },
      { "photo_id": "ph_0002", "status": "selected",   "comment": null },
      { "photo_id": "ph_0005", "status": "deselected", "comment": "Ganti ke foto lain" }
    ],
    "updated_at": "2024-05-01T10:22:35Z"
  }
}
```

**Response — 403 Forbidden (limit tercapai)**

```json
{
  "error": {
    "code": "SELECTION_LIMIT_EXCEEDED",
    "message": "Batas pilihan foto tercapai. Maksimal 25 foto.",
    "details": {
      "max_selections": 25,
      "current_selections": 25,
      "requested_addition": 2,
      "remaining_slots": 0
    }
  }
}
```

| Status | Kondisi |
|---|---|
| **200** | Berhasil disimpan |
| **400** | Payload rusak |
| **401** | Session tidak valid |
| **403** | Limit pilihan tercapai |
| **404** | Foto/galeri tidak ditemukan |
| **409** | Duplikat komentar (opsional) |
| **422** | Validasi field gagal |

---

### 📋 Endpoint 6 — `GET /galleries/{gallery_id}/selections`

**Deskripsi:** Photographer melihat **rekap pilihan dan komentar klien**. Data disimpan permanen (riwayat) sehingga photographer tidak lupa.

**Akses:** Photographer (JWT)

**Request**

```http
GET /v1/galleries/f3e2d1c0-1111-2222-3333-444455556666/selections?page=1&per_page=50
Authorization: Bearer <JWT_TOKEN>
X-Tenant-ID: a1b2c3d4-0000-0000-0000-000000000010
```

**Response — 200 OK**

```json
{
  "data": {
    "gallery_id": "f3e2d1c0-1111-2222-3333-444455556666",
    "client_name": "Rina Wijaya",
    "max_selections": 25,
    "total_selected": 5,
    "last_activity_at": "2024-05-01T10:22:35Z",
    "selections": [
      {
        "photo_id": "ph_0001",
        "file_name": "DSC_0001.jpg",
        "comment": "Suka ekspresi di foto ini!",
        "selected_at": "2024-05-01T10:15:00Z",
        "preview_webp": "https://cdn.frameselect.app/p/rina-x8k2p/ph_0001_1024.webp",
        "original_url": "https://drive.google.com/uc?id=1AbCd..."
      }
    ]
  },
  "meta": { "page": 1, "per_page": 50, "total": 5, "total_pages": 1 }
}
```

| Status | Kondisi |
|---|---|
| **200** | Sukses |
| **401** | Token tidak valid |
| **403** | Tenant mismatch |
| **404** | Galeri tidak ditemukan |

---

### 🕓 Endpoint 7 — `GET /galleries/{gallery_id}/audit-logs`

**Deskripsi:** Riwayat aktivitas client (kapan mengakses, memilih, mengubah) — dipakai photographer untuk **audit & troubleshooting**.

**Akses:** Photographer (JWT)

**Request**

```http
GET /v1/galleries/f3e2d1c0-1111-2222-3333-444455556666/audit-logs?from=2024-05-01&to=2024-05-31
Authorization: Bearer <JWT_TOKEN>
X-Tenant-ID: a1b2c3d4-0000-0000-0000-000000000010
```

**Response — 200 OK**

```json
{
  "data": {
    "gallery_id": "f3e2d1c0-1111-2222-3333-444455556666",
    "logs": [
      { "timestamp": "2024-05-01T10:10:00Z", "action": "GALLERY_OPENED",       "actor": "client", "ip": "103.21.x.x" },
      { "timestamp": "2024-05-01T10:12:00Z", "action": "PIN_VERIFIED",          "actor": "client", "ip": "103.21.x.x" },
      { "timestamp": "2024-05-01T10:15:00Z", "action": "PHOTO_SELECTED",        "actor": "client", "metadata": { "photo_id": "ph_0001" } },
      { "timestamp": "2024-05-01T10:22:35Z", "action": "SELECTION_UPDATED",     "actor": "client", "metadata": { "photo_id": "ph_0005", "selected": false } }
    ]
  },
  "meta": { "page": 1, "per_page": 50, "total": 4, "total_pages": 1 }
}
```

| Status | Kondisi |
|---|---|
| **200** | Sukses |
| **401** | Token tidak valid |
| **404** | Galeri tidak ditemukan |

---

### 🛡️ Endpoint 8 — `DELETE /galleries/{gallery_id}`

**Deskripsi:** Admin Platform menghapus galeri lintas tenant (mis. pelanggaran kebijakan) — soft delete dengan alasan wajib.

**Akses:** Admin Platform (JWT)

**Request**

```http
DELETE /v1/galleries/f3e2d1c0-1111-2222-3333-444455556666
Authorization: Bearer <ADMIN_JWT>
X-Tenant-ID: a1b2c3d4-0000-0000-0000-000000000010
Content-Type: application/json

{
  "reason": "Pelanggaran kebijakan konten",
  "hard_delete": false
}
```

**Response — 200 OK**

```json
{
  "data": {
    "gallery_id": "f3e2d1c0-1111-2222-3333-444455556666",
    "status": "deleted",
    "hard_delete": false,
    "deleted_at": "2024-05-02T08:00:00Z",
    "deleted_by": "admin-uid-001",
    "restorable": true
  }
}
```

**Response — 403 Forbidden**

```json
{
  "error": {
    "code": "INSUFFICIENT_PRIVILEGES",
    "message": "Hanya Admin Platform yang dapat menghapus lintas tenant.",
    "details": { "required_role": "admin" }
  }
}
```

| Status | Kondisi |
|---|---|
| **200** | Berhasil dihapus (soft delete) |
| **401** | Token tidak valid |
| **403** | Bukan admin / tenant mismatch |
| **404** | Galeri tidak ditemukan |
| **409** | Galeri sudah dihapus |

---

## 4. Error Envelope (Konsisten)

Semua error menggunakan struktur seragam:

```json
{
  "error": {
    "code": "STRING_CODE",
    "message": "Human readable message (Bahasa Indonesia).",
    "details": { "field": "issue" }
  }
}
```

| `code` Umum | HTTP | Keterangan |
|---|---|---|
| `VALIDATION_ERROR` | 422 | Field tidak valid |
| `INVALID_CREDENTIALS` | 401 | Login gagal |
| `INVALID_PIN` | 401 | PIN salah |
| `PIN_LOCKED` | 403 | Terkunci 5x salah |
| `SESSION_EXPIRED` | 401 | Session token kedaluwarsa |
| `SELECTION_LIMIT_EXCEEDED` | 403 | Batas pilihan tercapai |
| `TENANT_MISMATCH` | 403 | Lintas tenant dilarang |
| `RATE_LIMITED` | 429 | Terlalu banyak request |
| `NOT_FOUND` | 404 | Resource tidak ada |

---

## 5. Rate Limits

| Endpoint | Limit |
|---|---|
| `POST /auth/login` | **5 req/menit/IP** |
| `POST /.../verify-pin` | **10 req/menit/IP** |
| `GET /.../photos` | **120 req/menit/session** |
| `POST /.../selections` | **30 req/menit/session** |
| Endpoint privat (JWT) | **300 req/menit/tenant** |

---

## 6. Catatan Implementasi

- **WebP Only** — penyajian foto ke client menggunakan format WebP (`thumbnail_webp` 320px, `preview_webp` 1024px) untuk mempercepat galeri 100–300 foto. Konversi dilakukan once-time saat sinkronisasi GDrive.
- **Sync GDrive** — proses sinkron folder GDrive bersifat asynchronous; endpoint sync terpisah disarankan (mis. `POST /galleries/{id}/sync`) dan dapat dijalankan via webhook.
- **Atomik Limit** — validasi `max_selections` dilakukan dengan transaksi database (`SELECT ... FOR UPDATE`) untuk mencegah race condition multi-tab.
- **Idempotensi** — `POST /.../selections` bersifat idempotent terhadap `photo_id` + `selected` yang sama.
- **Audit & Riwayat** — semua aksi client disimpan di tabel `audit_logs` (append-only) untuk kebutuhan photographer.
- **Keamanan PIN** — PIN disimpan sebagai hash (bcrypt) dan dikirim hanya lewat HTTPS. Session token bersifat `HttpOnly`-compatible & benar-benar stateless (signed JWT).

---

**End of Document** — Frameselect API Contract v1.0.0 · © 2024 Frameselect
