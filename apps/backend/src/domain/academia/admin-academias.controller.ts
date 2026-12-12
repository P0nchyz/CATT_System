import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from "@nestjs/common";
import { ApiCreatedResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  academiaDetailSchema,
  createAcademiaRequestSchema,
  renameAcademiaRequestSchema,
  setJefeRequestSchema,
  type AcademiaDetail,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import { asHttp } from "./academia.errors.js";
import { AcademiaService } from "./academia.service.js";

/** Creating and administering academias. personal_CATT only; members are the jefe's business. */
@ApiTags("admin")
@Roles("PERSONAL_CATT")
@Controller("admin/academias")
export class AdminAcademiasController {
  constructor(private readonly academias: AcademiaService) {}

  @ApiOperation({ summary: "Create an academia, optionally with its first jefe" })
  @ApiCreatedResponse({ schema: zodSchema(academiaDetailSchema) })
  @Post()
  async create(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<AcademiaDetail> {
    const input = createAcademiaRequestSchema.parse(body);
    const academia = await asHttp(() => this.academias.create(me.userId, input));
    return asHttp(() => this.academias.get(academia.id, me.userId));
  }

  @ApiOperation({ summary: "Rename an academia" })
  @Patch(":id")
  async rename(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<AcademiaDetail> {
    const { nombre } = renameAcademiaRequestSchema.parse(body);
    await asHttp(() => this.academias.rename(me.userId, id, nombre));
    return asHttp(() => this.academias.get(id, me.userId));
  }

  @ApiOperation({ summary: "Delete an academia and its memberships (irreversible)" })
  @HttpCode(204)
  @Delete(":id")
  async remove(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext) {
    await asHttp(() => this.academias.remove(me.userId, id));
  }

  @ApiOperation({ summary: "Assign the jefe (also makes them a member)" })
  @HttpCode(204)
  @Put(":id/jefe")
  async setJefe(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ) {
    const { profesorId } = setJefeRequestSchema.parse(body);
    await asHttp(() => this.academias.setJefe(me.userId, id, profesorId));
  }

  @ApiOperation({ summary: "Leave the academia without a jefe (the former jefe stays a member)" })
  @HttpCode(204)
  @Delete(":id/jefe")
  async clearJefe(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext) {
    await asHttp(() => this.academias.clearJefe(me.userId, id));
  }
}
