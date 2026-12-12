import { z } from "zod";
import { archivoSchema } from "./archivos.js";
import { personNameFieldsSchema, phoneSchema } from "./identity.js";
import { USER_TYPES } from "./roles.js";

export const MAX_CONTACTS = 10;
const label = z.string().trim().min(1).max(40);
const emailAddress = z.string().trim().toLowerCase().pipe(z.email());
const socialUrl = z
  .string()
  .trim()
  .max(300)
  .regex(/^https?:\/\/[^\s/]+\S*$/i, "Debe ser un enlace http(s)");

/** Items with an `id` are kept (and updated); items without one are new; the rest are removed. */
export const emailItemSchema = z.object({
  id: z.uuid().optional(),
  email: emailAddress,
  label,
  isPrimary: z.boolean(),
  isPublic: z.boolean(),
});
export const phoneItemSchema = z.object({
  id: z.uuid().optional(),
  phone: phoneSchema,
  label,
  isPrimary: z.boolean(),
  isPublic: z.boolean(),
});
export const socialItemSchema = z.object({
  id: z.uuid().optional(),
  url: socialUrl,
  label,
  isPublic: z.boolean(),
});

export const setEmailsRequestSchema = z.object({
  items: z.array(emailItemSchema).max(MAX_CONTACTS),
});
export const setPhonesRequestSchema = z.object({
  items: z.array(phoneItemSchema).max(MAX_CONTACTS),
});
export const setSocialsRequestSchema = z.object({
  items: z.array(socialItemSchema).max(MAX_CONTACTS),
});

/** Names can be changed by everyone except alumnos. */
export const updateNamesRequestSchema = personNameFieldsSchema
  .partial()
  .extend({ secondLastName: z.string().trim().min(1).max(100).nullable().optional() })
  .refine((v) => Object.keys(v).length > 0, { message: "Nada que actualizar" });

export const setAvatarRequestSchema = z.object({ archivoId: z.uuid().nullable() });

export const profileSchema = z.object({
  userId: z.string(),
  type: z.enum(USER_TYPES),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
  /** Alumnos only. */
  numeroBoleta: z.string().nullable(),
  /** Only for the owner and personal. */
  username: z.string().nullable(),
  avatar: archivoSchema.nullable(),
  emails: z.array(emailItemSchema.extend({ id: z.string() })),
  phones: z.array(phoneItemSchema.extend({ id: z.string() })),
  socials: z.array(socialItemSchema.extend({ id: z.string() })),
  /** The viewer is the owner: everything above is complete and editable. */
  isSelf: z.boolean(),
  /** Alumnos cannot change their name. */
  canEditName: z.boolean(),
});
export type Profile = z.infer<typeof profileSchema>;
