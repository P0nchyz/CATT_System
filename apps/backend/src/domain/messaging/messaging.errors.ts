import { ApiHttpException } from "../../shared/http/index.js";

export const MESSAGING_ERROR_CODES = [
  "not_found",
  "not_participant",
  "conversation_closed",
  "not_author",
  "message_deleted",
  "rate_limited",
  "archivo_invalid",
] as const;
export type MessagingErrorCode = (typeof MESSAGING_ERROR_CODES)[number];

const STATUS: Record<
  MessagingErrorCode,
  [number, "not_found" | "conflict" | "bad_request" | "forbidden" | "rate_limited"]
> = {
  not_found: [404, "not_found"],
  not_participant: [403, "forbidden"],
  conversation_closed: [409, "conflict"],
  not_author: [403, "forbidden"],
  message_deleted: [409, "conflict"],
  rate_limited: [429, "rate_limited"],
  archivo_invalid: [400, "bad_request"],
};

/** Business-rule violation. `detail` on the HTTP error carries the code for the client. */
export class MessagingError extends Error {
  constructor(
    readonly code: MessagingErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "MessagingError";
  }
}

export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof MessagingError)) throw error;
    const [status, code] = STATUS[error.code];
    throw new ApiHttpException(
      status,
      code,
      error.message,
      error.code,
      error.code === "rate_limited" ? 30 : undefined,
    );
  }
}
