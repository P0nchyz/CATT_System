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
  Query,
} from "@nestjs/common";
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  avisoListQuerySchema,
  avisoPageSchema,
  avisoSchema,
  createAvisoRequestSchema,
  updateAvisoRequestSchema,
  type Aviso,
  type AvisoPage,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import { asHttp } from "./aviso.errors.js";
import { AvisoService } from "./aviso.service.js";

@ApiTags("avisos")
@Controller("avisos")
export class AvisosController {
  constructor(private readonly avisos: AvisoService) {}

  @ApiOperation({
    summary:
      "The feed: pinned first, then newest. Readers see their own audience and unexpired posts; personal sees every audience, and with ?manage=true expired ones too",
  })
  @ApiOkResponse({ schema: zodSchema(avisoPageSchema) })
  @Get()
  list(@Query() query: unknown, @CurrentUser() me: AuthContext): Promise<AvisoPage> {
    return asHttp(() => this.avisos.list(me, avisoListQuerySchema.parse(query)));
  }

  @ApiOperation({ summary: "One post (404 when the caller may not see it)" })
  @ApiOkResponse({ schema: zodSchema(avisoSchema) })
  @Get(":id")
  detail(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext): Promise<Aviso> {
    return asHttp(() => this.avisos.get(me, id));
  }

  @ApiOperation({ summary: "Publish a post (personal_CATT)" })
  @ApiCreatedResponse({ schema: zodSchema(avisoSchema) })
  @Roles("PERSONAL_CATT")
  @Post()
  create(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<Aviso> {
    return asHttp(() => this.avisos.create(me, createAvisoRequestSchema.parse(body)));
  }

  @ApiOperation({ summary: "Change a post; readers are not notified again (personal_CATT)" })
  @ApiOkResponse({ schema: zodSchema(avisoSchema) })
  @Roles("PERSONAL_CATT")
  @Patch(":id")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<Aviso> {
    return asHttp(() => this.avisos.update(me, id, updateAvisoRequestSchema.parse(body)));
  }

  @ApiOperation({ summary: "Delete a post and its files for good (personal_CATT)" })
  @Roles("PERSONAL_CATT")
  @HttpCode(204)
  @Delete(":id")
  remove(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext): Promise<void> {
    return asHttp(() => this.avisos.remove(me, id));
  }
}
