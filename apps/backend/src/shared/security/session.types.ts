import type { AccountStatus, UserType } from "../../generated/prisma/client.js";

declare module "express-session" {
  interface SessionData {
    /** Set at login. Indexed in the database (IDX_session_user_id): do not rename. */
    userId: string;
    authenticatedAt: number;
    remember: boolean;
    ip: string | null;
    userAgent: string | null;
  }
}

/** Who is making the request, loaded fresh from the database on every authenticated call. */
export interface AuthContext {
  userId: string;
  username: string;
  type: UserType;
  status: AccountStatus;
  mustChangePassword: boolean;
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
