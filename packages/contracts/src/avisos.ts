import { z } from "zod";
import { archivoSchema } from "./archivos.js";
import { isoDateSchema } from "./calendar.js";
import { personRefSchema } from "./tt.js";

export const AVISO_TITLE_MAX = 200;
export const AVISO_BODY_MAX = 4000;
export const MAX_AVISO_FILES = 5;
/** The feed image is scaled down to this width (pixels); the original is kept. */
export const AVISO_FEED_IMAGE_WIDTH = 1080;
/** Roles a post can be limited to. personal_CATT always sees every post. */
export const AVISO_AUDIENCES = ["alumno", "profesor", "director_externo"] as const;
export type AvisoAudience = (typeof AVISO_AUDIENCES)[number];

const title = z.string().trim().min(1).max(AVISO_TITLE_MAX);
const body = z.string().trim().max(AVISO_BODY_MAX);
const audience = z
  .array(z.enum(AVISO_AUDIENCES))
  .max(AVISO_AUDIENCES.length)
  .transform((a) => [...new Set(a)]);

/** `audience` empty = every role. */
export const createAvisoRequestSchema = z.object({
  title,
  body: body.default(""),
  audience: audience.default([]),
  pinned: z.boolean().default(false),
  /** Last day readers see it. */
  expiresOn: isoDateSchema.nullable().default(null),
  /** An image uploaded with `POST /archivos?kind=image`. */
  imageId: z.uuid().nullable().default(null),
  /** PDFs uploaded with `POST /archivos`. */
  archivoIds: z.array(z.uuid()).max(MAX_AVISO_FILES).default([]),
  /** Tell the audience (inbox and push). Only when publishing. */
  notify: z.boolean().default(false),
});
export type CreateAvisoRequest = z.input<typeof createAvisoRequestSchema>;

/** Only the fields sent change; `archivoIds` is the whole new list of PDFs. */
export const updateAvisoRequestSchema = z
  .object({
    title: title.optional(),
    body: body.optional(),
    audience: audience.optional(),
    pinned: z.boolean().optional(),
    expiresOn: isoDateSchema.nullable().optional(),
    imageId: z.uuid().nullable().optional(),
    archivoIds: z.array(z.uuid()).max(MAX_AVISO_FILES).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nada que actualizar" });
export type UpdateAvisoRequest = z.input<typeof updateAvisoRequestSchema>;

export const avisoListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  offset: z.coerce.number().int().min(0).default(0),
  /** personal_CATT only: include expired posts and show every audience. */
  manage: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});
export type AvisoListQuery = z.input<typeof avisoListQuerySchema>;

export const avisoSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  audience: z.array(z.enum(AVISO_AUDIENCES)),
  pinned: z.boolean(),
  expiresOn: isoDateSchema.nullable(),
  expired: z.boolean(),
  author: personRefSchema,
  createdAt: z.string(),
  /** Null when the post was never changed after publishing. */
  editedAt: z.string().nullable(),
  /** The copy scaled for the feed; `imageId` is the original, served on demand. */
  image: z.object({ feed: archivoSchema, original: archivoSchema }).nullable(),
  archivos: z.array(archivoSchema),
});
export type Aviso = z.infer<typeof avisoSchema>;

export const avisoPageSchema = z.object({
  items: z.array(avisoSchema),
  nextOffset: z.number().int().nullable(),
});
export type AvisoPage = z.infer<typeof avisoPageSchema>;
