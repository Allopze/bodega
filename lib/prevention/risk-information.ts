/**
 * Información de riesgos laborales (art. 15 DS 44): reglas puras.
 *
 * El art. 15 manda informar a cada persona, antes de iniciar labores y ante
 * cambios de proceso, tecnología, materiales o sustancias, los riesgos de su
 * puesto con cuatro contenidos: N°1 el lugar, N°2 los riesgos y medidas (con
 * emergencias), N°3 los procedimientos de trabajo seguro y N°4 las sustancias
 * con sus hojas de datos de seguridad. Aquí viven las etiquetas, la forma del
 * contenido que se congela en cada registro y las reglas de plazo y estado.
 * La persistencia está en `lib/services/prevention-risk-information.ts`.
 */
import { z } from "zod"
import { addDaysToPlainDate } from "@/lib/utils"
import { isEffectiveSignature } from "@/lib/prevention/signatures"

export const RISK_INFO_REASONS = [
  "ingreso", "traslado", "reactivacion", "cambio_puesto", "cambio_proceso", "cambio_tecnologia", "cambio_materiales_sustancias", "reinduccion",
] as const
export type RiskInfoReason = (typeof RISK_INFO_REASONS)[number]

export const RISK_INFO_REASON_LABELS: Record<RiskInfoReason, string> = {
  ingreso: "Ingreso a la faena",
  traslado: "Traslado de faena",
  reactivacion: "Reactivación",
  cambio_puesto: "Cambio de puesto",
  cambio_proceso: "Cambio de proceso",
  cambio_tecnologia: "Cambio de tecnología",
  cambio_materiales_sustancias: "Cambio de materiales o sustancias",
  reinduccion: "Reinducción",
}

export const RISK_INFO_STATUSES = ["pendiente", "firma_pendiente", "firmado", "anulado"] as const
export type RiskInfoStatus = (typeof RISK_INFO_STATUSES)[number]

export const RISK_INFO_STATUS_LABELS: Record<RiskInfoStatus, string> = {
  pendiente: "Pendiente de informar",
  firma_pendiente: "Firma pendiente",
  firmado: "Firmado",
  anulado: "Anulado",
}

export const RISK_INFO_MEDIUMS = ["presencial", "videollamada", "documento_entregado"] as const
export type RiskInfoMedium = (typeof RISK_INFO_MEDIUMS)[number]
export const RISK_INFO_MEDIUM_LABELS: Record<RiskInfoMedium, string> = {
  presencial: "Presencial",
  videollamada: "Videollamada",
  documento_entregado: "Documento entregado",
}

export const WORK_START_SOURCES = ["talana", "alta", "manual"] as const
export type WorkStartSource = (typeof WORK_START_SOURCES)[number]
export const WORK_START_SOURCE_LABELS: Record<WorkStartSource, string> = {
  talana: "Contrato en Talana",
  alta: "Alta en la dotación",
  manual: "Indicada a mano",
}

/** Los cuatro contenidos del art. 15 inc. 3, en el orden de la norma. */
export const RISK_INFO_BLOCKS = [
  { key: "lugar", number: 1, title: "Características del lugar de trabajo", checkLabel: "Se informó el lugar y la faena" },
  { key: "riesgos", number: 2, title: "Riesgos y medidas del puesto", checkLabel: "Se informaron los riesgos y las medidas, con el plan de emergencia" },
  { key: "pts", number: 3, title: "Procedimientos de trabajo seguro", checkLabel: "Se entregaron los procedimientos de trabajo seguro del puesto" },
  { key: "sustancias", number: 4, title: "Sustancias peligrosas y hojas de datos de seguridad", checkLabel: "Se entregaron las hojas de datos de seguridad de las sustancias del puesto" },
] as const
export type RiskInfoBlockKey = (typeof RISK_INFO_BLOCKS)[number]["key"]

/** Plazo interno para completar una firma pendiente. No es un plazo legal. */
export const SIGNATURE_PENDING_GRACE_DAYS = 3

export const NO_MIPER_POSITION_NOTICE = "Este cargo no tiene puesto en la MIPER vigente: se registra con el contenido general de la faena."
export const LATE_DELIVERY_LABEL = "Entregada después del inicio de labores"

// ── Contenido congelado ──────────────────────────────────────────────────

const riskItemSchema = z.object({
  hazard: z.string(),
  risk: z.string(),
  probableDamage: z.string().nullable(),
  level: z.string().nullable(),
  controls: z.array(z.string()),
})

/** Lo que se congela en `content_snapshot`: lo que se informó, tal como estaba ese día. */
export const riskInfoContentSchema = z.object({
  version: z.literal(1),
  lugar: z.object({
    worksiteName: z.string(),
    address: z.string().nullable(),
    positionName: z.string().nullable(),
  }),
  riesgos: z.object({
    linked: z.boolean(),
    matrixVersion: z.number().int().nullable(),
    riskPositionName: z.string().nullable(),
    items: z.array(riskItemSchema),
    emergencyPlan: z.object({ code: z.string(), title: z.string(), version: z.number().int() }).nullable(),
  }),
  pts: z.array(z.object({ documentId: z.string(), title: z.string(), internalCode: z.string().nullable() })),
  // Bloque N°4 (art. 15 inc. 3 N°4 DS 44): las sustancias del puesto con su HDS (Tanda 3, RIE-17).
  // `default([])`: los registros anteriores no las guardaban.
  sustancias: z.object({
    delivered: z.boolean(),
    notes: z.string(),
    items: z.array(z.object({
      id: z.string(),
      name: z.string(),
      sdsPath: z.string().nullable(),
      sdsIssuedOn: z.string().nullable(),
      sdsVersion: z.string().nullable(),
      hazardClasses: z.array(z.string()),
      unNumber: z.string().nullable(),
    })).default([]),
  }),
  checks: z.object({ lugar: z.boolean(), riesgos: z.boolean(), pts: z.boolean(), sustancias: z.boolean() }),
})
export type RiskInfoContent = z.infer<typeof riskInfoContentSchema>

/** Los cuatro contenidos deben estar marcados como informados para registrar. */
export function missingContentBlocks(checks: RiskInfoContent["checks"]): RiskInfoBlockKey[] {
  return RISK_INFO_BLOCKS.filter((block) => !checks[block.key]).map((block) => block.key)
}

// ── Inicio de labores (PER-05) ────────────────────────────────────────────

export type WorkStart = { date: string; source: WorkStartSource } | null

/** Contrato de Talana (`startsOn ?? hiredOn`), luego el alta en la dotación; si no hay ninguno, queda a mano. */
export function resolveWorkStart(input: {
  talanaStartsOn?: string | null
  talanaHiredOn?: string | null
  altaOn?: string | null
}): WorkStart {
  const talana = input.talanaStartsOn || input.talanaHiredOn
  if (talana) return { date: talana, source: "talana" }
  if (input.altaOn) return { date: input.altaOn, source: "alta" }
  return null
}

export type DeliveryTiming = "a_tiempo" | "despues_inicio" | "sin_dato"

/**
 * ¿Se informó antes de iniciar labores? Compara días de Chile: informar el
 * mismo día del inicio cuenta a tiempo, porque la hora de inicio no se registra.
 */
export function deliveryTiming(informedOn: string | null, workStartedOn: string | null): DeliveryTiming {
  if (!informedOn || !workStartedOn) return "sin_dato"
  return informedOn > workStartedOn ? "despues_inicio" : "a_tiempo"
}

/** Mensaje de estado de un registro que todavía no se informa («vence el día del ingreso»). */
export function pendingDueMessage(dueOn: string | null, today: string): string {
  if (!dueOn) return "Pendiente de informar"
  if (dueOn < today) return `Vencida desde el ${dueOn.split("-").reverse().join("-")}`
  if (dueOn === today) return "Pendiente: vence hoy, el día del ingreso"
  return "Pendiente, vence el día del ingreso"
}

/** Días corridos entre dos días `YYYY-MM-DD` (negativo si `to` es anterior). */
export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)))
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)))
  return Math.round((b - a) / 86_400_000)
}

// ── Estado y firmas ──────────────────────────────────────────────────────

/** Las dos firmas que cierran el registro. */
export const RISK_INFO_SIGNATURE_ROLES = ["trabajador", "informante"] as const

/** `firmado` sólo con las dos firmas efectivas; cualquier otro caso informado queda con la firma pendiente. */
export function statusFromSignatures(signatures: ReadonlyArray<{ role: string; method: string; voidedAt: string | null }>): "firmado" | "firma_pendiente" {
  const effective = (role: string) => signatures.some((s) => s.role === role && isEffectiveSignature(s))
  return RISK_INFO_SIGNATURE_ROLES.every(effective) ? "firmado" : "firma_pendiente"
}

/** Plazo interno para completar la firma, desde el día en que se informó. */
export function signatureDueOn(informedOn: string): string {
  return addDaysToPlainDate(informedOn, SIGNATURE_PENDING_GRACE_DAYS)
}

// ── Disparadores ─────────────────────────────────────────────────────────

/** Idempotencia del alta de registros pendientes: el mismo hecho no abre dos. */
export function entryTriggerRef(kind: "alta" | "traslado" | "reactivacion", occurredOn: string): string {
  return kind === "alta" ? "ingreso:alta" : `${kind}:${occurredOn}`
}

export function miperTriggerRef(matrixId: string): string {
  return `miper:${matrixId}`
}

export function reasonForEntry(kind: "alta" | "traslado" | "reactivacion"): RiskInfoReason {
  return kind === "alta" ? "ingreso" : kind
}

// ── Cola «Sin información de riesgos» (PER-13) ────────────────────────────

export type RiskInfoQueueRecord = { id: string; status: string; createdAt: string; voidedAt: string | null; dueOn: string | null; reason: string }

export type PendingState =
  | { kind: "sin_registro" }
  | { kind: "pendiente" | "firma_pendiente"; record: RiskInfoQueueRecord }

/**
 * Qué le falta a una persona de la dotación activa. `null` = al día.
 * Un registro firmado la deja al día salvo que exista uno posterior pendiente
 * (un cambio de proceso, por ejemplo): ese vuelve a abrir el compromiso.
 */
export function pendingStateOf(records: readonly RiskInfoQueueRecord[]): PendingState | null {
  const live = records.filter((r) => r.voidedAt === null && r.status !== "anulado")
  if (live.length === 0) return { kind: "sin_registro" }
  const open = live.filter((r) => r.status === "pendiente" || r.status === "firma_pendiente").sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const lastSigned = live.filter((r) => r.status === "firmado").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const firstOpen = open.find((r) => !lastSigned || r.createdAt > lastSigned.createdAt) ?? (lastSigned ? undefined : open[0])
  if (firstOpen) return { kind: firstOpen.status as "pendiente" | "firma_pendiente", record: firstOpen }
  return lastSigned ? null : { kind: "sin_registro" }
}
