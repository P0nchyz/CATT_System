import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { StorageModule } from "../../shared/storage/index.js";
import { ArchivoService } from "./archivo.service.js";
import { ArchivosController } from "./archivos.controller.js";

@Module({
  imports: [AuditModule, StorageModule],
  controllers: [ArchivosController],
  providers: [ArchivoService],
  exports: [ArchivoService],
})
export class ArchivoModule {}
