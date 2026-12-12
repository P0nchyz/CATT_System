import { z } from "zod";

/** Every uploaded file is a PDF of at most this size. */
export const MAX_ARCHIVO_BYTES = 10 * 1024 * 1024;

/** Multipart field name of the upload (`POST /archivos`). */
export const ARCHIVO_FIELD = "file";

export const archivoSchema = z.object({
  id: z.string(),
  filename: z.string(),
  size: z.number().int(),
});
export type Archivo = z.infer<typeof archivoSchema>;
