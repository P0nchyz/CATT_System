import { z } from "zod";

/** Boleta: exactly 10 digits. It is the alumno's username, and the only all-digit one. */
export const boletaSchema = z.string().regex(/^\d{10}$/, "La boleta debe tener 10 dígitos");

/** Names a person cannot pick, so nobody impersonates the system. */
export const RESERVED_USERNAMES = [
  "admin",
  "administrator",
  "root",
  "system",
  "api",
  "support",
  "soporte",
  "catt",
  "personal_catt",
  "cli",
  "null",
  "undefined",
] as const;

/**
 * Username picked by a profesor / personal_CATT. Must start with a letter, which makes it
 * impossible to equal a boleta (10 digits). Stored lower-case (the column is also citext).
 */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(32)
  .regex(
    /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/,
    "Solo letras, números, '.', '_' y '-'; empieza con letra, sin separadores al final ni repetidos",
  )
  .refine((v) => !(RESERVED_USERNAMES as readonly string[]).includes(v), "Nombre reservado");

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Length only (NIST 800-63B): no composition rules. Further checks live in the backend. */
export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

const personName = z.string().trim().min(1).max(100);

export const personNameFieldsSchema = z.object({
  name: personName,
  lastName: personName,
  secondLastName: personName.optional(),
});

/** Loose on purpose: digits with optional +, spaces, dashes and parentheses. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{7,20}$/, "Teléfono no válido");

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

export const registerAlumnoSchema = personNameFieldsSchema.extend({
  numeroBoleta: boletaSchema,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});
export type RegisterAlumnoInput = z.infer<typeof registerAlumnoSchema>;

/** Self-registration over HTTP: the same data plus the (mandatory) captcha payload. */
export const registerAlumnoRequestSchema = registerAlumnoSchema.extend({
  altcha: z.string().max(8192),
});

/** What a denied applicant may fix before asking again. The boleta is their username: it stays. */
export const reapplyAlumnoSchema = personNameFieldsSchema
  .partial()
  .extend({ email: emailSchema.optional(), phone: phoneSchema.optional() });
export type ReapplyAlumnoInput = z.infer<typeof reapplyAlumnoSchema>;

export const registrationResponseSchema = z.object({
  numeroBoleta: boletaSchema,
  status: z.literal("pending_review"),
});
export type RegistrationResponse = z.infer<typeof registrationResponseSchema>;
