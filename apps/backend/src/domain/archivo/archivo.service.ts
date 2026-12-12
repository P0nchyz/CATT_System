import { randomUUID, createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client.js";
import { MAX_ARCHIVO_BYTES, type Archivo } from "@CATT_System/contracts";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { ApiHttpException } from "../../shared/http/index.js";
import { StorageService } from "../../shared/storage/index.js";

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
}

/** Lets a domain that owns files decide who may read them (keeps this module free of cycles). */
export type FileReader = (userId: string, archivoId: string) => Promise<boolean>;

const PDF_MAGIC = Buffer.from("%PDF-");

const invalid = (title: string) => new ApiHttpException(400, "validation_failed", title);

/** Names come from the browser: keep the base name, drop control characters, cap the length. */
function cleanName(raw: string) {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const printable = [...base].filter((c) => c.charCodeAt(0) > 0x1f && c.charCodeAt(0) !== 0x7f);
  return printable.join("").trim().slice(0, 200) || "documento.pdf";
}

/**
 * Stores uploaded PDFs in object storage (bytes) and the database (metadata). A file is
 * uploaded first and attached later by whatever owns it, which decides who may read it.
 * The uploader and personal_CATT can always download; owners register extra readers.
 */
@Injectable()
export class ArchivoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  private readonly readers: FileReader[] = [];

  registerReader(reader: FileReader) {
    this.readers.push(reader);
  }

  async upload(userId: string, file: UploadedFile | undefined): Promise<Archivo> {
    if (!file) throw invalid("Falta el archivo");
    const { buffer } = file;
    if (buffer.length === 0) throw invalid("El archivo está vacío");
    if (buffer.length > MAX_ARCHIVO_BYTES) {
      throw new ApiHttpException(413, "bad_request", "El archivo supera los 10 MB");
    }
    // Content, not the name or the client's content type, decides what a PDF is.
    if (!buffer.subarray(0, 1024).includes(PDF_MAGIC)) throw invalid("El archivo debe ser un PDF");

    const key = `archivos/${randomUUID()}`;
    await this.storage.put(key, buffer, "application/pdf");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.archivo.create({
          data: {
            key,
            filename: cleanName(file.originalname),
            size: buffer.length,
            sha256: createHash("sha256").update(buffer).digest("hex"),
            uploadedById: userId,
          },
        });
        await this.audit.record(tx, {
          actorId: userId,
          action: "archivo.uploaded",
          entityType: "archivo",
          entityId: row.id,
          metadata: { filename: row.filename, size: row.size },
        });
        return { id: row.id, filename: row.filename, size: row.size };
      });
    } catch (error) {
      await this.storage.delete(key).catch(() => undefined);
      throw error;
    }
  }

  /** The bytes of a file the caller may read, or 404 (never reveals that it exists). */
  async download(userId: string, isStaff: boolean, id: string) {
    const row = await this.prisma.archivo.findUnique({ where: { id } });
    const allowed =
      !!row &&
      (row.uploadedById === userId ||
        isStaff ||
        (await Promise.all(this.readers.map((r) => r(userId, id)))).some(Boolean));
    if (!row || !allowed) throw new ApiHttpException(404, "not_found", "Archivo no encontrado");
    return { filename: row.filename, body: await this.storage.get(row.key) };
  }

  /** Who uploaded it, or null if there is no such file. */
  async uploader(id: string): Promise<string | null> {
    return (await this.prisma.archivo.findUnique({ where: { id } }))?.uploadedById ?? null;
  }

  /** Deletes the row inside the caller's transaction; returns the storage key to purge afterwards. */
  async discard(tx: Prisma.TransactionClient, id: string): Promise<string | null> {
    const row = await tx.archivo.findUnique({ where: { id } });
    if (!row) return null;
    await tx.archivo.delete({ where: { id } });
    return row.key;
  }

  /** Removes stored bytes once the transaction that discarded them committed. Never throws. */
  async purge(keys: (string | null)[]) {
    await Promise.all(
      keys
        .filter((k): k is string => !!k)
        .map((k) => this.storage.delete(k).catch(() => undefined)),
    );
  }
}
