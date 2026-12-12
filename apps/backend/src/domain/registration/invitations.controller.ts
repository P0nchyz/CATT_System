import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  acceptInvitationRequestSchema,
  inspectInvitationRequestSchema,
  invitationInfoSchema,
  type InvitationInfo,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { Public } from "../../shared/security/index.js";
import { asHttp, InvitationService } from "../identity/index.js";

/**
 * Public: the link itself is the credential (256 random bits, single use, 7 days). The token
 * travels in the request body, never in a URL, so it stays out of access logs.
 */
@ApiTags("invitations")
@Public()
@Controller("invitations")
export class InvitationsController {
  constructor(private readonly invitations: InvitationService) {}

  @ApiOperation({ summary: "Who a link is for (does not consume it)" })
  @ApiOkResponse({ schema: zodSchema(invitationInfoSchema) })
  @HttpCode(200)
  @Post("inspect")
  async inspect(@Body() body: unknown): Promise<InvitationInfo> {
    const { token } = inspectInvitationRequestSchema.parse(body);
    const info = await asHttp(() => this.invitations.inspect(token));
    return {
      purpose: info.purpose === "INVITE" ? "invite" : "password_reset",
      name: info.name,
      lastName: info.lastName,
      username: info.username,
      expiresAt: info.expiresAt.toISOString(),
    };
  }

  @ApiOperation({
    summary: "Use a link: set username and password (invite) or a new password (reset)",
  })
  @HttpCode(204)
  @Post("accept")
  async accept(@Body() body: unknown) {
    const input = acceptInvitationRequestSchema.parse(body);
    await asHttp(() => this.invitations.accept(input));
  }
}
