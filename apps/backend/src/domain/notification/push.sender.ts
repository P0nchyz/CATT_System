import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as webpush from "web-push";
import type { EnvConfig } from "../../config/env.schema.js";

/** The browser's push service no longer knows this subscription (404 or 410): delete it. */
export class PushGoneError extends Error {}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** The only place that talks to a push service. Tests replace it. */
@Injectable()
export class PushSender {
  readonly enabled: boolean;
  readonly publicKey: string | null;

  constructor(config: ConfigService<EnvConfig, true>) {
    const publicKey = config.get("VAPID_PUBLIC_KEY", { infer: true });
    const privateKey = config.get("VAPID_PRIVATE_KEY", { infer: true });
    const subject = config.get("VAPID_SUBJECT", { infer: true });
    this.enabled = !!(publicKey && privateKey && subject);
    this.publicKey = this.enabled ? publicKey! : null;
    if (this.enabled) webpush.setVapidDetails(subject!, publicKey!, privateKey!);
  }

  async send(to: PushTarget, payload: string): Promise<void> {
    try {
      // TTL: a notification older than a day is not worth showing.
      await webpush.sendNotification(
        { endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } },
        payload,
        { TTL: 86_400, urgency: "normal", timeout: 10_000 },
      );
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) throw new PushGoneError(`push service said ${status}`);
      throw error;
    }
  }
}
