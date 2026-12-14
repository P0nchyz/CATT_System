import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseInterceptors,
} from "@nestjs/common";
import { PersonPhotosInterceptor } from "../profile/index.js";
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  addPropuestaFileRequestSchema,
  answerConsultaRequestSchema,
  consultaListSchema,
  createConsultaRequestSchema,
  createPropuestaRequestSchema,
  propuestaDetailSchema,
  propuestaListSchema,
  updatePropuestaRequestSchema,
  type ConsultaList,
  type PropuestaDetail,
  type PropuestaList,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import { asHttp } from "./propuesta.errors.js";
import { PropuestaService } from "./propuesta.service.js";

/** Static routes first, so `:id` does not swallow them. */
@ApiTags("propuestas")
@UseInterceptors(PersonPhotosInterceptor)
@Controller()
export class PropuestasController {
  constructor(private readonly propuestas: PropuestaService) {}

  @ApiOperation({ summary: "Every proposal that is not archived" })
  @ApiOkResponse({ schema: zodSchema(propuestaListSchema) })
  @Get("propuestas")
  list(): Promise<PropuestaList> {
    return this.propuestas.list();
  }

  @ApiOperation({ summary: "My proposals, with their waiting inquiries" })
  @ApiOkResponse({ schema: zodSchema(propuestaListSchema) })
  @Roles("PROFESOR")
  @Get("propuestas/mine")
  mine(@CurrentUser() me: AuthContext): Promise<PropuestaList> {
    return this.propuestas.mine(me.userId);
  }

  @ApiOperation({ summary: "My inquiries (alumno)" })
  @ApiOkResponse({ schema: zodSchema(consultaListSchema) })
  @Roles("ALUMNO")
  @Get("consultas/mine")
  async myConsultas(@CurrentUser() me: AuthContext): Promise<ConsultaList> {
    return { items: await this.propuestas.myConsultas(me.userId) };
  }

  @ApiOperation({ summary: "Create a proposal" })
  @ApiCreatedResponse({ schema: zodSchema(propuestaDetailSchema) })
  @Roles("PROFESOR")
  @Post("propuestas")
  async create(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<PropuestaDetail> {
    const id = await this.propuestas.create(me.userId, createPropuestaRequestSchema.parse(body));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "A proposal (archived ones only for their owner and personal)" })
  @ApiOkResponse({ schema: zodSchema(propuestaDetailSchema) })
  @Get("propuestas/:id")
  detail(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext) {
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Edit title and description" })
  @Roles("PROFESOR")
  @Patch("propuestas/:id")
  async update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    await asHttp(() =>
      this.propuestas.update(me.userId, id, updatePropuestaRequestSchema.parse(body)),
    );
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Withdraw the proposal (closes its open inquiries)" })
  @Roles("PROFESOR")
  @Post("propuestas/:id/archive")
  async archive(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext) {
    await asHttp(() => this.propuestas.archive(me.userId, id));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Open an archived proposal again" })
  @Roles("PROFESOR")
  @Post("propuestas/:id/unarchive")
  async unarchive(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext) {
    await asHttp(() => this.propuestas.unarchive(me.userId, id));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Attach a PDF uploaded through POST /archivos (up to five)" })
  @Roles("PROFESOR")
  @Post("propuestas/:id/archivos")
  async addFile(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    const { archivoId } = addPropuestaFileRequestSchema.parse(body);
    await asHttp(() => this.propuestas.addFile(me.userId, id, archivoId));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Remove (and delete) a file of the proposal" })
  @Roles("PROFESOR")
  @Delete("propuestas/:id/archivos/:archivoId")
  async removeFile(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("archivoId", ParseUUIDPipe) archivoId: string,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    await asHttp(() => this.propuestas.removeFile(me.userId, id, archivoId));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Send an inquiry: why you would like to implement it" })
  @Roles("ALUMNO")
  @Post("propuestas/:id/consultas")
  async inquire(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    const { message } = createConsultaRequestSchema.parse(body);
    await asHttp(() => this.propuestas.inquire(me.userId, id, message));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Withdraw my inquiry" })
  @Roles("ALUMNO")
  @Post("propuestas/:id/consultas/withdraw")
  async withdraw(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    await asHttp(() => this.propuestas.withdraw(me.userId, id));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Accept an inquiry (also reverses a denial)" })
  @Roles("PROFESOR")
  @HttpCode(200)
  @Post("propuestas/:id/consultas/:consultaId/accept")
  async accept(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("consultaId", ParseUUIDPipe) consultaId: string,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    await asHttp(() => this.propuestas.accept(me.userId, id, consultaId));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Deny an inquiry, optionally with a message" })
  @Roles("PROFESOR")
  @HttpCode(200)
  @Post("propuestas/:id/consultas/:consultaId/deny")
  async deny(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("consultaId", ParseUUIDPipe) consultaId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    const { message } = answerConsultaRequestSchema.parse(body ?? {});
    await asHttp(() => this.propuestas.deny(me.userId, id, consultaId, message));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Pick an accepted inquiry: its student may start the draft" })
  @Roles("PROFESOR")
  @HttpCode(200)
  @Post("propuestas/:id/consultas/:consultaId/select")
  async select(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("consultaId", ParseUUIDPipe) consultaId: string,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    await asHttp(() => this.propuestas.select(me.userId, id, consultaId));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "Take the selection back (only before the draft exists)" })
  @Roles("PROFESOR")
  @HttpCode(200)
  @Post("propuestas/:id/consultas/:consultaId/unselect")
  async unselect(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("consultaId", ParseUUIDPipe) consultaId: string,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    await asHttp(() => this.propuestas.unselect(me.userId, id, consultaId));
    return asHttp(() => this.propuestas.get(id, me));
  }

  @ApiOperation({ summary: "End an accepted inquiry, optionally with a message" })
  @Roles("PROFESOR")
  @HttpCode(200)
  @Post("propuestas/:id/consultas/:consultaId/close")
  async close(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("consultaId", ParseUUIDPipe) consultaId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<PropuestaDetail> {
    const { message } = answerConsultaRequestSchema.parse(body ?? {});
    await asHttp(() => this.propuestas.close(me.userId, id, consultaId, message));
    return asHttp(() => this.propuestas.get(id, me));
  }
}
