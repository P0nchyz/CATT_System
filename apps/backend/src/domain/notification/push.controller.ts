import { Body, Controller, Delete, Get, Headers, HttpCode, Post } from "@nestjs/common";
import { ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  pushKeySchema,
  pushSubscriptionRequestSchema,
  pushUnsubscribeRequestSchema,
  type PushKey,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, type AuthContext } from "../../shared/security/index.js";
import { PushService } from "./push.service.js";

@ApiTags("notifications")
@Controller("push")
export class PushController {
  constructor(private readonly push: PushService) {}

  @ApiOperation({ summary: "The public key a browser needs to subscribe (404 when push is off)" })
  @ApiOkResponse({ schema: zodSchema(pushKeySchema) })
  @Get("key")
  key(): PushKey {
    return this.push.key();
  }

  @ApiOperation({ summary: "The endpoints of my registered browsers" })
  @Get("subscriptions")
  mine(@CurrentUser() me: AuthContext) {
    return this.push.mine(me.userId);
  }

  @ApiOperation({ summary: "Register this browser for push notifications" })
  @ApiNoContentResponse()
  @HttpCode(204)
  @Post("subscriptions")
  async subscribe(
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
    @Headers("user-agent") userAgent?: string,
  ) {
    await this.push.subscribe(me.userId, pushSubscriptionRequestSchema.parse(body), userAgent);
  }

  @ApiOperation({ summary: "Stop push notifications on this browser" })
  @ApiNoContentResponse()
  @HttpCode(204)
  @Delete("subscriptions")
  async unsubscribe(@Body() body: unknown, @CurrentUser() me: AuthContext) {
    await this.push.unsubscribe(me.userId, pushUnsubscribeRequestSchema.parse(body).endpoint);
  }
}
