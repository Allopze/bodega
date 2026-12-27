/**
 * Entradas de los servicios de RR. HH. Las acciones del servidor y los formularios validan con estos esquemas;
 * los servicios los vuelven a aplicar (`parse`) porque también los llaman las tareas programadas y las pruebas.
 */
import { z } from "zod"
import { civilDate } from "@/lib/validation/dates"
import { isHealthAbsence } from "./catalog"
import { HR_TEXT_MAX, isMaskedContact } from "./text"
import { ABSENCE_TYPES, ABSENCE_UNITS, HR_DOCUMENT_KINDS, LEGAL_KINDS } from "./types"

const id = z.string().trim().min(1, "Falta el registro").max(80)
const version = z.coerce.number().int().positive()
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida")
const optionalText = z.string().trim().max(HR_TEXT_MAX, `Máximo ${HR_TEXT_MAX} caracteres`).optional().transform((value) => value || undefined)
const reason = z.string("Escribe el motivo").trim().min(3, "Escribe el motivo").max(HR_TEXT_MAX, `Máximo ${HR_TEXT_MAX} caracteres`)

const absenceFields = {
  type: z.enum(ABSENCE_TYPES),
  legalKind: z.enum(LEGAL_KINDS).optional(),
  bucket: z.enum(["normal", "progresivo"]).default("normal"),
  startsOn: civilDate("Elige el primer día"),
  endsOn: civilDate("Elige el último día"),
  unit: z.enum(ABSENCE_UNITS).default("dias"),
  halfDayPart: z.enum(["manana", "tarde"]).optional(),
  startTime: clock.optional(),
  endTime: clock.optional(),
  comment: optionalText,
}

type AbsenceFields = z.infer<z.ZodObject<typeof absenceFields>>

/** Mismas reglas que los CHECK de `hr_absences`, dichas para quien llena el formulario. */
function checkAbsence(value: AbsenceFields, ctx: z.RefinementCtx) {
  const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message })
  const isPermit = value.type === "permiso_con_goce" || value.type === "permiso_sin_goce"
  if (value.endsOn < value.startsOn) issue("endsOn", "El último día no puede ser anterior al primero")
  if (value.legalKind && !isPermit) issue("legalKind", "El motivo sólo va en un permiso")
  // Sin motivo no se sabría si pide certificado ni si la jefatura puede ver de qué es.
  if (!value.legalKind && isPermit) issue("legalKind", "Elige el motivo")
  if (value.comment && isHealthAbsence(value)) issue("comment", "En una ausencia de salud no se guarda el motivo ni el diagnóstico")
  if (value.unit !== "dias" && value.startsOn !== value.endsOn) issue("endsOn", "Medio día y por horas son de un solo día")
  if (value.unit === "medio_dia" && !value.halfDayPart) issue("halfDayPart", "Elige mañana o tarde")
  if (value.unit === "horas") {
    if (!isPermit) issue("unit", "Sólo un permiso puede ser por horas")
    if (!value.startTime || !value.endTime) issue("startTime", "Indica desde y hasta qué hora")
    else if (value.endTime <= value.startTime) issue("endTime", "La hora de término debe ser posterior")
  }
}

/** Lo que pide la persona desde su teléfono. Las licencias no se piden: las registra RR. HH. */
export const requestAbsenceSchema = z.object({
  ...absenceFields,
  type: z.enum(["vacaciones", "permiso_con_goce", "permiso_sin_goce"]),
}).superRefine((value, ctx) => {
  checkAbsence(value, ctx)
  if (value.legalKind === "otro" && !value.comment) ctx.addIssue({ code: "custom", path: ["comment"], message: "Cuenta brevemente para qué es" })
})
export type RequestAbsenceInput = z.input<typeof requestAbsenceSchema>

/** Lo que registra RR. HH. a nombre de alguien: queda aprobado de inmediato. */
export const registerAbsenceSchema = z.object({ ...absenceFields, workerId: id }).superRefine(checkAbsence)
export type RegisterAbsenceInput = z.input<typeof registerAbsenceSchema>

export const decideAbsenceSchema = z.object({
  absenceId: id,
  expectedVersion: version,
  decision: z.enum(["aprobar", "rechazar"]),
  reason: optionalText,
}).superRefine((value, ctx) => {
  if (value.decision === "rechazar" && (value.reason ?? "").length < 3) {
    ctx.addIssue({ code: "custom", path: ["reason"], message: "Escribe por qué se rechaza: la persona lo va a leer" })
  }
})
export type DecideAbsenceInput = z.input<typeof decideAbsenceSchema>

export const cancelAbsenceSchema = z.object({ absenceId: id, expectedVersion: version, reason: optionalText })
export type CancelAbsenceInput = z.input<typeof cancelAbsenceSchema>

const newDates = { absenceId: id, startsOn: civilDate("Elige el primer día"), endsOn: civilDate("Elige el último día") }
const inOrder = (value: { startsOn: string; endsOn: string }) => value.endsOn >= value.startsOn
const outOfOrder = { path: ["endsOn"], message: "El último día no puede ser anterior al primero" }

/** Cambiar las fechas de una ausencia aprobada: anula la anterior y crea otra que la reemplaza. */
export const changeAbsenceDatesSchema = z.object({ ...newDates, expectedVersion: version, reason }).refine(inOrder, outOfOrder)
export type ChangeAbsenceDatesInput = z.input<typeof changeAbsenceDatesSchema>

/** Lo mismo antes de escribir el motivo, para mostrar cómo queda. */
export const previewAbsenceDatesSchema = z.object(newDates).refine(inOrder, outOfOrder)
export type PreviewAbsenceDatesInput = z.input<typeof previewAbsenceDatesSchema>

export const adjustVacationSchema = z.object({
  /** Lo pone el formulario al abrirse: enviar dos veces el mismo ajuste no lo suma dos veces. */
  entryId: z.string().regex(/^hrvac-[\w-]{16,64}$/, "Vuelve a abrir el formulario").optional(),
  workerId: id,
  bucket: z.enum(["normal", "progresivo"]),
  days: z.coerce.number("Escribe sólo el número, por ejemplo 2 o -1,5").min(-60, "Máximo 60 días").max(60, "Máximo 60 días").refine((value) => value !== 0, "Escribe cuántos días sumar o restar")
    .refine((value) => Number.isInteger(value * 4), "Usa días enteros, medios o cuartos"),
  effectiveOn: civilDate(),
  reason,
})
export type AdjustVacationInput = z.input<typeof adjustVacationSchema>

const PRIOR_YEARS = "Escribe un número entero, de 0 a 10"

const emptyToNull = (value: string | undefined | null) => (value?.trim() ? value.trim() : null)
const contactText = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres`).nullish().transform(emptyToNull)

const contactFields = {
  mobile: contactText(40),
  phone: contactText(40),
  address: contactText(300),
  commune: contactText(120),
}

/** Lo que cada persona corrige de sí misma. El correo personal lo cambia RR. HH.: ahí llegan sus documentos. */
export const updateMyContactSchema = z.object({ ...contactFields, expectedVersion: version })
export type UpdateMyContactInput = z.input<typeof updateMyContactSchema>

export const updateHrPersonSchema = z.object({
  workerId: id,
  expectedVersion: version,
  ...contactFields,
  personalEmail: z.string().trim().toLowerCase().max(200, "Máximo 200 caracteres").nullish().transform(emptyToNull)
    .refine((value) => value === null || isMaskedContact(value) || z.email().safeParse(value).success, "Correo inválido"),
  birthDate: civilDate().nullish().transform((value) => value ?? null),
  nationality: contactText(80),
  seniorityOn: civilDate().nullish().transform((value) => value ?? null),
  priorYears: z.coerce.number(PRIOR_YEARS).int(PRIOR_YEARS).min(0, PRIOR_YEARS).max(10, "Se acreditan hasta 10 años").nullish().transform((value) => value ?? null),
  /** `worker:<id>`, `user:<id>` o vacío. */
  manager: z.string().trim().regex(/^(worker|user):.+$/, "Jefatura inválida").nullish().transform((value) => value ?? null),
})
export type UpdateHrPersonInput = z.input<typeof updateHrPersonSchema>

export const uploadHrDocumentSchema = z.object({
  workerId: id,
  kind: z.enum(HR_DOCUMENT_KINDS),
  title: z.string("Ponle un nombre").trim().min(1, "Ponle un nombre").max(200, "Máximo 200 caracteres"),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Escribe el año y el mes, por ejemplo 2026-12").optional(),
  absenceId: id.optional(),
  /** Un formulario manda texto, y `Boolean("false")` es verdadero. */
  visibleToWorker: z.union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")]).default(true),
})
export type UploadHrDocumentInput = z.input<typeof uploadHrDocumentSchema>
