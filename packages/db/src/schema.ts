import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const galleryStatusEnum = pgEnum("gallery_status", [
  "DRAFT",
  "PROCESSING",
  "READY",
  "OPEN",
  "EXPIRED",
  "FAILED",
  "DELETED",
]);
export const tenantStatusEnum = pgEnum("tenant_status", ["active", "suspended"]);
export const membershipRoleEnum = pgEnum("membership_role", ["owner", "photographer"]);
export const photoStatusEnum = pgEnum("photo_status", [
  "pending",
  "processing",
  "ready",
  "failed",
  "unavailable",
]);
export const derivativeVariantEnum = pgEnum("derivative_variant", ["thumb", "grid", "preview"]);
export const eventActorEnum = pgEnum("event_actor", [
  "client",
  "photographer",
  "platform_admin",
  "system",
]);
export const invitationStatusEnum = pgEnum("invitation_status", [
  "pending",
  "accepted",
  "revoked",
  "expired",
]);

// Better Auth models use text IDs. Physical table names remain plural.
export const user = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    platformRole: text("platform_role").notNull().default("member"),
    ...timestamps,
  },
  (table) => [uniqueIndex("users_email_unique").on(table.email)],
);

export const session = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("sessions_token_unique").on(table.token),
    index("sessions_user_idx").on(table.userId),
  ],
);

export const account = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("accounts_provider_unique").on(table.providerId, table.accountId),
    index("accounts_user_idx").on(table.userId),
  ],
);

export const verification = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 120 }).notNull(),
    slug: varchar("slug", { length: 80 }).notNull(),
    status: tenantStatusEnum("status").notNull().default("active"),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    // Studio-specific Drive folder verification code (security review H4, migration 0002).
    driveVerificationCode: varchar("drive_verification_code", { length: 8 }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("tenants_slug_unique").on(table.slug),
    uniqueIndex("tenants_drive_verification_code_unique").on(table.driveVerificationCode),
    check("tenants_drive_verification_code_format", sql`${table.driveVerificationCode} ~ '^[A-HJKMNP-Z2-9]{8}$'`),
  ],
);

export const tenantMemberships = pgTable(
  "tenant_memberships",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: membershipRoleEnum("role").notNull().default("photographer"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.userId] }),
    index("tenant_memberships_user_idx").on(table.userId),
  ],
);

export const planLimits = pgTable("plan_limits", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  activeGalleryLimit: integer("active_gallery_limit").notNull().default(10),
  photosPerGalleryLimit: integer("photos_per_gallery_limit").notNull().default(300),
  storageBytesLimit: bigint("storage_bytes_limit", { mode: "number" })
    .notNull()
    .default(10_737_418_240),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: membershipRoleEnum("role").notNull().default("photographer"),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    status: invitationStatusEnum("status").notNull().default("pending"),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => user.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invitations_token_unique").on(table.tokenHash),
    index("invitations_tenant_email_idx").on(table.tenantId, table.email),
  ],
);

export const galleries = pgTable(
  "galleries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    title: varchar("title", { length: 120 }).notNull(),
    clientName: varchar("client_name", { length: 120 }).notNull(),
    clientEmail: text("client_email"),
    notes: varchar("notes", { length: 500 }),
    publicTokenHash: varchar("public_token_hash", { length: 64 }).notNull(),
    pinHash: text("pin_hash").notNull(),
    driveFolderId: text("drive_folder_id").notNull(),
    driveResourceKey: text("drive_resource_key"),
    maxSelections: integer("max_selections").notNull(),
    status: galleryStatusEnum("status").notNull().default("DRAFT"),
    revision: integer("revision").notNull().default(0),
    photoCount: integer("photo_count").notNull().default(0),
    processedCount: integer("processed_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    lastImportError: text("last_import_error"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    derivativesPurgedAt: timestamp("derivatives_purged_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("galleries_public_token_unique").on(table.publicTokenHash),
    index("galleries_tenant_status_idx").on(table.tenantId, table.status),
    index("galleries_expiry_idx").on(table.expiresAt),
    index("galleries_drive_folder_idx").on(table.driveFolderId),
  ],
);

export const galleryPhotos = pgTable(
  "gallery_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    driveFileId: text("drive_file_id").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: varchar("mime_type", { length: 80 }).notNull(),
    byteSize: bigint("byte_size", { mode: "number" }).notNull(),
    width: integer("width"),
    height: integer("height"),
    modifiedTime: timestamp("modified_time", { withTimezone: true }).notNull(),
    md5Checksum: varchar("md5_checksum", { length: 64 }),
    sortOrder: integer("sort_order").notNull().default(0),
    status: photoStatusEnum("status").notNull().default("pending"),
    errorCode: varchar("error_code", { length: 80 }),
    errorMessage: text("error_message"),
    retryCount: integer("retry_count").notNull().default(0),
    available: boolean("available").notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("gallery_photos_drive_unique").on(table.galleryId, table.driveFileId),
    index("gallery_photos_manifest_idx").on(table.galleryId, table.sortOrder, table.id),
    index("gallery_photos_tenant_idx").on(table.tenantId),
  ],
);

export const photoDerivatives = pgTable(
  "photo_derivatives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    photoId: uuid("photo_id")
      .notNull()
      .references(() => galleryPhotos.id, { onDelete: "cascade" }),
    variant: derivativeVariantEnum("variant").notNull(),
    objectKey: text("object_key").notNull(),
    checksum: varchar("checksum", { length: 64 }).notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    byteSize: bigint("byte_size", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("photo_derivatives_variant_unique").on(table.photoId, table.variant, table.checksum),
    index("photo_derivatives_gallery_idx").on(table.galleryId),
  ],
);

export const photoFeedback = pgTable(
  "photo_feedback",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    photoId: uuid("photo_id")
      .notNull()
      .references(() => galleryPhotos.id, { onDelete: "cascade" }),
    selected: boolean("selected").notNull().default(false),
    comment: varchar("comment", { length: 300 }),
    selectedAt: timestamp("selected_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.galleryId, table.photoId] }),
    index("photo_feedback_selected_idx").on(table.galleryId, table.selected),
  ],
);

export const galleryEvents = pgTable(
  "gallery_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 80 }).notNull(),
    actor: eventActorEnum("actor").notNull(),
    actorId: text("actor_id"),
    idempotencyKey: varchar("idempotency_key", { length: 128 }),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("gallery_events_timeline_idx").on(table.galleryId, table.createdAt),
    uniqueIndex("gallery_events_idempotency_unique")
      .on(table.galleryId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
  ],
);

export const accessSessions = pgTable(
  "access_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    ipHash: text("ip_hash").notNull(),
    userAgentHash: text("user_agent_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("access_sessions_token_unique").on(table.tokenHash),
    index("access_sessions_expiry_idx").on(table.expiresAt),
  ],
);

export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    aggregateId: uuid("aggregate_id").notNull(),
    type: varchar("type", { length: 80 }).notNull(),
    payload: jsonb("payload").notNull(),
    attempts: integer("attempts").notNull().default(0),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("outbox_pending_idx").on(table.publishedAt, table.availableAt)],
);

export const platformAuditEvents = pgTable(
  "platform_audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "set null" }),
    actorId: text("actor_id").notNull(),
    action: varchar("action", { length: 80 }).notNull(),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("platform_audit_timeline_idx").on(table.createdAt)],
);

export const galleriesRelations = relations(galleries, ({ many, one }) => ({
  tenant: one(tenants, { fields: [galleries.tenantId], references: [tenants.id] }),
  photos: many(galleryPhotos),
  feedback: many(photoFeedback),
  events: many(galleryEvents),
}));

export const galleryPhotosRelations = relations(galleryPhotos, ({ many, one }) => ({
  gallery: one(galleries, { fields: [galleryPhotos.galleryId], references: [galleries.id] }),
  derivatives: many(photoDerivatives),
}));

export type Gallery = typeof galleries.$inferSelect;
export type GalleryPhoto = typeof galleryPhotos.$inferSelect;
export type NewGallery = typeof galleries.$inferInsert;
