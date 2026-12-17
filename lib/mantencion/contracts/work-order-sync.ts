import { z } from "zod"
import type { OtStatus } from "../work-order-states"
import { OT_LABOR_HOURS_MAX } from "../work-order-states"
import { CLOSURE_TEXT_MIN } from "../../services/mantencion/work-orders/closure-rules"
import { id, isoDate, isoDateTime, uuid } from "./primitives"
import type { SyncWarning } from "./records"

// ── Órdenes de trabajo: POST /api/mantencion/sync/ot ─────────────────────────
//
// Operaciones del mecánico sobre una OT. `id` es la clave de idempotencia (la
// misma operación llega tres veces y queda un evento); el servidor no exige
// versión: guarda el estado bajo bloqueo y rechaza lo que ya no corresponde.

/** Datos de INGRESO A TALLER. La lectura que exige el servidor es la de la unidad del equipo. */
/** A lo más `decimals` decimales: la base guarda numeric con esa escala y redondearía en silencio (OT-9). */
function maxDecimals(decimals: number) {
  const factor = 10 ** decimals
  return (value: number) => Math.abs(value * factor - Math.round(value * factor)) < 1e-6
}

/** Lectura de ingreso a taller: `numeric(14,1)` en `mant_work_orders`. */
const entryReading = z.number().finite().min(0).max(99_999_999).refine(maxDecimals(1), "Usa como máximo un decimal en la lectura.")

/** Horas hombre al terminar la OT desde el teléfono (OT-7): mismas reglas que el PC, `numeric(8,2)`. */
const finishLaborHours = z.number().finite().min(0).max(OT_LABOR_HOURS_MAX).refine(maxDecimals(2), "Usa como máximo dos decimales en las horas hombre.")

/**
 * Diagnóstico y trabajo realizado al terminar (Trinorma 2026-12). Opcionales en el contrato: las apps anteriores no los
 * mandan, y el cierre de una correctiva es quien los exige. Un diagnóstico que llega escrito tiene el mínimo del cierre
 * (`CLOSURE_TEXT_MIN`); vacío equivale a no enviarlo. Los dos tienen el tope de la base (4.000 caracteres).
 */
const finishDiagnosis = z.string().trim().max(4000)
  .refine((text) => text.length === 0 || text.length >= CLOSURE_TEXT_MIN, `El diagnóstico necesita al menos ${CLOSURE_TEXT_MIN} caracteres.`)
const finishWorkPerformed = z.string().trim().max(4000)

export const workOrderEntrySchema = z.object({
  /** `interno` se muestra «Propio» (2026-12-17); el valor no cambia. */
  workshopKind: z.enum(["interno", "externo"]),
  /**
   * Taller del catálogo, del MISMO tipo que `workshopKind` (lo exige el servidor y la FK compuesta de la OT). Obligatorio si
   * `externo`. En `interno`, un taller propio o `null` = «Sin taller (en la faena)», que es también lo que manda una app
   * anterior a los talleres propios.
   */
  workshopId: id.nullable(),
  workshopManagerName: z.string().trim().max(120).nullable(),
  operatorDriverId: id.nullable(),
  operatorName: z.string().trim().max(120).nullable(),
  entryAt: isoDateTime,
  odometer: entryReading.nullable(),
  hourmeter: entryReading.nullable(),
  estimatedDeliveryDate: isoDate,
})
export type WorkOrderEntryPayload = z.infer<typeof workOrderEntrySchema>

const workOrderOpBase = { id: uuid, workOrderId: id, createdAt: isoDateTime, deviceId: uuid }

/** Lo que la app puede enviar. «Tomar» se retiró (2026-11): las OT las asigna la jefatura o el administrador de contrato. */
export const workOrderOpSchema = z.discriminatedUnion("action", [
  z.object({ ...workOrderOpBase, action: z.literal("start"), entry: workOrderEntrySchema }),
  z.object({
    ...workOrderOpBase,
    action: z.literal("estimate"),
    estimatedDeliveryDate: isoDate,
    /** Obligatorio (`REASON_MIN_LENGTH`, 10) al cambiar una fecha estimada que ya existía. */
    reason: z.string().trim().max(500).nullable(),
  }),
  z.object({
    ...workOrderOpBase,
    action: z.literal("items"),
    marks: z.array(z.object({ itemId: id, done: z.enum(["si", "no"]), note: z.string().trim().max(300).nullable() })).max(24),
    added: z.array(z.object({ id: uuid, kind: z.enum(["anexo", "mantencion"]), description: z.string().trim().min(3).max(300) })).max(24),
  }),
  z.object({
    ...workOrderOpBase,
    action: z.literal("finish"),
    exitAt: isoDateTime,
    note: z.string().trim().max(1000).nullable(),
    /** Opcional: las apps anteriores no lo envían y la jefatura puede completarlas en el PC. */
    laborHours: finishLaborHours.nullable().optional(),
    /** Opcionales (Trinorma 2026-12): la app los pide para una correctiva de reglas v1; las apps anteriores no los mandan. */
    diagnosis: finishDiagnosis.nullable().optional(),
    workPerformed: finishWorkPerformed.nullable().optional(),
  }),
])
export type WorkOrderOpPayload = z.infer<typeof workOrderOpSchema>
export type WorkOrderOpAction = WorkOrderOpPayload["action"]

/**
 * Un «tomar» que un teléfono dejó en su cola antes de que se retirara. El
 * servidor lo sigue aceptando sólo para rechazarlo con un motivo legible (o
 * responder el duplicado si ya se había aplicado), no con un error de esquema.
 */
export const legacyTakeOpSchema = z.object({ ...workOrderOpBase, action: z.literal("take") })
export const workOrderOpRequestSchema = z.discriminatedUnion("action", [legacyTakeOpSchema, ...workOrderOpSchema.options])
export type WorkOrderOpRequest = z.infer<typeof workOrderOpRequestSchema>

/** Misma semántica de HTTP que `SyncRecordResponse` (409/422 = rechazo definitivo). */
export type SyncWorkOrderResponse =
  | { ok: true; id: string; workOrderId: string; status: OtStatus; receivedAt: string; duplicate: boolean; warnings: SyncWarning[] }
  | { ok: false; code: "rejected" | "invalid"; message: string; field?: string }
