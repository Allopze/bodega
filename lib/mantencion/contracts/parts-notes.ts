import { z } from "zod"
import { isWholeCents } from "@/lib/stock/quantity"
import { requiresWholeQuantity } from "@/lib/utils"
import { id, isoDateTime, uuid } from "./primitives"

// ── Notas de pedido: POST /api/mantencion/sync/notas-pedido ─────────────────
//
// El mecánico pide repuestos para una OT asignada (ADR mantención 0001). `id`
// lo genera el teléfono y es la clave de idempotencia: la misma NP llega tres
// veces por mala señal y queda una.

export const MANT_PARTS_NOTE_MAX_LINES = 20

/**
 * Lo que se contesta a quien crea una NP con destino «faena» sin OT (ADR 0001, D35, 2026-12-02; destino «taller» desde
 * 2026-12-11): la web, el teléfono y el formulario dicen lo mismo.
 */
export const NOTE_NEEDS_WORK_ORDER = "Una nota para un equipo de faena necesita su orden de trabajo: elige la OT del equipo, o marca el destino «Taller» si son insumos del taller."

/**
 * Destino de la NP (2026-12-11): `faena` = para un equipo o una reparación (exige OT, como siempre); `taller` = insumos o
 * stock del taller (soldadura, discos, herramientas), con OT opcional. Un teléfono viejo no lo manda y vale `faena`.
 */
export const PARTS_NOTE_DESTINATIONS = ["faena", "taller"] as const
export type PartsNoteDestination = (typeof PARTS_NOTE_DESTINATIONS)[number]
export const PARTS_NOTE_DESTINATION_LABELS: Record<PartsNoteDestination, string> = { faena: "Faena", taller: "Taller" }

export const partsNoteLineSchema = z.object({
  description: z.string().trim().min(3, "Describe el repuesto (al menos 3 letras).").max(300),
  quantity: z.number().positive("La cantidad debe ser mayor que cero.").max(100_000),
  unitOfMeasure: z.string().trim().min(1).max(40),
  partNumber: z.string().trim().max(80).nullable(),
  /** Producto del catálogo de repuestos, si se eligió de la lista. */
  productId: id.nullable(),
  /** Cargo de la línea (ADR 0001, 2026-11-27): equipo o centro de costo de la faena; opcionales. Teléfonos viejos no los mandan. */
  chargeVehicleId: id.nullish(),
  chargeCostCenterId: id.nullish(),
  suggestedSupplierId: id.nullish(),
  supplierHint: z.string().trim().max(120).nullish(),
}).superRefine((line, ctx) => {
  // UI-NP-26: decimales sólo en unidades fraccionables (metro, litro, kg); hasta dos decimales, como el PC y el servidor de stock.
  if (!isWholeCents(line.quantity)) {
    ctx.addIssue({ code: "custom", path: ["quantity"], message: "La cantidad admite como máximo dos decimales." })
  } else if (requiresWholeQuantity(line.unitOfMeasure) && !Number.isInteger(line.quantity)) {
    ctx.addIssue({ code: "custom", path: ["quantity"], message: "Esta unidad se pide en cantidades enteras." })
  }
})
export type SyncPartsNoteLine = z.infer<typeof partsNoteLineSchema>

/**
 * Nota desde el teléfono. Con OT (lo de siempre: `workOrderId`, la faena sale de la OT) o SIN OT (`worksiteId`: pedido de
 * taller o reposición). `urgent` es la urgencia que fija quien pide; si no viene, vale lo de `equipmentStopped`.
 */
export const partsNoteSchema = z.object({
  id: uuid,
  destination: z.enum(PARTS_NOTE_DESTINATIONS).default("faena"),
  workOrderId: id.nullish(),
  worksiteId: id.nullish(),
  deviceId: uuid,
  appVersion: z.string().max(40),
  createdAt: isoDateTime,
  /** «El equipo está detenido esperando esto»: la solicitud nace con urgencia crítica. */
  equipmentStopped: z.boolean().default(false),
  urgent: z.boolean().optional(),
  notes: z.string().trim().max(500).nullable(),
  lines: z.array(partsNoteLineSchema).min(1, "Agrega al menos un repuesto.").max(MANT_PARTS_NOTE_MAX_LINES),
})
export type SyncPartsNote = z.infer<typeof partsNoteSchema>

/** Misma semántica de HTTP que `SyncRecordResponse` (409/422 = rechazo definitivo). */
export type SyncPartsNoteResponse =
  | { ok: true; id: string; noteId: string; code: string; receivedAt: string; duplicate: boolean }
  | { ok: false; code: "rejected" | "invalid"; message: string; field?: string }

/**
 * Estado de la cabecera de una NP (ADR 0001, 2026-11-27). `aceptada` y `en_espera` los fija jefatura; los demás los da el
 * estado de sus líneas (`deriveNoteStatus`). Una NP abierta es cualquiera que no esté cerrada, rechazada ni anulada.
 */
export const PARTS_NOTE_STATUSES = [
  "enviada", "aceptada", "en_espera", "en_gestion", "en_compra", "recibida_parcial", "cerrada", "rechazada", "anulada",
] as const
export type PartsNoteStatus = (typeof PARTS_NOTE_STATUSES)[number]

/** Estados en que la NP ya no se resuelve: cerrada, rechazada o anulada. */
export const PARTS_NOTE_CLOSED_STATUSES: readonly PartsNoteStatus[] = ["cerrada", "rechazada", "anulada"]

/** La NP sigue abierta (aún puede resolverse, comprarse o recibirse). Lo comparten el servidor y la UI. */
export function isPartsNoteOpen(status: PartsNoteStatus | string): boolean {
  return !(PARTS_NOTE_CLOSED_STATUSES as readonly string[]).includes(status)
}

/**
 * Etapa legible de una línea de NP, ya calculada por el servidor:
 * `pedido` (jefatura no la resuelve aún), `en_compra` (hay solicitud y no ha
 * llegado nada), `en_bodega` (llegó o se apartó del stock de la faena),
 * `rechazado` (con motivo).
 */
export type PartsNoteLineStage = "pedido" | "en_compra" | "en_bodega" | "rechazado"
