import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Put } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  profileSchema,
  setAvatarRequestSchema,
  setEmailsRequestSchema,
  setPhonesRequestSchema,
  setSocialsRequestSchema,
  updateNamesRequestSchema,
  type Profile,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { CurrentUser, type AuthContext } from "../../shared/security/index.js";
import { asHttp } from "./profile.errors.js";
import { ProfileService } from "./profile.service.js";

/** Every logged-in account sees and edits its own profile; others only what they may see. */
@ApiTags("profile")
@Controller()
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @ApiOperation({ summary: "My profile, complete" })
  @ApiOkResponse({ schema: zodSchema(profileSchema) })
  @Get("profile")
  mine(@CurrentUser() me: AuthContext): Promise<Profile> {
    return asHttp(() => this.profiles.get(me, me.userId));
  }

  @ApiOperation({
    summary: "Another person's profile: name, role, avatar and what they made public",
  })
  @ApiOkResponse({ schema: zodSchema(profileSchema) })
  @Get("users/:id/profile")
  other(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext): Promise<Profile> {
    return asHttp(() => this.profiles.get(me, id));
  }

  @ApiOperation({ summary: "Change my names (not for alumnos)" })
  @Patch("profile")
  async names(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<Profile> {
    await asHttp(() => this.profiles.updateNames(me.userId, updateNamesRequestSchema.parse(body)));
    return asHttp(() => this.profiles.get(me, me.userId));
  }

  @ApiOperation({ summary: "Replace my emails (one primary)" })
  @Put("profile/emails")
  async emails(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<Profile> {
    await asHttp(() =>
      this.profiles.setEmails(me.userId, setEmailsRequestSchema.parse(body).items),
    );
    return asHttp(() => this.profiles.get(me, me.userId));
  }

  @ApiOperation({ summary: "Replace my phones (one primary)" })
  @Put("profile/phones")
  async phones(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<Profile> {
    await asHttp(() =>
      this.profiles.setPhones(me.userId, setPhonesRequestSchema.parse(body).items),
    );
    return asHttp(() => this.profiles.get(me, me.userId));
  }

  @ApiOperation({ summary: "Replace my social links" })
  @Put("profile/socials")
  async socials(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<Profile> {
    await asHttp(() =>
      this.profiles.setSocials(me.userId, setSocialsRequestSchema.parse(body).items),
    );
    return asHttp(() => this.profiles.get(me, me.userId));
  }

  @ApiOperation({ summary: "Set (an image from POST /archivos?kind=image) or clear my avatar" })
  @HttpCode(200)
  @Put("profile/avatar")
  async avatar(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<Profile> {
    await asHttp(() =>
      this.profiles.setAvatar(me.userId, setAvatarRequestSchema.parse(body).archivoId),
    );
    return asHttp(() => this.profiles.get(me, me.userId));
  }
}
