import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiConsumes, ApiCreatedResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import {
  ARCHIVO_FIELD,
  MAX_ARCHIVO_BYTES,
  archivoSchema,
  type Archivo,
  uploadQuerySchema,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, type AuthContext } from "../../shared/security/index.js";
import { ArchivoService, type UploadedFile as Upload } from "./archivo.service.js";

@ApiTags("archivos")
@Controller("archivos")
export class ArchivosController {
  constructor(private readonly archivos: ArchivoService) {}

  @ApiOperation({
    summary:
      "Upload a PDF (default) or, with ?kind=image, a PNG/JPEG/WebP (up to 10 MB). Attach it by id",
  })
  @ApiConsumes("multipart/form-data")
  @ApiCreatedResponse({ schema: zodSchema(archivoSchema) })
  @UseInterceptors(
    // One byte of slack so the service, not multer, reports an oversized file.
    FileInterceptor(ARCHIVO_FIELD, { limits: { fileSize: MAX_ARCHIVO_BYTES + 1, files: 1 } }),
  )
  @Post()
  upload(
    @UploadedFile() file: Upload | undefined,
    @Query() query: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<Archivo> {
    return this.archivos.upload(me.userId, file, uploadQuerySchema.parse(query).kind);
  }

  @ApiOperation({ summary: "Download a PDF the caller may read" })
  @Get(":id")
  async download(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
    @Res() res: Response,
  ) {
    const { filename, contentType, body } = await this.archivos.download(
      me.userId,
      me.type === "PERSONAL_CATT",
      id,
    );
    res
      .status(200)
      .set({
        "content-type": contentType,
        "content-length": String(body.length),
        // Images are shown in place (avatars); everything else is downloaded.
        "content-disposition": `${contentType.startsWith("image/") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      })
      .end(body);
  }
}
