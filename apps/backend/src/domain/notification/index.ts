// Public API of this module. Other modules import only from here.
export { NotificationModule } from "./notification.module.js";
export { NotificationService } from "./notification.service.js";
export {
  NotificationRegistry,
  type NotificationRule,
  type Recipient,
  type NotificationText,
} from "./notification.registry.js";
export { staffIds } from "./recipients.js";
export { PushWorkerModule } from "./notification.module.js";
