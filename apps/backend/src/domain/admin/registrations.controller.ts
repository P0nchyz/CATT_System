import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  applicationPageSchema,
  denyApplicationRequestSchema,
  listApplicationsQuerySchema,
  type ApplicationPage,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import { asHttp, IdentityService } from "../identity/index.js";

/** Review of alumno applications. personal_CATT only. */
@ApiTags("admin")
@Roles("PERSONAL_CATT")
@Controller("admin/registrations")
export class RegistrationsController {
  constructor(private readonly identity: IdentityService) {}

  @ApiOperation({ summary: "Applications waiting for review (or denied ones), oldest first" })
  @ApiOkResponse({ schema: zodSchema(applicationPageSchema) })
  @Get()
  async list(@Query() query: unknown): Promise<ApplicationPage> {
    const q = listApplicationsQuerySchema.parse(query);
    const page = await this.identity.listApplications({
      status: q.status === "denied" ? "DENIED" : "PENDING_REVIEW",
      limit: q.limit,
      after: q.after,
    });
    return {
      nextCursor: page.nextCursor,
      items: page.items.map((i) => ({
        ...i,
        status: q.status,
        submittedAt: i.submittedAt.toISOString(),
        reviewedAt: i.reviewedAt?.toISOString() ?? null,
      })),
    };
  }

  @ApiOperation({ summary: "Approve: the alumno gets full access" })
  @HttpCode(204)
  @Post(":userId/approve")
  async approve(@Param("userId", ParseUUIDPipe) userId: string, @CurrentUser() me: AuthContext) {
    await asHttp(() => this.identity.approveAlumno(me.userId, userId));
  }

  @ApiOperation({ summary: "Deny, with an optional reason the applicant will see" })
  @HttpCode(204)
  @Post(":userId/deny")
  async deny(
    @Param("userId", ParseUUIDPipe) userId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ) {
    const { reason } = denyApplicationRequestSchema.parse(body ?? {});
    await asHttp(() => this.identity.denyAlumno(me.userId, userId, reason));
  }

  @ApiOperation({
    summary: "Release a never-approved application: deletes it and frees the boleta",
  })
  @HttpCode(204)
  @Delete(":userId")
  async release(@Param("userId", ParseUUIDPipe) userId: string, @CurrentUser() me: AuthContext) {
    await asHttp(() => this.identity.releaseAlumno(me.userId, userId));
  }
}
