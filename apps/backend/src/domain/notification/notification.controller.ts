import { Controller, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  listNotificationsQuerySchema,
  notificationPageSchema,
  unreadCountSchema,
  type NotificationPage,
  type UnreadCount,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, type AuthContext } from "../../shared/security/index.js";
import { NotificationService } from "./notification.service.js";

/** Everyone sees only their own notifications. */
@ApiTags("notifications")
@Controller("notifications")
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  @ApiOperation({
    summary: "My notifications, newest first; `before` pages back, `unread=true` filters",
  })
  @ApiOkResponse({ schema: zodSchema(notificationPageSchema) })
  @Get()
  list(@Query() query: unknown, @CurrentUser() me: AuthContext): Promise<NotificationPage> {
    return this.notifications.list(me.userId, listNotificationsQuerySchema.parse(query));
  }

  @ApiOperation({ summary: "How many are unread" })
  @ApiOkResponse({ schema: zodSchema(unreadCountSchema) })
  @Get("unread-count")
  unreadCount(@CurrentUser() me: AuthContext): Promise<UnreadCount> {
    return this.notifications.unreadCount(me.userId);
  }

  @ApiOperation({ summary: "Mark every notification read" })
  @ApiCreatedResponse({ schema: zodSchema(unreadCountSchema) })
  @Post("read-all")
  readAll(@CurrentUser() me: AuthContext): Promise<UnreadCount> {
    return this.notifications.markAllRead(me.userId);
  }

  @ApiOperation({ summary: "Mark one notification read; returns the new unread count" })
  @ApiCreatedResponse({ schema: zodSchema(unreadCountSchema) })
  @Post(":id/read")
  read(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() me: AuthContext,
  ): Promise<UnreadCount> {
    return this.notifications.markRead(me.userId, id);
  }
}
