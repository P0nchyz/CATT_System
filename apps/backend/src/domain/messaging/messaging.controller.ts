import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  conversationDetailSchema,
  conversationListSchema,
  editMessageRequestSchema,
  listMessagesQuerySchema,
  messagePageSchema,
  messageSchema,
  sendMessageRequestSchema,
  type ConversationDetail,
  type ConversationList,
  type Message,
  type MessagePage,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import { asHttp } from "./messaging.errors.js";
import { MessagingService } from "./messaging.service.js";

@ApiTags("messaging")
@Controller()
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @ApiOperation({ summary: "My conversations, most recent first" })
  @ApiOkResponse({ schema: zodSchema(conversationListSchema) })
  @Get("conversations")
  mine(@CurrentUser() me: AuthContext): Promise<ConversationList> {
    return this.messaging.mine(me.userId);
  }

  @ApiOperation({ summary: "Every conversation, without content (personal)" })
  @ApiOkResponse({ schema: zodSchema(conversationListSchema) })
  @Roles("PERSONAL_CATT")
  @Get("conversations/all")
  all(): Promise<ConversationList> {
    return this.messaging.all();
  }

  @ApiOperation({ summary: "A conversation (participants and personal)" })
  @ApiOkResponse({ schema: zodSchema(conversationDetailSchema) })
  @Get("conversations/:id")
  detail(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<ConversationDetail> {
    return asHttp(() => this.messaging.get(id, me));
  }

  @ApiOperation({
    summary: "Messages, newest first; `before` pages back. Personal opening one is audited",
  })
  @ApiOkResponse({ schema: zodSchema(messagePageSchema) })
  @Get("conversations/:id/messages")
  messages(
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<MessagePage> {
    const { before } = listMessagesQuerySchema.parse(query);
    return asHttp(() => this.messaging.messages(id, me, before));
  }

  @ApiOperation({ summary: "Send text and/or up to five files (uploaded through POST /archivos)" })
  @ApiCreatedResponse({ schema: zodSchema(messageSchema) })
  @Post("conversations/:id/messages")
  send(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<Message> {
    return asHttp(() => this.messaging.send(me.userId, id, sendMessageRequestSchema.parse(body)));
  }

  @ApiOperation({ summary: "Edit my message (shown as edited)" })
  @Patch("messages/:id")
  edit(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<Message> {
    return asHttp(() =>
      this.messaging.edit(me.userId, id, editMessageRequestSchema.parse(body).body),
    );
  }

  @ApiOperation({ summary: "Delete my message: text and files are removed, a tombstone stays" })
  @Delete("messages/:id")
  remove(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext): Promise<Message> {
    return asHttp(() => this.messaging.remove(me.userId, id));
  }

  @ApiOperation({ summary: "I have read the conversation up to now (participants only)" })
  @ApiCreatedResponse({ schema: zodSchema(conversationDetailSchema) })
  @Post("conversations/:id/read")
  async read(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<ConversationDetail> {
    await asHttp(() => this.messaging.markRead(me.userId, id));
    return asHttp(() => this.messaging.get(id, me));
  }

  @ApiOperation({ summary: "Close the conversation (read-only from then on)" })
  @Post("conversations/:id/close")
  async close(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<ConversationDetail> {
    await asHttp(() => this.messaging.close(me.userId, id));
    return asHttp(() => this.messaging.get(id, me));
  }
}
