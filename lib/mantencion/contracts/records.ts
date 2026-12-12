import { z } from "zod"
import { MANT_EQUIPMENT_FEATURES } from "../features"
import { id, isoDate, isoDateTime, uuid } from "./primitives"

// ── Registros: POST /api/mantencion/sync/registros ───────────────────────────

/**
 * Versión de las reglas de registro con que firmó la app (2026-12): la preventiva y la correctiva llevan OT asignada, y la
 * pauta se elige entre las del tipo de equipo (`allowedScheduleIds` del catálogo). Sin el campo (app anterior o cola guardada
 * antes) el servidor NO exige OT: el registro queda «sin OT», se avisa (`sin_orden_trabajo`) y nunca se rechaza por esto.
 */
export const MANT_RECORD_RULES_VERSION = 2

/** Lo que se le dice al mecánico cuando quiere registrar sin OT asignada (servidor y app dicen lo mismo). */
export const MANT_SIN_OT_MESSAGE = "Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura."

/** ¿Firmó con las reglas nuevas (exige OT y pauta del tipo de equipo)? Sin el marcador, no: la app anterior. */
export function recordRulesAreCurrent(input: { appRulesVersion?: number | null | undefined }): boolean {
  return (input.appRulesVersion ?? 0) >= MANT_RECORD_RULES_VERSION
}

const recordBase = {
  id: uuid,
  vehicleId: id,
  reading: z.number().finite().min(0).max(99_999_999),
  workDate: isoDate,
  signedAt: isoDateTime,
  /** Desde cuándo el teléfono estaba sin señal al firmar; null si firmó con señal. */
  offlineSince: isoDateTime.nullable(),
  deviceId: uuid,
  appVersion: z.string().max(40),
  readingJumpConfirmed: z.boolean(),
  duplicateConfirmed: z.boolean(),
  correctsRecordId: uuid.nullable(),
  photos: z.array(z.object({ id: uuid, kind: z.enum(["filtros", "sticker", "correctiva"]) })).min(1).max(3),
  /**
   * OT a la que pertenece el trabajo (2026-11). Opcional, no sólo nulo: hay
   * colas en teléfonos que se armaron antes de que existiera.
   */
  workOrderId: id.nullable().optional(),
  /**
   * Versión de las reglas con que firmó la app (ver `MANT_RECORD_RULES_VERSION`). Es el marcador explícito que distingue una
   * app nueva (exige OT) de una anterior (acepta el registro sin OT): no se deduce de `appVersion`, que es un texto de build.
   */
  appRulesVersion: z.number().int().positive().max(1000).optional(),
}

export const preventiveRecordSchema = z.object({
  ...recordBase,
  kind: z.literal("P"),
  scheduleId: id,
  scheduleVersion: z.number().int().positive(),
  intervalValue: z.number().int().positive(),
  suggestedIntervalValue: z.number().int().positive(),
  manualScheduleReason: z.string().trim().max(500).nullable(),
  /**
   * Hito que cubre la preventiva (UI-PAN-6, 2026-11-30): lectura nominal, múltiplo de la base de la
   * pauta. Opcional: un teléfono con la versión anterior de la app no lo manda y el servidor lo
   * deriva (lo que no sea el pendiente queda por confirmar, nunca se rechaza).
   */
  milestone: z.number().int().positive().optional(),
  /** Lo que el teléfono creía pendiente; el servidor lo recalcula y sólo deja rastro si difiere. */
  dueMilestone: z.number().int().positive().optional(),
  /**
   * Características con que se armó el checklist en el teléfono (2026-12): congeladas como la versión de la pauta. El servidor
   * arma el checklist con ESTAS, no con las actuales del equipo. Sin el campo (app anterior) arma el checklist con TODAS las
   * características y deja el aviso `features_missing`. Lista cerrada.
   */
  features: z.array(z.enum(MANT_EQUIPMENT_FEATURES)).max(MANT_EQUIPMENT_FEATURES.length).optional(),
  items: z.array(z.object({
    itemKey: z.string().min(1).max(64),
    value: z.enum(["R", "NR", "NA"]),
    reason: z.string().trim().max(300).nullable(),
  })).min(1).max(300),
  notes: z.string().trim().min(3, "Escribe una observación («sin novedad» si no hay nada).").max(2000),
})

export const correctiveExecutorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("yo") }),
  z.object({ kind: z.literal("otro_mecanico"), userId: id }),
  z.object({ kind: z.literal("externo"), workshopId: id }),
])

/** Tope de horas de un trabajo y del total de la correctiva (columna `hours`, regla 9). */
export const MANT_JOB_HOURS_MAX = 72
export const MANT_MAX_JOBS = 20

const jobHours = z.number().min(0.5, "Mínimo 0,5 horas por trabajo.").max(MANT_JOB_HOURS_MAX).refine((value) => Number.isInteger(value * 2), "Las horas van en pasos de 0,5.")

/**
 * Un repuesto usado en el trabajo. `source` (ADR mantención 0001, 2026-11-26):
 * `stock` salió de la bodega de la faena y descuenta (exige `productId` y que el
 * registro esté enlazado a una OT; `allocationId` es la reserva de esa OT que
 * eligió el mecánico); `externo` lo trajo otro, sin movimiento. Sin `source` es
 * el texto libre de siempre: los teléfonos sin actualizar lo siguen mandando así.
 */
export const correctivePartSchema = z.object({
  quantity: z.number().positive().max(100_000),
  description: z.string().trim().min(1).max(300),
  source: z.enum(["stock", "externo"]).optional(),
  productId: id.nullable().optional(),
  allocationId: id.nullable().optional(),
}).refine((part) => part.source !== "stock" || Boolean(part.productId), {
  message: "Elige el repuesto de la bodega.",
  path: ["productId"],
})
export type SyncCorrectivePart = z.infer<typeof correctivePartSchema>

/** Un trabajo de la correctiva: su tipo, sus horas y sus repuestos (o «No se usaron repuestos»). */
export const correctiveJobSchema = z.object({
  workTypeId: id,
  hours: jobHours,
  /** Con `noParts`, `parts` va vacío; sin él, al menos un repuesto (lo exige el servidor con mensaje). */
  noParts: z.boolean(),
  parts: z.array(correctivePartSchema).max(50),
})
export type SyncCorrectiveJob = z.infer<typeof correctiveJobSchema>

export const correctiveRecordSchema = z.object({
  ...recordBase,
  kind: z.literal("C"),
  /** Al menos un trabajo y sin repetir tipo; el total de horas no pasa de 72. */
  jobs: z.array(correctiveJobSchema).min(1, "Agrega al menos un trabajo.").max(MANT_MAX_JOBS)
    .refine((jobs) => new Set(jobs.map((job) => job.workTypeId)).size === jobs.length, "No repitas el mismo tipo de trabajo.")
    .refine((jobs) => jobs.reduce((sum, job) => sum + job.hours, 0) <= MANT_JOB_HOURS_MAX, "El total de horas no puede pasar de 72."),
  /** Componentes cuyo aceite se cambió (catálogo «aceites»: Motor, Transmisión, Corona, Hidráulico). Vacío sólo si `noOilChange`. */
  oilIds: z.array(id),
  noOilChange: z.boolean(),
  /**
   * Litros por componente cambiado (2026-12-11). La app nueva lo manda siempre que hay `oilIds`, uno por componente; un teléfono
   * viejo no lo trae y el cambio queda registrado sin litros. El servidor exige que calce con `oilIds`.
   */
  oilChanges: z.array(z.object({ oilId: id, liters: z.number().positive("Los litros deben ser mayores que cero.").max(5000, "Revisa los litros: más de 5.000 L.") })).max(20).optional(),
  executor: correctiveExecutorSchema,
  description: z.string().trim().min(5, "Describe el trabajo realizado.").max(4000),
  inWorkshop: z.boolean(),
  workshopEntryDate: isoDate.nullable(),
  /** Por qué sigue en taller; obligatorio (≥ 5 caracteres) si `inWorkshop`. */
  workshopReason: z.string().trim().max(1000).nullable(),
  workOrder: z.string().trim().max(60).nullable(),
  /**
   * Conductores de las últimas 24 h. Opcional desde 2026-12-11 (reunión con el jefe de taller): es un dato operacional que no
   * aporta a la mantención y bloqueaba registrar equipos que rotan de faena. La app nueva manda `[]`; un teléfono viejo puede
   * mandar los que eligió y se guardan como siempre (`mant_record_drivers`).
   */
  driverIds: z.array(id).max(20).default([]),
})

export const syncRecordSchema = z.discriminatedUnion("kind", [preventiveRecordSchema, correctiveRecordSchema])
export type SyncRecord = z.infer<typeof syncRecordSchema>
export type SyncPreventiveRecord = z.infer<typeof preventiveRecordSchema>
export type SyncCorrectiveRecord = z.infer<typeof correctiveRecordSchema>

export type SyncWarningCode = "reading_jump" | "duplicate" | "out_of_worksite" | "hours_over_12" | "schedule_outdated" | "features_outdated" | "features_missing" | "sin_orden_trabajo"

export interface SyncWarning {
  code: SyncWarningCode
  message: string
  /** Registro relacionado (la preventiva duplicada). */
  recordId?: string
  folio?: string | null
}

/**
 * Respuesta del envío. `ok: true` también cuando el registro ya existía
 * (idempotencia): mismo folio, misma hora de recepción.
 *
 * `ok: false` con HTTP 409/422 es un RECHAZO definitivo: la app lo deja como
 * «Rechazado» con el motivo y la opción de corregir y reenviar; nunca lo
 * descarta. HTTP 401/403 = credencial vencida o revocada (pedir entrar de
 * nuevo). 408/429/5xx o error de red = reintento con backoff.
 */
/**
 * Códigos de un 401 de sincronización que el teléfono distingue (UI-APP-34): `device_revoked` (jefatura revocó el teléfono) y
 * `session_expired` (la sesión venció). Un 401 sin código o con otro es sesión vencida.
 */
export const SYNC_AUTH_CODES = ["device_revoked", "session_expired"] as const
export type SyncAuthCode = (typeof SYNC_AUTH_CODES)[number]

export function isSyncAuthCode(code: unknown): code is SyncAuthCode {
  return typeof code === "string" && (SYNC_AUTH_CODES as readonly string[]).includes(code)
}

export type SyncRecordResponse =
  | { ok: true; id: string; folio: string; receivedAt: string; duplicate: boolean; warnings: SyncWarning[] }
  | { ok: false; code: "rejected" | "invalid" | "missing_photos" | "unauthorized" | "forbidden" | "rate_limited" | "error" | SyncAuthCode; message: string; field?: string }
