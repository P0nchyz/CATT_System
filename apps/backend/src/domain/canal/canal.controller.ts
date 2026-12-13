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
} from "@nestjs/common";
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  canalCommentRequestSchema,
  canalCommentSchema,
  canalItemSchema,
  canalSchema,
  createCanalItemRequestSchema,
  agendaSchema,
  myCanalesSchema,
  gradeRequestSchema,
  markAttendanceRequestSchema,
  rsvpRequestSchema,
  submitRequestSchema,
  setVisibilityRequestSchema,
  updateCanalItemRequestSchema,
  type Agenda,
  type MyCanales,
  type Canal,
  type CanalComment,
  type CanalItem,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, type AuthContext } from "../../shared/security/index.js";
import { asHttp } from "./canal.errors.js";
import { CanalService } from "./canal.service.js";

/**
 * The channel of a protocolo's stage (`:id` is the execution). Reading is for its alumnos,
 * directores, sinodales, seguimiento and titular (each sees what the author allowed) and for
 * personal_CATT; writing for the participants, while the stage runs.
 */
@ApiTags("canal")
@Controller("canal/:id")
export class CanalController {
  constructor(private readonly canal: CanalService) {}

  @ApiOperation({ summary: "The channel with the publications I may see" })
  @ApiOkResponse({ schema: zodSchema(canalSchema) })
  @Get()
  get(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext): Promise<Canal> {
    return asHttp(() => this.canal.get(me, id));
  }

  @ApiOperation({ summary: "Publish an announcement, a meeting or (not alumnos) an assignment" })
  @ApiCreatedResponse({ schema: zodSchema(canalItemSchema) })
  @Post("items")
  publish(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalItem> {
    return asHttp(() => this.canal.publish(me, id, createCanalItemRequestSchema.parse(body)));
  }

  @ApiOperation({ summary: "Edit my publication" })
  @Patch("items/:itemId")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalItem> {
    return asHttp(() =>
      this.canal.update(me, id, itemId, updateCanalItemRequestSchema.parse(body)),
    );
  }

  @ApiOperation({ summary: "Choose which roles besides the alumnos see my publication" })
  @Put("items/:itemId/visibility")
  setVisibility(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalItem> {
    const { roles } = setVisibilityRequestSchema.parse(body);
    return asHttp(() => this.canal.setVisibility(me, id, itemId, roles));
  }

  @ApiOperation({ summary: "Delete my publication (its comments and files go with it)" })
  @HttpCode(204)
  @Delete("items/:itemId")
  async remove(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() => this.canal.remove(me, id, itemId));
  }

  @ApiOperation({ summary: "Hand in (or replace) the team's work on an assignment" })
  @Put("items/:itemId/submission")
  submit(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalItem> {
    return asHttp(() => this.canal.submit(me, id, itemId, submitRequestSchema.parse(body)));
  }

  @ApiOperation({ summary: "Grade the alumnos on my assignment" })
  @Put("items/:itemId/grades")
  grade(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalItem> {
    return asHttp(() => this.canal.grade(me, id, itemId, gradeRequestSchema.parse(body)));
  }

  @ApiOperation({ summary: "Say whether I will attend a meeting I am invited to" })
  @Put("items/:itemId/rsvp")
  rsvp(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalItem> {
    return asHttp(() => this.canal.rsvp(me, id, itemId, rsvpRequestSchema.parse(body)));
  }

  @ApiOperation({ summary: "Record the attendance of my meeting" })
  @Put("items/:itemId/attendance")
  attendance(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalItem> {
    return asHttp(() =>
      this.canal.markAttendance(me, id, itemId, markAttendanceRequestSchema.parse(body)),
    );
  }

  @ApiOperation({ summary: "Comment on a publication I can see" })
  @ApiCreatedResponse({ schema: zodSchema(canalCommentSchema) })
  @Post("items/:itemId/comments")
  comment(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalComment> {
    const { body: text } = canalCommentRequestSchema.parse(body);
    return asHttp(() => this.canal.comment(me, id, itemId, text));
  }

  @ApiOperation({ summary: "Edit my comment" })
  @Patch("comments/:commentId")
  editComment(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("commentId", ParseUUIDPipe) commentId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalComment> {
    const { body: text } = canalCommentRequestSchema.parse(body);
    return asHttp(() => this.canal.editComment(me, id, commentId, text));
  }

  @ApiOperation({ summary: "Delete my comment (a tombstone stays)" })
  @Delete("comments/:commentId")
  removeComment(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("commentId", ParseUUIDPipe) commentId: string,
    @CurrentUser() me: AuthContext,
  ): Promise<CanalComment> {
    return asHttp(() => this.canal.removeComment(me, id, commentId));
  }
}

/** The personal agenda: the meetings coming up in the channels I am in. */
@ApiTags("canal")
@Controller("agenda")
export class AgendaController {
  constructor(private readonly canal: CanalService) {}

  @ApiOperation({ summary: "My upcoming meetings" })
  @ApiOkResponse({ schema: zodSchema(agendaSchema) })
  @Get()
  get(@CurrentUser() me: AuthContext): Promise<Agenda> {
    return this.canal.agenda(me.userId);
  }
}

/** The channels I am part of. */
@ApiTags("canal")
@Controller("canal")
export class MyCanalesController {
  constructor(private readonly canal: CanalService) {}

  @ApiOperation({ summary: "My channels, whatever my role in them" })
  @ApiOkResponse({ schema: zodSchema(myCanalesSchema) })
  @Get()
  get(@CurrentUser() me: AuthContext): Promise<MyCanales> {
    return this.canal.mine(me.userId);
  }
}
