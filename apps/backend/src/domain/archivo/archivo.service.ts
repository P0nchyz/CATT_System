import { randomUUID, createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import sharp from "sharp";
import type { Prisma } from "../../generated/prisma/client.js";
import { MAX_ARCHIVO_BYTES, type Archivo, type ArchivoKind } from "@CATT_System/contracts";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { ApiHttpException } from "../../shared/http/index.js";
import { StorageService } from "../../shared/storage/index.js";

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
}

/** Lets a domain that owns files decide who may read them (keeps this module free of cycles). */
export type FileUsage = (tx: Prisma.TransactionClient, archivoId: string) => Promise<boolean>;
export type FileReader = (userId: string, archivoId: string) => Promise<boolean>;

const PDF_MAGIC = Buffer.from("%PDF-");
const PDF = "application/pdf";

/** The type of an image, read from its first bytes; null when it is not a supported image. */
function imageType(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (
    b.subarray(0, 4).toString("latin1") === "RIFF" &&
    b.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/**
 * What a channel document is, from its first bytes: a PDF, an image, a zip container (zip, and the
 * current Office and OpenDocument files, which are zips), a legacy Office file, or plain text
 * (valid UTF-8 with no control bytes). Null for anything else.
 */
function documentType(b: Buffer): string | null {
  if (b.subarray(0, 1024).includes(PDF_MAGIC)) return PDF;
  const image = imageType(b);
  if (image) return image;
  if (b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    return "application/zip";
  }
  if (b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
    return "application/x-cfb";
  }
  const head = b.subarray(0, 8192);
  const text = head.every((c) => c >= 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c >= 0x80);
  if (text && !new TextDecoder("utf-8").decode(head, { stream: true }).includes("\uFFFD")) {
    return "text/plain";
  }
  return null;
}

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
  private readonly usages: FileUsage[] = [];

  /** Domains say when a file is attached to something of theirs; attaching again is refused then. */
  registerUsage(usage: FileUsage) {
    this.usages.push(usage);
  }

  async isUsed(tx: Prisma.TransactionClient, archivoId: string): Promise<boolean> {
    return (await Promise.all(this.usages.map((u) => u(tx, archivoId)))).some(Boolean);
  }

  registerReader(reader: FileReader) {
    this.readers.push(reader);
  }

  async upload(
    userId: string,
    file: UploadedFile | undefined,
    kind: ArchivoKind = "pdf",
  ): Promise<Archivo> {
    if (!file) throw invalid("Falta el archivo");
    const { buffer } = file;
    if (buffer.length === 0) throw invalid("El archivo está vacío");
    if (buffer.length > MAX_ARCHIVO_BYTES) {
      throw new ApiHttpException(413, "bad_request", "El archivo supera los 10 MB");
    }
    // Content, not the name or the client's content type, decides what a PDF is.
    let contentType = PDF;
    if (kind === "image") {
      const detected = imageType(buffer);
      if (!detected) throw invalid("La imagen debe ser PNG, JPEG o WebP");
      contentType = detected;
    } else if (kind === "document") {
      const detected = documentType(buffer);
      if (!detected) {
        throw invalid("El archivo debe ser PDF, imagen, Office, zip o texto");
      }
      contentType = detected;
    } else if (!buffer.subarray(0, 1024).includes(PDF_MAGIC)) {
      throw invalid("El archivo debe ser un PDF");
    }

    return this.save(userId, cleanName(file.originalname), contentType, buffer);
  }

  /**
   * A smaller WebP copy of an image (at most `width` pixels wide, never enlarged, EXIF rotation
   * applied), stored as a file of its own. The original is left as it is.
   */
  async rendition(userId: string, sourceId: string, width: number): Promise<Archivo> {
    const source = await this.prisma.archivo.findUnique({ where: { id: sourceId } });
    if (!source || !source.contentType.startsWith("image/")) {
      throw invalid("La imagen no es válida");
    }
    let buffer: Buffer;
    try {
      buffer = await sharp(await this.storage.get(source.key), { limitInputPixels: 50_000_000 })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
    } catch {
      throw invalid("No se pudo procesar la imagen");
    }
    const name = `${source.filename.replace(/\.[^.]*$/, "")}.webp`;
    return this.save(userId, name, "image/webp", buffer);
  }

  private async save(
    userId: string,
    filename: string,
    contentType: string,
    buffer: Buffer,
  ): Promise<Archivo> {
    const key = `archivos/${randomUUID()}`;
    await this.storage.put(key, buffer, contentType);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.archivo.create({
          data: {
            key,
            filename: filename,
            contentType,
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
        return { id: row.id, filename: row.filename, size: row.size, contentType };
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
    return {
      filename: row.filename,
      contentType: row.contentType,
      body: await this.storage.get(row.key),
    };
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
