import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  type PipeTransform,
  UseInterceptors,
} from "@nestjs/common";
import { PersonPhotosInterceptor } from "../profile/index.js";
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  approveFormatRequestSchema,
  dictamenRequestSchema,
  evaluateRequestSchema,
  assignSinodalRequestSchema,
  setSlotAcademiaRequestSchema,
  sinodalQueueSchema,
  SINODAL_SLOTS,
  type SinodalQueue,
  externoChoiceListSchema,
  externoLookupQuerySchema,
  externoLookupSchema,
  INVITATION_PAGE_PATH,
  invitationIssuedSchema,
  protocoloListQuerySchema,
  replaceDirectorRequestSchema,
  rejectFormatRequestSchema,
  type ExternoChoiceList,
  type ExternoLookup,
  type InvitationIssued,
  alumnoSearchSchema,
  createProtocoloRequestSchema,
  inviteAlumnoRequestSchema,
  leaveProtocoloRequestSchema,
  myProtocoloSchema,
  profesorChoiceListSchema,
  protocoloDetailSchema,
  protocoloInvitationListSchema,
  protocoloSummaryListSchema,
  searchAlumnosQuerySchema,
  setDirectoresRequestSchema,
  setFormatoRequestSchema,
  updateProtocoloRequestSchema,
  type AlumnoSearch,
  type ProfesorChoiceList,
  type ProtocoloDetail,
  type ProtocoloInvitationList,
  type ProtocoloSummaryList,
} from "@CATT_System/contracts";
import { z } from "zod";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import { asHttp as identityAsHttp } from "../identity/index.js";
import { asHttp } from "./protocolo.errors.js";
import { ProtocoloEvaluacionService } from "./protocolo.evaluacion.service.js";
import { ProtocoloSinodalService } from "./protocolo.sinodal.service.js";
import { ProtocoloReviewService } from "./protocolo.review.service.js";
import { ProtocoloService } from "./protocolo.service.js";

const slotPipe: PipeTransform<string, number> = {
  transform(value) {
    const slot = Number(value);
    if (!(SINODAL_SLOTS as readonly number[]).includes(slot)) {
      throw new BadRequestException("Lugar de sinodal no válido");
    }
    return slot;
  },
};

/**
 * A student team's protocolo. Writes are for alumnos who belong to it (and only while it is a
 * draft); reading is for its members, its directores and personal_CATT.
 * Static routes come first so `:id` does not swallow them.
 */
@ApiTags("protocolos")
@UseInterceptors(PersonPhotosInterceptor)
@Controller("protocolos")
export class ProtocolosController {
  constructor(
    private readonly protocolos: ProtocoloService,
    private readonly review: ProtocoloReviewService,
    private readonly sinodales: ProtocoloSinodalService,
    private readonly evaluacion: ProtocoloEvaluacionService,
  ) {}

  @ApiOperation({ summary: "Every protocolo, optionally in one state (personal_CATT)" })
  @ApiOkResponse({ schema: zodSchema(protocoloSummaryListSchema) })
  @Roles("PERSONAL_CATT")
  @Get()
  list(@Query() query: unknown): Promise<ProtocoloSummaryList> {
    return this.protocolos.list(protocoloListQuerySchema.parse(query).state);
  }

  @ApiOperation({ summary: "Sinodal slots I can act on (as jefe) or volunteer for" })
  @ApiOkResponse({ schema: zodSchema(sinodalQueueSchema) })
  @Roles("PROFESOR")
  @Get("sinodales/queue")
  sinodalQueue(@CurrentUser() me: AuthContext): Promise<SinodalQueue> {
    return this.sinodales.queue(me.userId);
  }

  @ApiOperation({ summary: "Directores externos with an account (name and email)" })
  @ApiOkResponse({ schema: zodSchema(externoChoiceListSchema) })
  @Roles("ALUMNO")
  @Get("directores/externos")
  externos(): Promise<ExternoChoiceList> {
    return this.protocolos.externoChoices();
  }

  @ApiOperation({ summary: "Find a registered director externo by cédula (name and email)" })
  @ApiOkResponse({ schema: zodSchema(externoLookupSchema) })
  @Roles("ALUMNO")
  @Get("directores/externos/lookup")
  lookupExterno(@Query() query: unknown): Promise<ExternoLookup> {
    return this.protocolos.lookupExterno(externoLookupQuerySchema.parse(query).cedula);
  }

  @ApiOperation({ summary: "My protocolo, or null if I am not in one" })
  @ApiOkResponse({ schema: zodSchema(myProtocoloSchema) })
  @Roles("ALUMNO")
  @Get("mine")
  async mine(@CurrentUser() me: AuthContext) {
    return { protocolo: await this.protocolos.mine(me.userId) };
  }

  @ApiOperation({ summary: "Protocolos where I am a director" })
  @ApiOkResponse({ schema: zodSchema(protocoloSummaryListSchema) })
  @Roles("PROFESOR", "DIRECTOR_EXTERNO")
  @Get("directed")
  directed(@CurrentUser() me: AuthContext): Promise<ProtocoloSummaryList> {
    return this.protocolos.directed(me.userId);
  }

  @ApiOperation({ summary: "Invitations to join a draft that I have received" })
  @ApiOkResponse({ schema: zodSchema(protocoloInvitationListSchema) })
  @Roles("ALUMNO")
  @Get("invitations")
  invitations(@CurrentUser() me: AuthContext): Promise<ProtocoloInvitationList> {
    return this.protocolos.invitationsFor(me.userId);
  }

  @ApiOperation({ summary: "Find students (boleta or name) who are free to be invited" })
  @ApiOkResponse({ schema: zodSchema(alumnoSearchSchema) })
  @Roles("ALUMNO")
  @Get("alumnos")
  async alumnos(@Query() query: unknown, @CurrentUser() me: AuthContext): Promise<AlumnoSearch> {
    const { q } = searchAlumnosQuerySchema.parse(query);
    return { items: await this.protocolos.searchAlumnos(me.userId, q) };
  }

  @ApiOperation({ summary: "Profesores a student can pick as director (greyed when at limit)" })
  @ApiOkResponse({ schema: zodSchema(profesorChoiceListSchema) })
  @Roles("ALUMNO")
  @Get("directores/profesores")
  profesores(@CurrentUser() me: AuthContext): Promise<ProfesorChoiceList> {
    return this.protocolos.profesorChoices(me.userId);
  }

  @ApiOperation({ summary: "Start a draft (you become its first member)" })
  @ApiCreatedResponse({ schema: zodSchema(protocoloDetailSchema) })
  @Roles("ALUMNO")
  @Post()
  async create(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<ProtocoloDetail> {
    const input = createProtocoloRequestSchema.parse(body);
    const id = await asHttp(() => this.protocolos.create(me.userId, input));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "A protocolo I may see (member, director or personal_CATT)" })
  @ApiOkResponse({ schema: zodSchema(protocoloDetailSchema) })
  @Get(":id")
  detail(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Edit title and description (draft)" })
  @Roles("ALUMNO")
  @Patch(":id")
  async update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    await asHttp(() =>
      this.protocolos.update(me.userId, id, updateProtocoloRequestSchema.parse(body)),
    );
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Attach the formato PDF (uploaded through POST /archivos)" })
  @Roles("ALUMNO")
  @Put(":id/formato")
  async setFormato(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    const { archivoId } = setFormatoRequestSchema.parse(body);
    await asHttp(() => this.protocolos.setFormato(me.userId, id, archivoId));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Replace the directores (0 to 2; an externo needs a profesor)" })
  @Roles("ALUMNO")
  @Put(":id/directores")
  async setDirectores(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    const { directores } = setDirectoresRequestSchema.parse(body);
    await asHttp(() => this.protocolos.setDirectores(me.userId, id, directores));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Invite a student to the draft" })
  @Roles("ALUMNO")
  @HttpCode(204)
  @Post(":id/invitations")
  async invite(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ) {
    const { alumnoId } = inviteAlumnoRequestSchema.parse(body);
    await asHttp(() => this.protocolos.invite(me.userId, id, alumnoId));
  }

  @ApiOperation({ summary: "Cancel a pending invitation (any member can)" })
  @Roles("ALUMNO")
  @HttpCode(204)
  @Delete(":id/invitations/:alumnoId")
  async cancelInvitation(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("alumnoId", ParseUUIDPipe) alumnoId: string,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() => this.protocolos.cancelInvitation(me.userId, id, alumnoId));
  }

  @ApiOperation({ summary: "Accept my invitation (rejects my other pending invitations)" })
  @Roles("ALUMNO")
  @HttpCode(204)
  @Post(":id/invitations/accept")
  async accept(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext) {
    await asHttp(() => this.protocolos.acceptInvitation(me.userId, id));
  }

  @ApiOperation({ summary: "Reject my invitation" })
  @Roles("ALUMNO")
  @HttpCode(204)
  @Post(":id/invitations/reject")
  async reject(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext) {
    await asHttp(() => this.protocolos.rejectInvitation(me.userId, id));
  }

  @ApiOperation({
    summary: "Leave the draft. The last member must confirm: the draft is then deleted",
  })
  @ApiOkResponse({ schema: zodSchema(z.object({ deleted: z.boolean() })) })
  @Roles("ALUMNO")
  @HttpCode(200)
  @Post(":id/leave")
  async leave(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ) {
    const { confirm } = leaveProtocoloRequestSchema.parse(body ?? {});
    return asHttp(() => this.protocolos.leave(me.userId, id, confirm));
  }

  @ApiOperation({
    summary: "Approve an externo request: creates the user and issues their invitation link (once)",
  })
  @ApiCreatedResponse({ schema: zodSchema(invitationIssuedSchema) })
  @Roles("PERSONAL_CATT")
  @Post(":id/externos/:position/approve")
  async approveExterno(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("position", ParseIntPipe) position: number,
    @CurrentUser() me: AuthContext,
  ): Promise<InvitationIssued> {
    const i = await asHttp(() =>
      identityAsHttp(() => this.review.approveExterno(me.userId, id, position)),
    );
    return {
      userId: i.userId,
      invitationId: i.id,
      token: i.token,
      link: `${INVITATION_PAGE_PATH}#${i.token}`,
      expiresAt: i.expiresAt.toISOString(),
    };
  }

  @ApiOperation({ summary: "Put another profesor or externo in the place of a director" })
  @HttpCode(204)
  @Roles("PERSONAL_CATT")
  @Put(":id/directores/:position")
  async replaceDirector(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("position", ParseIntPipe) position: number,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() =>
      this.protocolos.replaceDirector(
        me.userId,
        id,
        position,
        replaceDirectorRequestSchema.parse(body),
      ),
    );
  }

  @ApiOperation({ summary: "Format check passed: set the public ID and move on" })
  @Roles("PERSONAL_CATT")
  @Post(":id/format/approve")
  async approveFormat(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    const { publicId } = approveFormatRequestSchema.parse(body);
    await asHttp(() => this.review.approveFormat(me.userId, id, publicId));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Format check failed: back to the draft with a reason" })
  @Roles("PERSONAL_CATT")
  @Post(":id/format/reject")
  async rejectFormat(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    const { reason } = rejectFormatRequestSchema.parse(body);
    await asHttp(() => this.review.rejectFormat(me.userId, id, reason));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Set the academia of a sinodal slot (personal_CATT)" })
  @Roles("PERSONAL_CATT")
  @Put(":id/sinodales/:slot/academia")
  async setSlotAcademia(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("slot", slotPipe) slot: number,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    const { academiaId } = setSlotAcademiaRequestSchema.parse(body);
    await asHttp(() => this.sinodales.setAcademia(me.userId, id, slot, academiaId));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Confirm the three academias; the jefes see the protocolo" })
  @Roles("PERSONAL_CATT")
  @Post(":id/sinodales/confirm")
  async confirmAcademias(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    await asHttp(() => this.sinodales.confirm(me.userId, id));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Start the review once all three slots have a sinodal" })
  @Roles("PERSONAL_CATT")
  @Post(":id/sinodales/start")
  async startReview(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    await asHttp(() => this.sinodales.start(me.userId, id));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Jefe: open a slot to volunteers" })
  @Roles("PROFESOR")
  @HttpCode(204)
  @Post(":id/sinodales/:slot/publish")
  async publishSlot(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("slot", slotPipe) slot: number,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() => this.sinodales.publish(me.userId, id, slot));
  }

  @ApiOperation({ summary: "Jefe: close a slot to volunteers (drops them)" })
  @Roles("PROFESOR")
  @HttpCode(204)
  @Post(":id/sinodales/:slot/unpublish")
  async unpublishSlot(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("slot", slotPipe) slot: number,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() => this.sinodales.unpublish(me.userId, id, slot));
  }

  @ApiOperation({ summary: "Jefe: assign a member of the academia (a volunteer or not)" })
  @Roles("PROFESOR")
  @HttpCode(204)
  @Post(":id/sinodales/:slot/assign")
  async assignSinodal(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("slot", slotPipe) slot: number,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ) {
    const { profesorId } = assignSinodalRequestSchema.parse(body);
    await asHttp(() => this.sinodales.assign(me.userId, id, slot, profesorId));
  }

  @ApiOperation({ summary: "Jefe or personal: empty a slot before the review starts" })
  @Roles("PROFESOR", "PERSONAL_CATT")
  @HttpCode(204)
  @Post(":id/sinodales/:slot/unassign")
  async unassignSinodal(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("slot", slotPipe) slot: number,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() => this.sinodales.unassign(me.userId, me.type === "PERSONAL_CATT", id, slot));
  }

  @ApiOperation({ summary: "Offer to take a published slot" })
  @Roles("PROFESOR")
  @HttpCode(204)
  @Post(":id/sinodales/:slot/volunteer")
  async volunteer(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("slot", slotPipe) slot: number,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() => this.sinodales.volunteer(me.userId, id, slot));
  }

  @ApiOperation({ summary: "Withdraw an offer" })
  @Roles("PROFESOR")
  @HttpCode(204)
  @Delete(":id/sinodales/:slot/volunteer")
  async withdraw(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("slot", slotPipe) slot: number,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() => this.sinodales.withdraw(me.userId, id, slot));
  }

  @ApiOperation({ summary: "Sinodal: upload your evaluation (verdict and PDF); it is final" })
  @Roles("PROFESOR")
  @Post(":id/evaluacion")
  async evaluate(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    const { archivoId, verdict } = evaluateRequestSchema.parse(body);
    await asHttp(() => this.evaluacion.evaluate(me.userId, id, archivoId, verdict));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Personal: upload the dictamen; the verdicts fix the outcome" })
  @Roles("PERSONAL_CATT")
  @Post(":id/dictamen")
  async dictamen(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    const { archivoId, reason } = dictamenRequestSchema.parse(body);
    await asHttp(() => this.evaluacion.dictamen(me.userId, id, archivoId, reason));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({ summary: "Students: send the restructured protocolo to its second round" })
  @Roles("ALUMNO")
  @Post(":id/restructure")
  async restructure(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    await asHttp(() => this.evaluacion.resubmit(me.userId, id));
    return asHttp(() => this.protocolos.get(id, me));
  }

  @ApiOperation({
    summary: "Submit the draft for the format check (inside the registration window)",
  })
  @Roles("ALUMNO")
  @Post(":id/submit")
  async submit(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<ProtocoloDetail> {
    await asHttp(() => this.protocolos.submit(me.userId, id));
    return asHttp(() => this.protocolos.get(id, me));
  }
}
