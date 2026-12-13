import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  createProfesorRequestSchema,
  INVITATION_PAGE_PATH,
  invitationIssuedSchema,
  profesorListQuerySchema,
  profesorPageSchema,
  setAccountStateRequestSchema,
  type InvitationIssued,
  type ProfesorPage,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import {
  asHttp,
  IdentityService,
  InvitationService,
  type IssuedInvitation,
} from "../identity/index.js";

const toIssued = (i: IssuedInvitation): InvitationIssued => ({
  userId: i.userId,
  invitationId: i.id,
  token: i.token,
  link: `${INVITATION_PAGE_PATH}#${i.token}`,
  expiresAt: i.expiresAt.toISOString(),
});

/** Profesor onboarding and credential links. personal_CATT only. */
@ApiTags("admin")
@Roles("PERSONAL_CATT")
@Controller("admin")
export class ProfesoresController {
  constructor(
    private readonly identity: IdentityService,
    private readonly invitations: InvitationService,
  ) {}

  @ApiOperation({ summary: "Create a profesor and their invitation link (shown once)" })
  @ApiCreatedResponse({ schema: zodSchema(invitationIssuedSchema) })
  @Post("profesores")
  async create(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<InvitationIssued> {
    const input = createProfesorRequestSchema.parse(body);
    const user = await asHttp(() => this.identity.createProfesor(me.userId, input));
    return toIssued(await asHttp(() => this.invitations.issue(me.userId, user.id, "INVITE")));
  }

  @ApiOperation({ summary: "Profesores, with whether they have accepted their invitation" })
  @ApiOkResponse({ schema: zodSchema(profesorPageSchema) })
  @Get("profesores")
  list(@Query() query: unknown): Promise<ProfesorPage> {
    return this.identity.listProfesores(profesorListQuerySchema.parse(query));
  }

  @ApiOperation({
    summary: "New invitation link for a profesor without an account (revokes the old)",
  })
  @ApiCreatedResponse({ schema: zodSchema(invitationIssuedSchema) })
  @Post("users/:userId/invitation")
  async invite(
    @Param("userId", ParseUUIDPipe) userId: string,
    @CurrentUser() me: AuthContext,
  ): Promise<InvitationIssued> {
    return toIssued(await asHttp(() => this.invitations.issue(me.userId, userId, "INVITE")));
  }

  @ApiOperation({ summary: "Password reset link for an alumno or profesor (revokes the old)" })
  @ApiCreatedResponse({ schema: zodSchema(invitationIssuedSchema) })
  @Post("users/:userId/password-reset")
  async reset(
    @Param("userId", ParseUUIDPipe) userId: string,
    @CurrentUser() me: AuthContext,
  ): Promise<InvitationIssued> {
    return toIssued(
      await asHttp(() => this.invitations.issue(me.userId, userId, "PASSWORD_RESET")),
    );
  }

  @ApiOperation({ summary: "Enable or disable the account of a profesor or an alumno" })
  @HttpCode(204)
  @Put("users/:userId/status")
  async setStatus(
    @Param("userId", ParseUUIDPipe) userId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ) {
    const { status } = setAccountStateRequestSchema.parse(body);
    await asHttp(() =>
      this.identity.setAccountState(me.userId, userId, status === "active" ? "ACTIVE" : "DISABLED"),
    );
  }

  @ApiOperation({ summary: "Withdraw every open link of a user" })
  @HttpCode(204)
  @Delete("users/:userId/invitations")
  async revoke(@Param("userId", ParseUUIDPipe) userId: string, @CurrentUser() me: AuthContext) {
    await this.invitations.revokeOpen(me.userId, userId);
  }
}
