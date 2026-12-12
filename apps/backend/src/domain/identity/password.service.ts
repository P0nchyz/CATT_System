import { Injectable } from "@nestjs/common";
import * as argon2 from "argon2";
import { passwordSchema } from "@CATT_System/contracts";
import { IdentityError } from "./identity.errors.js";

/** Argon2id near the OWASP minimum (19 MiB, 2 iterations, 1 lane). */
const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  hash(password: string) {
    return argon2.hash(password, OPTIONS);
  }

  async verify(hash: string, password: string) {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false; // malformed hash
    }
  }

  /** True when the hash was made with weaker parameters than the current ones. */
  needsRehash(hash: string) {
    return argon2.needsRehash(hash, OPTIONS);
  }

  /**
   * Length rules plus context: the password must not contain the username or any of the
   * person's names. (A common-password list is added with the login work.)
   */
  assertAllowed(password: string, context: { username: string; names: string[] }) {
    if (!passwordSchema.safeParse(password).success) {
      throw new IdentityError(
        "invalid_input",
        "La contraseña debe tener entre 10 y 128 caracteres",
      );
    }
    const lower = password.toLowerCase();
    const forbidden = [context.username, ...context.names].map((v) => v.toLowerCase());
    if (forbidden.some((v) => v.length >= 3 && lower.includes(v))) {
      throw new IdentityError(
        "invalid_input",
        "La contraseña no puede contener tu nombre ni tu usuario",
      );
    }
  }
}
