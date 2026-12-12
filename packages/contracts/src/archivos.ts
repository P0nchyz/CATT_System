import { z } from "zod";

/** Every uploaded file is at most this size. */
export const MAX_ARCHIVO_BYTES = 10 * 1024 * 1024;

/** Multipart field name of the upload (`POST /archivos`). */
export const ARCHIVO_FIELD = "file";

/** What may be uploaded: PDFs (the default), or images for avatars and message attachments. */
export const ARCHIVO_KINDS = ["pdf", "image"] as const;
export type ArchivoKind = (typeof ARCHIVO_KINDS)[number];
export const uploadQuerySchema = z.object({ kind: z.enum(ARCHIVO_KINDS).default("pdf") });

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const archivoSchema = z.object({
  id: z.string(),
  filename: z.string(),
  size: z.number().int(),
  contentType: z.string(),
});
export type Archivo = z.infer<typeof archivoSchema>;
