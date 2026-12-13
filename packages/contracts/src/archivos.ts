import { z } from "zod";

/** Every uploaded file is at most this size. */
export const MAX_ARCHIVO_BYTES = 10 * 1024 * 1024;

/** Multipart field name of the upload (`POST /archivos`). */
export const ARCHIVO_FIELD = "file";

/**
 * What may be uploaded: PDFs (the default), images for avatars and message attachments, or
 * documents for the channel of a group: a PDF, an image, an Office file (current or legacy), a zip
 * or a plain-text file. The content decides, never the name.
 */
export const ARCHIVO_KINDS = ["pdf", "image", "document"] as const;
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
