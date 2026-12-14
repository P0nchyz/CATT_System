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
  Put,
  Query,
  UseInterceptors,
} from "@nestjs/common";
import { PersonPhotosInterceptor } from "../profile/index.js";
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  alumnoListQuerySchema,
  alumnoPageSchema,
  alumnoProgressSchema,
  grupoDetailSchema,
  replaceTitularRequestSchema,
  grupoInputSchema,
  grupoListQuerySchema,
  grupoListSchema,
  myGruposSchema,
  pendingPlacementSchema,
  responsibilitiesSchema,
  resultadosSchema,
  setResultadosRequestSchema,
  placeProtocoloRequestSchema,
  profesorOptionsSchema,
  updateEjecucionRequestSchema,
  updateGrupoRequestSchema,
  type AlumnoPage,
  type AlumnoProgress,
  type GrupoDetail,
  type GrupoList,
  type MyGrupos,
  type PendingPlacement,
  type Responsibilities,
  type Resultados,
  type ProfesorOptions,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import { protocoloAsHttp } from "../protocolo/index.js";
import { DirectoryService } from "./directory.service.js";
import { EjecucionService } from "./ejecucion.service.js";
import { GrupoService } from "./grupo.service.js";
import { ResultadoService } from "./resultado.service.js";
import { asHttp } from "./seguimiento.errors.js";

/** Both services throw their own errors (and the protocolo's): turn them all into HTTP ones. */
const http = <T>(fn: () => Promise<T>) => protocoloAsHttp(() => asHttp(fn));

/** Groups and the placement of protocolos in them. personal_CATT only. */
@ApiTags("grupos")
@Roles("PERSONAL_CATT")
@UseInterceptors(PersonPhotosInterceptor)
@Controller("admin")
export class AdminGruposController {
  constructor(
    private readonly grupos: GrupoService,
    private readonly ejecuciones: EjecucionService,
  ) {}

  @ApiOperation({ summary: "Groups, optionally of one period" })
  @ApiOkResponse({ schema: zodSchema(grupoListSchema) })
  @Get("grupos")
  list(@Query() query: unknown): Promise<GrupoList> {
    return this.grupos.list(grupoListQuerySchema.parse(query).periodoId);
  }

  @ApiOperation({ summary: "Active profesores (to pick a titular or a seguimiento)" })
  @ApiOkResponse({ schema: zodSchema(profesorOptionsSchema) })
  @Get("grupos/profesores")
  profesores(): Promise<ProfesorOptions> {
    return this.grupos.profesores();
  }

  @ApiOperation({ summary: "Protocolos waiting for a group, with the stage each needs" })
  @ApiOkResponse({ schema: zodSchema(pendingPlacementSchema) })
  @Get("grupos/pendientes")
  pending(): Promise<PendingPlacement> {
    return this.ejecuciones.pending();
  }

  @ApiOperation({ summary: "A group with the protocolos placed in it" })
  @ApiOkResponse({ schema: zodSchema(grupoDetailSchema) })
  @Get("grupos/:id")
  detail(@Param("id", ParseUUIDPipe) id: string): Promise<GrupoDetail> {
    return http(() => this.grupos.get(id));
  }

  @ApiOperation({ summary: "Create a group (draft)" })
  @ApiCreatedResponse({ schema: zodSchema(grupoDetailSchema) })
  @Post("grupos")
  async create(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<GrupoDetail> {
    const id = await http(() => this.grupos.create(me.userId, grupoInputSchema.parse(body)));
    return http(() => this.grupos.get(id));
  }

  @ApiOperation({ summary: "Edit a group (stage, period and titular are fixed once used)" })
  @Patch("grupos/:id")
  async update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<GrupoDetail> {
    await http(() => this.grupos.update(me.userId, id, updateGrupoRequestSchema.parse(body)));
    return http(() => this.grupos.get(id));
  }

  @ApiOperation({ summary: "Put another profesor at the head of a group (until it finishes)" })
  @Put("grupos/:id/titular")
  async replaceTitular(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<GrupoDetail> {
    const { titularId } = replaceTitularRequestSchema.parse(body);
    await http(() => this.grupos.replaceTitular(me.userId, id, titularId));
    return http(() => this.grupos.get(id));
  }

  @ApiOperation({ summary: "Delete a draft group without protocolos" })
  @HttpCode(204)
  @Delete("grupos/:id")
  async remove(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext) {
    await http(() => this.grupos.remove(me.userId, id));
  }

  @ApiOperation({ summary: "Publish a group: the stage of the placed protocolos starts" })
  @HttpCode(200)
  @Post("grupos/:id/publish")
  async publish(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<GrupoDetail> {
    await http(() => this.grupos.publish(me.userId, id));
    return http(() => this.grupos.get(id));
  }

  @ApiOperation({ summary: "Place a protocolo in the group, with its seguimiento" })
  @ApiCreatedResponse({ schema: zodSchema(grupoDetailSchema) })
  @Post("grupos/:id/protocolos")
  place(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<GrupoDetail> {
    return http(() =>
      this.ejecuciones.place(me.userId, id, placeProtocoloRequestSchema.parse(body)),
    );
  }

  @ApiOperation({
    summary: "Move a placed protocolo to another group and/or change its seguimiento",
  })
  @Patch("ejecuciones/:id")
  updateEjecucion(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<GrupoDetail> {
    return http(() =>
      this.ejecuciones.update(me.userId, id, updateEjecucionRequestSchema.parse(body)),
    );
  }

  @ApiOperation({ summary: "Take a protocolo out of a group that has not started" })
  @Delete("ejecuciones/:id")
  unplace(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<GrupoDetail> {
    return http(() => this.ejecuciones.remove(me.userId, id));
  }
}

/** What a profesor heads (titular) and follows (seguimiento). */
@ApiTags("grupos")
@Controller("grupos")
export class GruposController {
  constructor(private readonly grupos: GrupoService) {}

  @ApiOperation({ summary: "Groups I head and protocolos I follow" })
  @ApiOkResponse({ schema: zodSchema(myGruposSchema) })
  @Roles("PROFESOR")
  @Get("mine")
  mine(@CurrentUser() me: AuthContext): Promise<MyGrupos> {
    return this.grupos.mine(me.userId);
  }

  @ApiOperation({ summary: "A group I head, with the protocolos in it" })
  @ApiOkResponse({ schema: zodSchema(grupoDetailSchema) })
  @Roles("PROFESOR")
  @Get(":id")
  detail(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<GrupoDetail> {
    return http(() => this.grupos.getAsTitular(me.userId, id));
  }
}

/** The results of a stage (`:id` is the execution) and its finalization. */
@ApiTags("grupos")
@Controller("ejecuciones/:id")
export class EjecucionesController {
  constructor(private readonly resultados: ResultadoService) {}

  @ApiOperation({ summary: "The grades of the stage that I may see" })
  @ApiOkResponse({ schema: zodSchema(resultadosSchema) })
  @Get("resultados")
  get(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext): Promise<Resultados> {
    return http(() => this.resultados.get(me, id));
  }

  @ApiOperation({ summary: "Enter the seguimiento or presentation grades I own" })
  @ApiOkResponse({ schema: zodSchema(resultadosSchema) })
  @Put("resultados")
  set(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<Resultados> {
    return http(() => this.resultados.set(me, id, setResultadosRequestSchema.parse(body)));
  }

  @ApiOperation({ summary: "The titular finalizes the stage (irreversible)" })
  @ApiOkResponse({ schema: zodSchema(resultadosSchema) })
  @Post("finalize")
  finalize(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<Resultados> {
    return http(() => this.resultados.finalize(me, id));
  }
}

/** What personal looks at: the alumnos with their track and progress, and a profesor's duties. */
@ApiTags("admin")
@Roles("PERSONAL_CATT")
@Controller("admin")
export class AdminDirectoryController {
  constructor(private readonly directory: DirectoryService) {}

  @ApiOperation({ summary: "Alumnos: account state, track, protocolo and stage" })
  @ApiOkResponse({ schema: zodSchema(alumnoPageSchema) })
  @Get("alumnos")
  alumnos(@Query() query: unknown): Promise<AlumnoPage> {
    return http(() => this.directory.alumnos(alumnoListQuerySchema.parse(query)));
  }

  @ApiOperation({ summary: "One alumno with every attempt (grades and results)" })
  @ApiOkResponse({ schema: zodSchema(alumnoProgressSchema) })
  @Get("alumnos/:userId")
  progress(@Param("userId", ParseUUIDPipe) userId: string): Promise<AlumnoProgress> {
    return http(() => this.directory.progress(userId));
  }

  @ApiOperation({ summary: "What a profesor is still responsible for" })
  @ApiOkResponse({ schema: zodSchema(responsibilitiesSchema) })
  @Get("users/:userId/responsibilities")
  responsibilities(@Param("userId", ParseUUIDPipe) userId: string): Promise<Responsibilities> {
    return this.directory.responsibilities(userId);
  }
}
