import { z } from "zod";

export const GALLERY_STATUSES = [
  "DRAFT",
  "PROCESSING",
  "READY",
  "OPEN",
  "EXPIRED",
  "FAILED",
  "DELETED",
] as const;

export const galleryStatusSchema = z.enum(GALLERY_STATUSES);
export type GalleryStatus = z.infer<typeof galleryStatusSchema>;

export const MEMBERSHIP_ROLES = ["owner", "photographer"] as const;
export const membershipRoleSchema = z.enum(MEMBERSHIP_ROLES);

export const tenantStatusSchema = z.enum(["active", "suspended"]);

export const pinSchema = z.string().regex(/^\d{6}$/, "PIN harus terdiri dari 6 digit");
export const driveFolderUrlSchema = z
  .url("URL Google Drive tidak valid")
  .refine((value) => new URL(value).hostname === "drive.google.com", {
    message: "Gunakan URL folder dari drive.google.com",
  });

const futureDateSchema = z.coerce.date().refine((value) => value > new Date(), {
  message: "Tanggal kedaluwarsa harus di masa depan",
});

export const createGallerySchema = z.object({
  title: z.string().trim().min(2).max(120),
  clientName: z.string().trim().min(2).max(120),
  clientEmail: z.email().optional().or(z.literal("")),
  driveFolderUrl: driveFolderUrlSchema,
  pin: pinSchema,
  maxSelections: z.coerce.number().int().min(1).max(300),
  expiresAt: futureDateSchema.optional(),
  notes: z.string().trim().max(500).optional(),
});

export const updateGallerySchema = createGallerySchema
  .omit({ pin: true, driveFolderUrl: true })
  .partial()
  .extend({ pin: pinSchema.optional() });

export const verifyPinSchema = z.object({
  pin: pinSchema,
  turnstileToken: z.string().min(1).optional(),
});

export const feedbackItemSchema = z.object({
  photoId: z.uuid(),
  selected: z.boolean(),
  comment: z.string().trim().max(300).nullable().optional(),
});

export const feedbackBatchSchema = z.object({
  feedback: z.array(feedbackItemSchema).min(1).max(100),
});

export const submitSelectionSchema = z.object({
  revision: z.number().int().nonnegative(),
});

export const createTenantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  ownerEmail: z.email(),
  activeGalleryLimit: z.coerce.number().int().min(1).max(10_000).default(10),
});

export const inviteMemberSchema = z.object({
  email: z.email(),
  role: membershipRoleSchema.default("photographer"),
});

export const cursorQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
  filter: z.enum(["all", "selected", "unselected"]).default("all"),
});

export type CreateGalleryInput = z.infer<typeof createGallerySchema>;
export type FeedbackBatchInput = z.infer<typeof feedbackBatchSchema>;

export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    details: unknown;
    request_id: string;
  };
};

export type ApiSuccess<T> = { data: T; request_id: string };

export const MEDIA_VARIANTS = {
  thumb: { width: 480, quality: 70 },
  grid: { width: 960, quality: 76 },
  preview: { width: 1600, quality: 80 },
} as const;

export type MediaVariant = keyof typeof MEDIA_VARIANTS;

export const MAX_GALLERY_PHOTOS = 300;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 60_000_000;
export const DEFAULT_GALLERY_DAYS = 30;
export const MAX_GALLERY_DAYS = 90;
export const CLIENT_SESSION_SECONDS = 12 * 60 * 60;
