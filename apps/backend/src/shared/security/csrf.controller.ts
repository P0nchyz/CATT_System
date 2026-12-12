import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { csrfTokenResponseSchema, type CsrfTokenResponse } from "@CATT_System/contracts";
import { zodSchema } from "../docs/index.js";
import { Public } from "./auth.decorators.js";
import { CSRF, type Csrf } from "./csrf.provider.js";

@Public()
@ApiTags("security")
@Controller("csrf")
export class CsrfController {
  constructor(@Inject(CSRF) private readonly csrf: Csrf) {}

  /** Issues a token (and its cookie). Clients send it back in the `X-CSRF-Token` header. */
  @ApiOperation({ summary: "Issue a CSRF token (and set its cookie)" })
  @ApiOkResponse({ schema: zodSchema(csrfTokenResponseSchema) })
  @Get()
  token(@Req() req: Request, @Res({ passthrough: true }) res: Response): CsrfTokenResponse {
    res.setHeader("cache-control", "no-store");
    return { token: this.csrf.generateCsrfToken(req, res) };
  }
}
