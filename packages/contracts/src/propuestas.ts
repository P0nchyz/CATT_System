import { z } from "zod";
import { archivoSchema } from "./archivos.js";
import { alumnoRefSchema } from "./protocolos.js";

export const PROPUESTA_TITLE_MAX = 200;
export const PROPUESTA_DESCRIPTION_MAX = 4000;
export const MAX_PROPUESTA_FILES = 5;
export const CONSULTA_MESSAGE_MAX = 2000;
export const CONSULTA_RESPONSE_MAX = 1000;
/** A student can wait on this many inquiries at once. */
export const MAX_PENDING_CONSULTAS = 10;

export const PROPUESTA_STATES = ["open", "in_development", "closed", "archived"] as const;
export type PropuestaState = (typeof PROPUESTA_STATES)[number];
export const CONSULTA_STATES = [
  "pending",
  "accepted",
  "denied",
  "withdrawn",
  "selected",
  "closed",
] as const;
export type ConsultaState = (typeof CONSULTA_STATES)[number];

const title = z.string().trim().min(1).max(PROPUESTA_TITLE_MAX);
const description = z.string().trim().max(PROPUESTA_DESCRIPTION_MAX);

export const createPropuestaRequestSchema = z.object({
  title,
  description: description.optional(),
});
export const updatePropuestaRequestSchema = z
  .object({ title: title.optional(), description: description.optional() })
  .refine((v) => v.title !== undefined || v.description !== undefined, {
    message: "Nada que actualizar",
  });
export const addPropuestaFileRequestSchema = z.object({ archivoId: z.uuid() });

export const createConsultaRequestSchema = z.object({
  message: z.string().trim().min(1).max(CONSULTA_MESSAGE_MAX),
});
/** Denying or closing may carry a note for the student. */
export const answerConsultaRequestSchema = z.object({
  message: z.string().trim().min(1).max(CONSULTA_RESPONSE_MAX).optional(),
});

const profesorRefSchema = z.object({
  userId: z.string(),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
  avatarId: z.string().nullable(),
});

export const consultaSchema = z.object({
  id: z.string(),
  propuestaId: z.string(),
  propuestaTitle: z.string(),
  alumno: alumnoRefSchema,
  /** The direct conversation, once accepted. */
  conversationId: z.string().nullable(),
  message: z.string(),
  state: z.enum(CONSULTA_STATES),
  response: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Consulta = z.infer<typeof consultaSchema>;
export const consultaListSchema = z.object({ items: z.array(consultaSchema) });
export type ConsultaList = z.infer<typeof consultaListSchema>;

export const propuestaSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  state: z.enum(PROPUESTA_STATES),
  profesor: profesorRefSchema,
  createdAt: z.string(),
  /** The owner's own list: inquiries waiting for an answer. */
  pendingConsultas: z.number().int(),
});
export const propuestaListSchema = z.object({ items: z.array(propuestaSummarySchema) });
export type PropuestaList = z.infer<typeof propuestaListSchema>;

export const propuestaDetailSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  state: z.enum(PROPUESTA_STATES),
  profesor: profesorRefSchema,
  archivos: z.array(archivoSchema),
  createdAt: z.string(),
  isOwner: z.boolean(),
  /** The viewer's own inquiry (alumnos). */
  myConsulta: consultaSchema.nullable(),
  /** Every inquiry, for the owner and personal. */
  consultas: z.array(consultaSchema),
  /** An alumno who may send an inquiry now. */
  canInquire: z.boolean(),
  /** The alumno was selected and has not started the draft yet. */
  canStartDraft: z.boolean(),
  /** The draft implementing it (owner and personal only). */
  protocoloId: z.string().nullable(),
});
export type PropuestaDetail = z.infer<typeof propuestaDetailSchema>;
