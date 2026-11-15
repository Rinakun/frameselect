# Graph Report - frameselect-v1  (2026-11-11)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 894 nodes · 1693 edges · 74 communities (58 shown, 16 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 3 edges (avg confidence: 0.93)
- Token cost: 2,801 input · 463 output

## Community Hubs (Navigation)
- Tenant Gallery API
- Public Gallery Access
- Platform Tenant Administration
- Worker TypeScript Configuration
- Database Schema Migration
- Shared API Contracts
- Cloudflare Worker Package
- CI Verification Pipeline
- Base TypeScript Configuration
- Web Runtime Dependencies
- Workspace Package Scripts
- Admin Forms and Actions
- Public Information Pages
- Media Worker Lifecycle
- Gallery Selection Experience
- Local Service Stack
- Media Worker Dependencies
- Web Development Tooling
- Authentication Pages
- Database Container Configuration
- Signed Media Edge
- Migration Service Configuration
- Worker Service Configuration
- Contracts Package
- Database Package
- Container Log Rotation
- Media Worker Package
- Build TypeScript Configuration
- Web Application Package
- Password Recovery Flow
- Web Tunnel Services
- Development Service Stack
- Core Package
- Gallery Media Import
- Media Storage and Variants
- Authentication Dependencies
- TypeScript Runtime Tooling
- Google Drive Ingestion
- System Architecture Decisions
- Database Development Tooling
- Worker Environment Variables
- Service Health Checks
- Redis Service Configuration
- Database Runtime Dependencies
- Core Test Tooling
- Dashboard Navigation Layout
- Project Documentation
- MVP Architecture Contracts
- Web Service Resources
- Image Processing Delivery
- Worker Test Tooling
- Public Gallery Contract
- Stream Validation Guards
- Gallery Creation Form
- Root Application Layout
- Database Design Constraints
- Security Test Plan
- Database Package Dependency
- Liveness Health Endpoint
- pnpm Workspace Configuration
- Product Model and Journey
- Privacy and Retention
- Technology Stack Choice
- Next.js Configuration
- PostCSS Configuration
- Backup Operations
- Database Runtime Role
- Database Backup Script
- Backup Restore Test
- Database Migration Runner
- Terms of Use

## God Nodes (most connected - your core abstractions)
1. `withTenant()` - 50 edges
2. `ok()` - 43 edges
3. `AppError` - 36 edges
4. `requireTenantContext()` - 33 edges
5. `notFound()` - 24 edges
6. `withApi()` - 22 edges
7. `withPlatformAdmin()` - 22 edges
8. `galleries` - 19 edges
9. `sha256()` - 18 edges
10. `compilerOptions` - 18 edges

## Surprising Connections (you probably didn't know these)
- `downloadDriveFile()` --calls--> `AppError`  [EXTRACTED]
  apps/media-worker/src/drive.ts → packages/core/src/errors.ts
- `listFolder()` --calls--> `AppError`  [EXTRACTED]
  apps/media-worker/src/drive.ts → packages/core/src/errors.ts
- `importGallery()` --calls--> `AppError`  [EXTRACTED]
  apps/media-worker/src/import-gallery.ts → packages/core/src/errors.ts
- `processPhoto()` --calls--> `AppError`  [EXTRACTED]
  apps/media-worker/src/media.ts → packages/core/src/errors.ts
- `POST` --calls--> `AppError`  [EXTRACTED]
  apps/web/src/app/api/v1/invitations/[token]/accept/route.ts → packages/core/src/errors.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Core Frameselect Architecture Pattern** — architecture_modular_monolith, architecture_postgresql_rls, architecture_derivative_cache, architecture_media_pipeline, architecture_transactional_outbox [EXTRACTED 1.00]
- **Gallery Selection Data Model** — database_tenant_data_model, database_selection_quota_constraint, database_activity_logs [EXTRACTED 1.00]
- **Secure MVP Gallery Flow** — docs_architecture_mvp_rls_trust_boundary, docs_architecture_mvp_transactional_feedback, docs_architecture_mvp_media_worker [EXTRACTED 1.00]

## Communities (74 total, 16 thin omitted)

### Community 0 - "Tenant Gallery API"
Cohesion: 0.06
Nodes (81): Context, inputSchema, Context, GET, Context, POST, Context, POST (+73 more)

### Community 1 - "Public Gallery Access"
Cohesion: 0.09
Nodes (33): { GET, POST }, Context, POST, metadata, PublicGalleryPage(), dynamic, GET(), dynamic (+25 more)

### Community 2 - "Platform Tenant Administration"
Cohesion: 0.09
Nodes (31): AdminPage(), TenantAdmin(), TenantRowActions(), Context, POST, Context, PATCH, schema (+23 more)

### Community 3 - "Worker TypeScript Configuration"
Cohesion: 0.05
Nodes (36): compilerOptions, noEmit, extends, include, src/**/*.ts, compilerOptions, incremental, jsx (+28 more)

### Community 4 - "Database Schema Migration"
Cohesion: 0.12
Nodes (35): access_sessions, access_sessions_expiry_idx, accounts, accounts_user_idx, galleries, galleries_expiry_idx, galleries_tenant_status_idx, gallery_events (+27 more)

### Community 5 - "Shared API Contracts"
Cohesion: 0.09
Nodes (24): ApiErrorBody, ApiSuccess, CLIENT_SESSION_SECONDS, CreateGalleryInput, createGallerySchema, createTenantSchema, DEFAULT_GALLERY_DAYS, driveFolderUrlSchema (+16 more)

### Community 6 - "Cloudflare Worker Package"
Cohesion: 0.08
Nodes (23): @cloudflare/workers-types, WebWorker, devDependencies, @cloudflare/workers-types, typescript, wrangler, name, private (+15 more)

### Community 7 - "CI Verification Pipeline"
Cohesion: 0.09
Nodes (24): runs-on, steps, jobs, image-scan, verify, name, on, pull_request (+16 more)

### Community 8 - "Base TypeScript Configuration"
Cohesion: 0.09
Nodes (22): DOM, DOM.Iterable, node, compilerOptions, allowJs, declaration, declarationMap, esModuleInterop (+14 more)

### Community 9 - "Web Runtime Dependencies"
Cohesion: 0.10
Nodes (21): dependencies, better-auth, clsx, lucide-react, next, pg, react, react-dom (+13 more)

### Community 10 - "Workspace Package Scripts"
Cohesion: 0.10
Nodes (19): engines, node, pnpm, name, packageManager, private, scripts, admin:bootstrap (+11 more)

### Community 11 - "Admin Forms and Actions"
Cohesion: 0.29
Nodes (7): GalleryActions(), Invite, Button(), variants, Field(), TextareaField(), cn()

### Community 12 - "Public Information Pages"
Cohesion: 0.18
Nodes (6): features, RequestAccessForm(), ButtonLink(), LegalPage(), PublicFooter(), PublicHeader()

### Community 13 - "Media Worker Lifecycle"
Cohesion: 0.17
Nodes (13): concurrency, connection, dispatchTimer, health, lifecycleTimer, queue, retentionTimer, tick() (+5 more)

### Community 14 - "Gallery Selection Experience"
Cohesion: 0.14
Nodes (11): GalleryApp(), queue(), toggle(), GalleryExperience(), Manifest, Metadata, Override, Photo (+3 more)

### Community 15 - "Local Service Stack"
Cohesion: 0.12
Nodes (15): internal, name, networks, backend, tunnel, services, volumes, postgres_data (+7 more)

### Community 16 - "Media Worker Dependencies"
Cohesion: 0.13
Nodes (15): dependencies, @aws-sdk/client-s3, @aws-sdk/lib-storage, bullmq, @frameselect/core, ioredis, sharp, @frameselect/core (+7 more)

### Community 17 - "Web Development Tooling"
Cohesion: 0.13
Nodes (15): devDependencies, eslint, eslint-config-next, postcss, tailwindcss, @tailwindcss/postcss, @types/react, @types/react-dom (+7 more)

### Community 18 - "Authentication Pages"
Cohesion: 0.19
Nodes (4): InviteForm(), LoginForm(), metadata, AuthCard()

### Community 19 - "Database Container Configuration"
Cohesion: 0.15
Nodes (13): FRAMESELECT_APP_PASSWORD, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER, command, cpus, environment, image (+5 more)

### Community 20 - "Signed Media Edge"
Cohesion: 0.26
Nodes (12): base64UrlToBytes(), bytesToBase64Url(), cookieValue(), encoder, Env, fetch(), galleryFromKey(), Payload (+4 more)

### Community 21 - "Migration Service Configuration"
Cohesion: 0.20
Nodes (12): context, dockerfile, postgres, build, command, depends_on, networks, restart (+4 more)

### Community 22 - "Worker Service Configuration"
Cohesion: 0.18
Nodes (12): migrate, redis, condition, condition, worker, depends_on, cpus, depends_on (+4 more)

### Community 23 - "Contracts Package"
Cohesion: 0.17
Nodes (11): dependencies, zod, exports, zod, name, private, scripts, test (+3 more)

### Community 24 - "Database Package"
Cohesion: 0.17
Nodes (11): exports, ./schema, name, private, scripts, generate, migrate, seed (+3 more)

### Community 25 - "Container Log Rotation"
Cohesion: 0.29
Nodes (11): logging, driver, options, logging, max-file, max-size, logging, logging (+3 more)

### Community 26 - "Media Worker Package"
Cohesion: 0.20
Nodes (9): name, private, scripts, build, dev, start, typecheck, type (+1 more)

### Community 27 - "Build TypeScript Configuration"
Cohesion: 0.20
Nodes (9): compilerOptions, declaration, declarationMap, noEmit, outDir, exclude, extends, src/**/*.test.ts (+1 more)

### Community 28 - "Web Application Package"
Cohesion: 0.20
Nodes (9): name, private, scripts, build, dev, lint, start, typecheck (+1 more)

### Community 29 - "Password Recovery Flow"
Cohesion: 0.27
Nodes (3): ForgotForm(), ResetForm(), authClient

### Community 30 - "Web Tunnel Services"
Cohesion: 0.20
Nodes (10): command, cpus, depends_on, image, mem_limit, networks, restart, web (+2 more)

### Community 31 - "Development Service Stack"
Cohesion: 0.20
Nodes (9): profiles, ports, ports, services, cloudflared, postgres, redis, web (+1 more)

### Community 32 - "Core Package"
Cohesion: 0.20
Nodes (9): exports, ./errors, name, private, scripts, test, typecheck, type (+1 more)

### Community 33 - "Gallery Media Import"
Cohesion: 0.31
Nodes (7): importGallery(), retry(), sleep(), ByteCounter, processPhoto(), MAX_FILE_BYTES, MAX_IMAGE_PIXELS

### Community 34 - "Media Storage and Variants"
Cohesion: 0.36
Nodes (5): mediaBucket, r2, MEDIA_VARIANTS, MediaVariant, photoDerivatives

### Community 35 - "Authentication Dependencies"
Cohesion: 0.25
Nodes (8): @frameselect/contracts, argon2, @frameselect/contracts, argon2, @frameselect/contracts, dependencies, argon2, @frameselect/contracts

### Community 36 - "TypeScript Runtime Tooling"
Cohesion: 0.25
Nodes (8): devDependencies, tsx, @types/node, typescript, tsx, @types/node, @types/node, @types/node

### Community 37 - "Google Drive Ingestion"
Cohesion: 0.36
Nodes (7): downloadDriveFile(), DriveFile, key(), listFolder(), supported, MAX_GALLERY_PHOTOS, naturalCompare()

### Community 38 - "System Architecture Decisions"
Cohesion: 0.25
Nodes (8): Read-Only Drive and WebP Derivative Cache, Frameselect System Architecture, Queue-Based Media Pipeline, Modular Monolith, PostgreSQL Row-Level Security, Append-Only Selection Events, Tokenized Public Access, Transactional Outbox

### Community 39 - "Database Development Tooling"
Cohesion: 0.25
Nodes (8): drizzle-kit, devDependencies, drizzle-kit, tsx, @types/pg, typescript, tsx, @types/pg

### Community 40 - "Worker Environment Variables"
Cohesion: 0.39
Nodes (8): DATABASE_URL, MEDIA_WORKER_CONCURRENCY, MIGRATION_DATABASE_URL, NODE_ENV, REDIS_URL, environment, environment, environment

### Community 41 - "Service Health Checks"
Cohesion: 0.57
Nodes (8): interval, retries, test, timeout, healthcheck, healthcheck, healthcheck, healthcheck

### Community 42 - "Redis Service Configuration"
Cohesion: 0.25
Nodes (8): command, cpus, image, mem_limit, networks, restart, volumes, redis

### Community 43 - "Database Runtime Dependencies"
Cohesion: 0.29
Nodes (7): drizzle-orm, drizzle-orm, drizzle-orm, dependencies, drizzle-orm, pg, pg

### Community 44 - "Core Test Tooling"
Cohesion: 0.29
Nodes (7): typescript, typescript, devDependencies, @types/node, typescript, vitest, vitest

### Community 45 - "Dashboard Navigation Layout"
Cohesion: 0.38
Nodes (4): DashboardLayout(), Brand(), DashboardNav(), links

### Community 46 - "Project Documentation"
Cohesion: 0.29
Nodes (7): docs/api-v1.md, docs/architecture-mvp.md, docs/operations.md, docs/testing.md, docs/threat-model.md, Frameselect README, Modular Monolith MVP

### Community 47 - "MVP Architecture Contracts"
Cohesion: 0.33
Nodes (6): MVP API v1 Contract, Feedback Idempotency and Revision Control, Closed Beta MVP Architecture, Separated Media Worker, RLS Trust Boundary, Transactional Feedback Update

### Community 48 - "Web Service Resources"
Cohesion: 0.33
Nodes (6): web, cpus, env_file, mem_limit, networks, restart

### Community 49 - "Image Processing Delivery"
Cohesion: 0.40
Nodes (5): Asynchronous Image Processing, CI/CD Pipeline, Frameselect Deployment and CI/CD, GET Health Check Handler, processImage

### Community 50 - "Worker Test Tooling"
Cohesion: 0.40
Nodes (5): devDependencies, @types/node, typescript, vitest, vitest

### Community 51 - "Public Gallery Contract"
Cohesion: 0.50
Nodes (4): Atomic Selection Limit, Frameselect API Contract v1, Public Gallery API Flow, WebP-First Delivery

### Community 55 - "Database Design Constraints"
Cohesion: 0.50
Nodes (4): Activity Logs, Frameselect Database Design, Selection Quota Constraint, Tenant-Scoped Gallery Data Model

### Community 56 - "Security Test Plan"
Cohesion: 0.50
Nodes (4): Cross-Tenant Security Tests, MVP Test Plan, MVP Threat Model, Private Media Access Control

### Community 57 - "Database Package Dependency"
Cohesion: 0.67
Nodes (3): @frameselect/db, @frameselect/db, @frameselect/db

### Community 60 - "Product Model and Journey"
Cohesion: 0.67
Nodes (3): Client Selection Journey, Frameselect Product Requirements, Multi-Tenant Product Model

### Community 61 - "Privacy and Retention"
Cohesion: 0.67
Nodes (3): Data Minimization, Privacy Data Retention, Frameselect Privacy Policy

### Community 62 - "Technology Stack Choice"
Cohesion: 1.00
Nodes (3): Google Drive as Ingest Source, Frameselect Recommended Tech Stack, Next.js PostgreSQL R2 Stack

## Knowledge Gaps
- **81 isolated node(s):** `@aws-sdk/client-s3`, `@aws-sdk/lib-storage`, `bullmq`, `sharp`, `eslint` (+76 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 391 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **16 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `typescript` connect `Core Test Tooling` to `Worker Test Tooling`, `TypeScript Runtime Tooling`, `Cloudflare Worker Package`, `Database Development Tooling`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **What connects `@aws-sdk/client-s3`, `@aws-sdk/lib-storage`, `bullmq` to the rest of the system?**
  _81 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Tenant Gallery API` be split into smaller, more focused modules?**
  _Cohesion score 0.06420966420966422 - nodes in this community are weakly interconnected._
- **Why does `typescript` connect `Cloudflare Worker Package` to `Core Test Tooling`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Should `Public Gallery Access` be split into smaller, more focused modules?**
  _Cohesion score 0.0851063829787234 - nodes in this community are weakly interconnected._
- **Should `Platform Tenant Administration` be split into smaller, more focused modules?**
  _Cohesion score 0.08970099667774087 - nodes in this community are weakly interconnected._
- **Should `Worker TypeScript Configuration` be split into smaller, more focused modules?**
  _Cohesion score 0.04878048780487805 - nodes in this community are weakly interconnected._