import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  academiaDetailSchema,
  academiaListSchema,
  addMiembroRequestSchema,
  profesorDirectorySchema,
  type AcademiaDetail,
  type AcademiaList,
  type ProfesorDirectory,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import { IdentityService } from "../identity/index.js";
import { asHttp } from "./academia.errors.js";
import { AcademiaService } from "./academia.service.js";

/** Read access for everyone logged in, plus member management for each academia's jefe. */
@ApiTags("academias")
@Controller()
export class AcademiasController {
  constructor(
    private readonly academias: AcademiaService,
    private readonly identity: IdentityService,
  ) {}

  @ApiOperation({ summary: "Every academia, with its jefe and member count" })
  @ApiOkResponse({ schema: zodSchema(academiaListSchema) })
  @Get("academias")
  async list(): Promise<AcademiaList> {
    return { items: await this.academias.list() };
  }

  @ApiOperation({ summary: "One academia with its members" })
  @ApiOkResponse({ schema: zodSchema(academiaDetailSchema) })
  @Get("academias/:id")
  detail(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<AcademiaDetail> {
    return asHttp(() => this.academias.get(id, me.userId));
  }

  @ApiOperation({ summary: "Every profesor (id and name), for the member and jefe pickers" })
  @ApiOkResponse({ schema: zodSchema(profesorDirectorySchema) })
  @Get("profesores")
  async profesores(): Promise<ProfesorDirectory> {
    return { items: await this.identity.listProfesorDirectory() };
  }

  @ApiOperation({ summary: "Add a member. Only the academia's jefe" })
  @Roles("PROFESOR")
  @HttpCode(204)
  @Post("academias/:id/miembros")
  async addMiembro(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ) {
    const { profesorId } = addMiembroRequestSchema.parse(body);
    await asHttp(() => this.academias.addMiembro(me.userId, id, profesorId));
  }

  @ApiOperation({ summary: "Remove a member (not the jefe). Only the academia's jefe" })
  @Roles("PROFESOR")
  @HttpCode(204)
  @Delete("academias/:id/miembros/:profesorId")
  async removeMiembro(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("profesorId", ParseUUIDPipe) profesorId: string,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() => this.academias.removeMiembro(me.userId, id, profesorId));
  }
}
