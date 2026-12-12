import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { ApiCreatedResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  reapplyAlumnoSchema,
  registerAlumnoRequestSchema,
  registrationResponseSchema,
  type RegistrationResponse,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { ApiHttpException } from "../../shared/http/index.js";
import {
  AllowRestricted,
  CurrentUser,
  Public,
  Roles,
  type AuthContext,
} from "../../shared/security/index.js";
import { AltchaService } from "../auth/index.js";
import { asHttp, IdentityService } from "../identity/index.js";

@ApiTags("registration")
@Controller("registration")
export class RegistrationController {
  constructor(
    private readonly identity: IdentityService,
    private readonly altcha: AltchaService,
  ) {}

  /** Alumno self-registration. Always behind a captcha; the account waits for review. */
  @ApiOperation({ summary: "Alumno registration (captcha required). Creates a pending account" })
  @ApiCreatedResponse({ schema: zodSchema(registrationResponseSchema) })
  @Public()
  @Post()
  async register(@Body() body: unknown): Promise<RegistrationResponse> {
    const { altcha, ...input } = registerAlumnoRequestSchema.parse(body);
    // Verified before touching the database, and spent even if the registration then fails.
    if (!(await this.altcha.verify(altcha))) {
      throw new ApiHttpException(400, "captcha_required", "Captcha required");
    }
    await asHttp(() => this.identity.registerAlumno(input));
    return { numeroBoleta: input.numeroBoleta, status: "pending_review" };
  }

  /** A denied applicant may correct name, email or phone and ask for review again. */
  @ApiOperation({ summary: "Re-apply after a denial, optionally correcting data" })
  @AllowRestricted()
  @Roles("ALUMNO")
  @HttpCode(204)
  @Post("reapply")
  async reapply(@Body() body: unknown, @CurrentUser() user: AuthContext) {
    const fixes = reapplyAlumnoSchema.parse(body ?? {});
    await asHttp(() => this.identity.reapplyAlumno(user.userId, fixes));
  }
}
