import { ConfigService } from "@nestjs/config";
import * as webpush from "web-push";
import { envSchema } from "../../config/env.schema.js";
import { allowedEndpoint } from "./push.service.js";
import { PushSender } from "./push.sender.js";

const config = (values: Record<string, string | undefined>) =>
  ({ get: (k: string) => values[k] }) as unknown as ConfigService<never, true>;

describe("PushSender", () => {
  it("is off without VAPID settings and on with real keys", () => {
    const off = new PushSender(config({}));
    expect(off.enabled).toBe(false);
    expect(off.publicKey).toBeNull();

    const keys = webpush.generateVAPIDKeys();
    const on = new PushSender(
      config({
        VAPID_PUBLIC_KEY: keys.publicKey,
        VAPID_PRIVATE_KEY: keys.privateKey,
        VAPID_SUBJECT: "https://catt.example.com",
      }),
    );
    expect(on.enabled).toBe(true);
    expect(on.publicKey).toBe(keys.publicKey);
  });

  it("the environment needs all three VAPID values or none", () => {
    const base = { DATABASE_URL: "postgresql://u:p@localhost:5432/x" };
    expect(envSchema.safeParse(base).success).toBe(true);
    expect(envSchema.safeParse({ ...base, VAPID_PUBLIC_KEY: "a" }).success).toBe(false);
    expect(
      envSchema.safeParse({
        ...base,
        VAPID_PUBLIC_KEY: "a",
        VAPID_PRIVATE_KEY: "b",
        VAPID_SUBJECT: "ana@example.com",
      }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({
        ...base,
        VAPID_PUBLIC_KEY: "a",
        VAPID_PRIVATE_KEY: "b",
        VAPID_SUBJECT: "https://catt.example.com",
      }).success,
    ).toBe(true);
  });

  it("accepts only https endpoints of the browsers' push services", () => {
    expect(allowedEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(allowedEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    expect(allowedEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(allowedEndpoint("https://wns2-par02p.notify.windows.com/?token=abc")).toBe(true);
    expect(allowedEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(allowedEndpoint("https://fcm.googleapis.com:8443/x")).toBe(false);
    expect(allowedEndpoint("https://evilpush.apple.com.example.org/x")).toBe(false);
    expect(allowedEndpoint("https://169.254.169.254/x")).toBe(false);
    expect(allowedEndpoint("not a url")).toBe(false);
  });
});
