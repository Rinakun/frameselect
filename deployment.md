# 📸 Frameselect — Panduan Deployment & CI/CD

**Dokumen Teknis Enterprise**
**Versi:** 1.0
**Terakhir Diperbarui:** 2024
**Klasifikasi:** Internal — Engineering & DevOps

---

## 1. Ringkasan Eksekutif

**Frameselect** adalah aplikasi web multi-tenant untuk pemilihan foto wisuda. Photographer mengunggah link Google Drive per klien melalui dashboard admin, klien mengakses galeri via **link unik + PIN** (tanpa login), lalu memilih foto dengan kombinasi **pilihan + komentar** (dibatasi jumlahnya). Sistem menyimpan pilihan dan riwayat untuk kebutuhan photographer.

Dokumen ini mencakup:
- Arsitektur deployment (Cloud, Vercel, Docker)
- Konfigurasi environment & secrets
- Pipeline CI/CD (GitHub Actions)
- Strategi scaling, caching, dan observability

---

## 2. Arsitektur Aplikasi (High-Level)

| Layer | Teknologi Rekomendasi | Catatan |
|---|---|---|
| **Frontend** | Next.js 14 (App Router) | SSR/ISR untuk galeri, WebP rendering |
| **Backend API** | Next.js API Routes / Node.js (Fastify) | REST + tRPC opsional |
| **Database** | PostgreSQL (Supabase / Neon / RDS) | Multi-tenant dengan `tenant_id` |
| **Cache** | Redis (Upstash / ElastiCache) | Cache metadata galeri & PIN session |
| **Object Storage** | S3 / R2 / GCS | Thumbnail WebP hasil konversi |
| **Image Processing** | Sharp / Cloudinary / imgproxy | Konversi ke WebP, resize |
| **Auth Admin** | NextAuth / Clerk | Photographer & Admin Platform |
| **Client Access** | Signed URL + PIN | Tanpa login, token unik per galeri |
| **Queue** | BullMQ / SQS | Konversi gambar async |

### 2.1 Alur Data Utama

```
Photographer → Dashboard → Input GDrive Link + PIN
                              ↓
                    Backend simpan metadata (DB)
                              ↓
                    Worker fetch & konversi → WebP
                              ↓
                    Simpan thumbnail ke Object Storage
                              ↓
Client → Link Unik + PIN → Galeri WebP → Pilih + Komentar
                              ↓
                    Simpan pilihan & riwayat (DB)
                              ↓
                    Photographer lihat hasil pilihan
```

---

## 3. Prasyarat Deployment

- **Node.js** ≥ 20 LTS
- **pnpm** ≥ 9 (atau npm/yarn)
- **Docker** ≥ 24 & **Docker Compose** ≥ 2.20
- **PostgreSQL** ≥ 15
- **Redis** ≥ 7
- Akun: **Vercel**, **GitHub**, **Cloud Provider** (AWS/GCP/Azure), **Google Cloud Console** (Drive API)

---

## 4. Konfigurasi Environment

### 4.1 Variabel Environment

| Variabel | Deskripsi | Wajib | Contoh |
|---|---|---|---|
| `NODE_ENV` | Mode runtime | ✅ | `production` |
| `DATABASE_URL` | Koneksi PostgreSQL | ✅ | `postgres://user:pass@host:5432/frameselect` |
| `REDIS_URL` | Koneksi Redis | ✅ | `redis://default:pass@host:6379` |
| `NEXTAUTH_SECRET` | Secret NextAuth | ✅ | `openssl rand -base64 32` |
| `NEXTAUTH_URL` | Base URL app | ✅ | `https://frameselect.app` |
| `GOOGLE_CLIENT_ID` | OAuth Google | ✅ | `xxx.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | OAuth Google | ✅ | `GOCSPX-xxxx` |
| `GOOGLE_DRIVE_API_KEY` | Drive API | ✅ | `AIza...` |
| `S3_ENDPOINT` | Endpoint object storage | ✅ | `https://s3.amazonaws.com` |
| `S3_BUCKET` | Nama bucket | ✅ | `frameselect-assets` |
| `S3_ACCESS_KEY` | Access key | ✅ | `AKIA...` |
| `S3_SECRET_KEY` | Secret key | ✅ | `xxxx` |
| `IMAGE_MAX_WIDTH` | Lebar maksimum WebP | ⚙️ | `1920` |
| `IMAGE_QUALITY` | Kualitas WebP | ⚙️ | `80` |
| `MAX_PHOTOS_PER_CLIENT` | Batas pilih foto | ⚙️ | `50` |
| `PIN_HASH_ROUNDS` | Bcrypt rounds | ⚙️ | `12` |
| `SENTRY_DSN` | Monitoring | ⚙️ | `https://...` |

### 4.2 Contoh `.env.example`

```env
NODE_ENV=production
DATABASE_URL=postgres://user:pass@localhost:5432/frameselect
REDIS_URL=redis://localhost:6379
NEXTAUTH_SECRET=change-me
NEXTAUTH_URL=http://localhost:3000
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_DRIVE_API_KEY=
S3_ENDPOINT=
S3_BUCKET=frameselect-assets
S3_ACCESS_KEY=
S3_SECRET_KEY=
IMAGE_MAX_WIDTH=1920
IMAGE_QUALITY=80
MAX_PHOTOS_PER_CLIENT=50
PIN_HASH_ROUNDS=12
SENTRY_DSN=
```

---

## 5. Opsi Deployment

### 5.1 Perbandingan Opsi

| Aspek | **Vercel** | **Cloud (AWS/GCP)** | **Docker (VPS/K8s)** |
|---|---|---|---|
| Setup | Sangat cepat | Kompleks | Sedang |
| Scaling | Otomatis | Manual/Auto | Manual/Auto |
| Biaya awal | Rendah | Sedang | Rendah |
| Kontrol | Terbatas | Penuh | Penuh |
| Cocok untuk | MVP → Produksi | Enterprise | On-premise / Hybrid |
| Image processing | Perlu worker eksternal | Native (Lambda/Cloud Run) | Native (container) |

---

### 5.2 Deployment ke Vercel

**Langkah:**

1. Push repo ke GitHub.
2. Import project di [vercel.com](https://vercel.com).
3. Set **Environment Variables** (lihat §4.1) di *Project Settings → Environment Variables*.
4. Konfigurasi `vercel.json` untuk region & cron.

**`vercel.json`:**

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "nextjs",
  "regions": ["sin1"],
  "crons": [
    {
      "path": "/api/cron/sync-drive",
      "schedule": "*/15 * * * *"
    },
    {
      "path": "/api/cron/cleanup-sessions",
      "schedule": "0 3 * * *"
    }
  ],
  "headers": [
    {
      "source": "/api/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "no-store" }
      ]
    },
    {
      "source": "/_next/image(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    }
  ]
}
```

> **Catatan:** Vercel tidak menjalankan worker background. Gunakan **Vercel Cron** + **Upstash QStash** atau worker terpisah (Railway/Fly.io) untuk konversi WebP.

---

### 5.3 Deployment ke Cloud (AWS — Referensi)

| Komponen | Layanan AWS |
|---|---|
| Frontend/API | **AWS Amplify** / **ECS Fargate** |
| Database | **RDS PostgreSQL** |
| Cache | **ElastiCache Redis** |
| Storage | **S3** |
| Image Worker | **Lambda** (Sharp layer) / **ECS Task** |
| Queue | **SQS** |
| CDN | **CloudFront** |
| Secrets | **Secrets Manager** |
| Monitoring | **CloudWatch** + **Sentry** |

**Alur:**
1. Build image → push ke **ECR**.
2. Deploy ke **ECS Fargate** via task definition.
3. **ALB** → target group → service.
4. **CloudFront** di depan ALB untuk cache WebP.
5. **Lambda** trigger dari SQS untuk konversi gambar.

---

### 5.4 Deployment dengan Docker

#### 5.4.1 `Dockerfile` (Multi-stage, Production-Ready)

```dockerfile
# ---------- Stage 1: Dependencies ----------
FROM node:20-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile

# ---------- Stage 2: Builder ----------
FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && pnpm build

# ---------- Stage 3: Runner ----------
FROM node:20-alpine AS runner
WORKDIR /app
RUN apk add --no-cache vips-dev curl \
    && addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -f http://localhost:3000/api/health || exit 1

CMD ["node", "server.js"]
```

> **Tips:** Aktifkan `output: 'standalone'` di `next.config.js` agar image lebih kecil.

#### 5.4.2 `docker-compose.yml` (Lokal / Staging)

```yaml
version: "3.9"

services:
  app:
    build:
      context: .
      dockerfile: Dockerfile
    image: frameselect/app:latest
    restart: unless-stopped
    ports:
      - "3000:3000"
    env_file:
      - .env.production
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_healthy
    networks:
      - frameselect

  worker:
    build:
      context: .
      dockerfile: Dockerfile.worker
    image: frameselect/worker:latest
    restart: unless-stopped
    env_file:
      - .env.production
    depends_on:
      - redis
      - db
    networks:
      - frameselect

  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: frameselect
      POSTGRES_PASSWORD: ${DB_PASSWORD}
      POSTGRES_DB: frameselect
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U frameselect"]
      interval: 10s
      timeout: 5s
      retries: 5
    networks:
      - frameselect

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redisdata:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5
    networks:
      - frameselect

  nginx:
    image: nginx:1.27-alpine
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./nginx/certs:/etc/nginx/certs:ro
    depends_on:
      - app
    networks:
      - frameselect

volumes:
  pgdata:
  redisdata:

networks:
  frameselect:
    driver: bridge
```

#### 5.4.3 `Dockerfile.worker` (Image Processing)

```dockerfile
FROM node:20-alpine AS worker
WORKDIR /app
RUN apk add --no-cache vips-dev
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile --prod
COPY ./worker ./worker
ENV NODE_ENV=production
USER node
CMD ["node", "worker/index.js"]
```

#### 5.4.4 Perintah Deployment Docker

```bash
# Build & jalankan
docker compose build
docker compose up -d

# Migrasi database
docker compose exec app pnpm prisma migrate deploy

# Lihat log
docker compose logs -f app worker

# Update tanpa downtime
docker compose pull
docker compose up -d --no-deps --build app
```

---

## 6. CI/CD Pipeline (GitHub Actions)

### 6.1 Strategi Branch

| Branch | Environment | Trigger |
|---|---|---|
| `main` | **Production** | Push / Merge |
| `develop` | **Staging** | Push |
| `feature/*` | **Preview** | Pull Request |

### 6.2 `.github/workflows/ci.yml` — Continuous Integration

```yaml
name: CI

on:
  pull_request:
    branches: [main, develop]
  push:
    branches: [main, develop]

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

env:
  NODE_VERSION: "20"

jobs:
  lint-and-typecheck:
    name: Lint & Typecheck
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 9
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck

  test:
    name: Unit & Integration Tests
    runs-on: ubuntu-latest
    needs: lint-and-typecheck
    services:
      postgres:
        image: postgres:16-alpine
        env:
          POSTGRES_USER: test
          POSTGRES_PASSWORD: test
          POSTGRES_DB: frameselect_test
        ports: ["5432:5432"]
        options: >-
          --health-cmd "pg_isready -U test"
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
      redis:
        image: redis:7-alpine
        ports: ["6379:6379"]
        options: >-
          --health-cmd "redis-cli ping"
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
    env:
      DATABASE_URL: postgres://test:test@localhost:5432/frameselect_test
      REDIS_URL: redis://localhost:6379
      NEXTAUTH_SECRET: test-secret
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 9
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm prisma migrate deploy
      - run: pnpm test -- --coverage
      - uses: codecov/codecov-action@v4
        if: always()
        with:
          token: ${{ secrets.CODECOV_TOKEN }}

  security:
    name: Security Scan
    runs-on: ubuntu-latest
    needs: lint-and-typecheck
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 9
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm audit --audit-level=high
      - name: Trivy FS Scan
        uses: aquasecurity/trivy-action@0.24.0
        with:
          scan-type: fs
          severity: HIGH,CRITICAL
          exit-code: "1"
```

### 6.3 `.github/workflows/deploy-vercel.yml` — Deploy ke Vercel

```yaml
name: Deploy to Vercel

on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  deploy:
    name: Deploy Production
    runs-on: ubuntu-latest
    environment:
      name: production
      url: https://frameselect.app
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 9
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - name: Install Vercel CLI
        run: pnpm add -g vercel@latest
      - name: Pull Vercel Environment
        run: vercel pull --yes --environment=production --token=${{ secrets.VERCEL_TOKEN }}
      - name: Build
        run: vercel build --prod --token=${{ secrets.VERCEL_TOKEN }}
      - name: Deploy
        run: vercel deploy --prebuilt --prod --token=${{ secrets.VERCEL_TOKEN }}
```

### 6.4 `.github/workflows/deploy-docker.yml` — Build & Push Image

```yaml
name: Build & Push Docker Image

on:
  push:
    branches: [main]
    tags: ["v*.*.*"]

env:
  REGISTRY: ghcr.io
  IMAGE_NAME: ${{ github.repository }}

jobs:
  build-and-push:
    name: Build & Push
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
      id-token: write
    steps:
      - uses: actions/checkout@v4

      - name: Set up QEMU
        uses: docker/setup-qemu-action@v3

      - name: Set up Buildx
        uses: docker/setup-buildx-action@v3

      - name: Login to GHCR
        uses: docker/login-action@v3
        with:
          registry: ${{ env.REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - name: Extract metadata
        id: meta
        uses: docker/metadata-action@v5
        with:
          images: ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}
          tags: |
            type=ref,event=branch
            type=semver,pattern={{version}}
            type=semver,pattern={{major}}.{{minor}}
            type=sha,prefix=sha-

      - name: Build & Push
        uses: docker/build-push-action@v6
        with:
          context: .
          file: ./Dockerfile
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
          platforms: linux/amd64,linux/arm64
          provenance: true
          sbom: true

      - name: Scan image with Trivy
        uses: aquasecurity/trivy-action@0.24.0
        with:
          image-ref: ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}:sha-${{ github.sha }}
          severity: HIGH,CRITICAL
          exit-code: "1"
```

### 6.5 `.github/workflows/deploy-cloud.yml` — Deploy ke AWS ECS

```yaml
name: Deploy to AWS ECS

on:
  workflow_run:
    workflows: ["Build & Push Docker Image"]
    types: [completed]
    branches: [main]

jobs:
  deploy:
    if: ${{ github.event.workflow_run.conclusion == 'success' }}
    runs-on: ubuntu-latest
    environment: production
    steps:
      - uses: actions/checkout@v4

      - name: Configure AWS Credentials
        uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ secrets.AWS_ROLE_ARN }}
          aws-region: ap-southeast-1

      - name: Login to Amazon ECR
        id: ecr
        uses: aws-actions/amazon-ecr-login@v2

      - name: Render Task Definition
        id: taskdef
        uses: aws-actions/amazon-ecs-render-task-definition@v1
        with:
          task-definition: .aws/task-definition.json
          container-name: frameselect-app
          image: ${{ steps.ecr.outputs.registry }}/frameselect:${{ github.sha }}

      - name: Deploy to ECS
        uses: aws-actions/amazon-ecs-deploy-task-definition@v2
        with:
          task-definition: ${{ steps.taskdef.outputs.task-definition }}
          service: frameselect-service
          cluster: frameselect-cluster
          wait-for-service-stability: true
```

### 6.6 Ringkasan Secrets GitHub

| Secret | Digunakan Oleh | Deskripsi |
|---|---|---|
| `VERCEL_TOKEN` | Vercel Deploy | Token API Vercel |
| `VERCEL_ORG_ID` | Vercel Deploy | ID organisasi |
| `VERCEL_PROJECT_ID` | Vercel Deploy | ID project |
| `AWS_ROLE_ARN` | AWS Deploy | IAM role OIDC |
| `CODECOV_TOKEN` | CI | Upload coverage |
| `SENTRY_AUTH_TOKEN` | Release | Upload sourcemap |
| `DATABASE_URL` | Migrasi | Koneksi produksi |

---

## 7. Strategi Image Processing (WebP)

Karena setiap galeri berisi **100–300 foto**, konversi harus **asinkron** dan **ter-cache**.

| Tahap | Aksi | Tools |
|---|---|---|
| 1 | Fetch metadata dari GDrive | Google Drive API |
| 2 | Download original (stream) | `googleapis` |
| 3 | Konversi ke WebP (resize) | `sharp` |
| 4 | Upload ke S3/R2 | AWS SDK |
| 5 | Simpan URL di DB | Prisma |
| 6 | Invalidasi cache CDN | CloudFront API |

**Contoh Worker (Sharp):**

```javascript
import sharp from "sharp";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const s3 = new S3Client({ region: process.env.AWS_REGION });

export async function processImage(buffer, key) {
  const webp = await sharp(buffer)
    .resize({ width: Number(process.env.IMAGE_MAX_WIDTH), withoutEnlargement: true })
    .webp({ quality: Number(process.env.IMAGE_QUALITY) })
    .toBuffer();

  await s3.send(new PutObjectCommand({
    Bucket: process.env.S3_BUCKET,
    Key: `${key}.webp`,
    Body: webp,
    ContentType: "image/webp",
    CacheControl: "public, max-age=31536000, immutable",
  }));

  return `${process.env.CDN_URL}/${key}.webp`;
}
```

---

## 8. Keamanan

| Area | Kontrol |
|---|---|
| **Akses Klien** | Link unik (UUID v4) + PIN (bcrypt, 6 digit) |
| **Rate Limiting** | 5 percobaan PIN / 15 menit (Redis) |
| **Session** | JWT httpOnly, expiry 24 jam |
| **Multi-tenant** | Row-level security (`tenant_id`) |
| **Secrets** | Vault / AWS Secrets Manager |
| **Transport** | TLS 1.3, HSTS |
| **Headers** | CSP, X-Frame-Options, Referrer-Policy |
| **Audit Log** | Semua aksi photographer & admin |
| **Backup** | Harian, retensi 30 hari |

**Contoh `next.config.js` (Security Headers):**

```javascript
const securityHeaders = [
  { key: "X-DNS-Prefetch-Control", value: "on" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

module.exports = {
  output: "standalone",
  images: { formats: ["image/webp"], minimumCacheTTL: 31536000 },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};
```

---

## 9. Observability & Monitoring

| Kategori | Tools | Metrik Kunci |
|---|---|---|
| **APM** | Sentry, Datadog | Error rate, p95 latency |
| **Logs** | Loki, CloudWatch | Structured JSON |
| **Metrics** | Prometheus + Grafana | RPS, CPU, memory |
| **Uptime** | Better Stack, UptimeRobot | Availability 99.9% |
| **DB** | pgAnalyze | Slow query, connection pool |
| **Queue** | Bull Board | Job success rate |

**Health Check Endpoint (`/api/health`):**

```javascript
export async function GET() {
  const checks = {
    db: await checkDatabase(),
    redis: await checkRedis(),
    storage: await checkS3(),
  };
  const healthy = Object.values(checks).every(Boolean);
  return Response.json(
    { status: healthy ? "ok" : "degraded", checks, timestamp: new Date().toISOString() },
    { status: healthy ? 200 : 503 }
  );
}
```

---

## 10. Checklist Go-Live

- [ ] Semua environment variables terisi di production
- [ ] Migrasi database dijalankan (`prisma migrate deploy`)
- [ ] Domain & SSL aktif (Let's Encrypt / ACM)
- [ ] CDN dikonfigurasi untuk cache WebP
- [ ] Rate limiting PIN aktif
- [ ] Backup otomatis & restore test berhasil
- [ ] Monitoring & alerting aktif (Sentry, uptime)
- [ ] Load test 300 foto/galeri lulus (p95 < 2s)
- [ ] Runbook insiden & kontak on-call tersedia
- [ ] Audit log & retensi data sesuai kebijakan privasi

---

## 11. Runbook Singkat

| Skenario | Aksi |
|---|---|
| **Deploy gagal** | Rollback ke image tag sebelumnya (`docker compose up -d app:<prev>`) |
| **DB down** | Failover ke replica, aktifkan read-only mode |
| **Worker stuck** | Restart worker, cek queue depth di Bull Board |
| **PIN brute force** | Blokir IP via WAF, reset PIN klien |
| **Storage penuh** | Aktifkan lifecycle policy, arsipkan galeri > 90 hari |

---

## 12. Referensi

- [Next.js Deployment Docs](https://nextjs.org/docs/deployment)
- [Vercel CLI Reference](https://vercel.com/docs/cli)
- [Docker Multi-stage Builds](https://docs.docker.com/build/building/multi-stage/)
- [GitHub Actions OIDC ke AWS](https://docs.github.com/en/actions/deployment/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services)
- [Sharp Documentation](https://sharp.pixelplumbing.com/)
- [Google Drive API v3](https://developers.google.com/drive/api/v3/about-sdk)

---

**© 2024 Frameselect Engineering** — Dokumen ini bersifat internal dan tidak untuk didistribusikan tanpa izin.
