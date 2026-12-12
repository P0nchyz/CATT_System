// Public API of this module. Other modules import only from here.
export { IdentityModule } from "./identity.module.js";
export { IdentityService, profesorStatus, type Actor } from "./identity.service.js";
export { IdentityError, type IdentityErrorCode } from "./identity.errors.js";
export { PasswordService } from "./password.service.js";
export { asHttp, toHttpException } from "./identity.http.js";
export {
  InvitationService,
  INVITATION_TTL_MS,
  type IssuedInvitation,
} from "./invitation.service.js";
