import { z } from "zod"
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { id, isoDateTime, uuid } from "./primitives"

// ── Pedidos del mecánico a su jefatura: POST /api/mantencion/sync/solicitudes ────────────────────────────────────────
//
// `mant_mechanic_requests` (Oleada 3). Dos clases:
//  - `work_order` («Avisar a mi jefatura», MEC-OT-REQ): el mecánico no tiene `mant:ot:create`, así que en vez de pedir la OT de
//    palabra la pide desde el teléfono con el equipo y una línea de texto. Nace «por asignar» y avisa a la jefatura.
//  - `correction` («Pedir corrección», MEC-COR-1): algo que ya envió y no puede editar (un registro firmado, el ingreso de una
//    OT o una nota de pedido). No cambia nada: deja el pedido con su motivo y avisa a quien lo corrige.
//
// `id` lo genera el teléfono y es la clave de idempotencia: el mismo pedido enviado tres veces deja uno.

/** Lo que se puede pedir corregir: un registro firmado, el ingreso a taller de una OT o una nota de pedido. */
export const CORRECTION_TARGETS = ["record", "entry", "note"] as const
export type CorrectionTarget = (typeof CORRECTION_TARGETS)[number]

/** Cómo se nombra cada destino en una frase («Corrección del registro MC-BIO-0101»). */
export const CORRECTION_TARGET_LABELS: Record<CorrectionTarget, string> = {
  record: "registro",
  entry: "ingreso a taller",
  note: "nota de pedido",
}

/** Mínimo y máximo de la línea de un pedido y del motivo de una corrección: el umbral único de los motivos del repo. */
export const MECHANIC_REQUEST_TEXT_MIN = REASON_MIN_LENGTH
export const MECHANIC_REQUEST_TEXT_MAX = 500

const requestText = (what: string) => z.string().trim()
  .min(MECHANIC_REQUEST_TEXT_MIN, `${what} (al menos ${MECHANIC_REQUEST_TEXT_MIN} letras).`)
  .max(MECHANIC_REQUEST_TEXT_MAX, `Es demasiado largo (máximo ${MECHANIC_REQUEST_TEXT_MAX} letras).`)

const requestBase = { id: uuid, deviceId: uuid, appVersion: z.string().max(40), createdAt: isoDateTime }

export const mechanicRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    ...requestBase,
    kind: z.literal("work_order"),
    vehicleId: id,
    /** La falla o el trabajo que pide, en una línea («Se cortó una manguera del turbo»). */
    text: requestText("Cuenta qué necesitas"),
    /**
     * «Pedir otra igual» (F95): sin esto, un pedido de quien ya tiene una OT «por asignar» pedida para ese mismo equipo no crea otra
     * (el servidor contesta con la que ya estaba). Sólo lo manda quien lo eligió a propósito en la hoja.
     */
    allowDuplicate: z.boolean().optional(),
  }),
  z.object({
    ...requestBase,
    kind: z.literal("correction"),
    /** Qué se pide corregir; para `entry`, el id de la OT. */
    target: z.object({ type: z.enum(CORRECTION_TARGETS), id }),
    /** Qué está mal y cómo debería quedar. */
    text: requestText("Cuenta qué hay que corregir"),
  }),
])
export type SyncMechanicRequest = z.infer<typeof mechanicRequestSchema>
export type SyncWorkOrderRequest = Extract<SyncMechanicRequest, { kind: "work_order" }>
export type SyncCorrectionRequest = Extract<SyncMechanicRequest, { kind: "correction" }>

/** Misma semántica de HTTP que `SyncRecordResponse` (409/422 = rechazo definitivo). */
export type SyncMechanicRequestResponse =
  | {
    ok: true; id: string; kind: "work_order" | "correction"; receivedAt: string; duplicate: boolean; workOrderId?: string; workOrderFolio?: string
    /** F95: no se creó otra OT porque la misma persona ya tenía una «por asignar» para ese equipo; `workOrderId`/`workOrderFolio` son los de esa. */
    alreadyRequested?: true
  }
  | { ok: false; code: "rejected" | "invalid"; message: string; field?: string }

/**
 * Anular el pedido de repuestos propio mientras siga «Enviada» (MEC-COR-4): `POST /api/mantencion/sync/notas-pedido/anular`. No es un
 * pedido a la jefatura sino una acción inmediata de quien pidió: necesita señal y se contesta al instante.
 */
export const voidOwnNoteSchema = z.object({
  noteId: id,
  reason: z.string().trim()
    .min(REASON_MIN_LENGTH, `Cuenta por qué lo anulas (al menos ${REASON_MIN_LENGTH} letras).`)
    .max(REASON_MAX_LENGTH, `El motivo es demasiado largo (máximo ${REASON_MAX_LENGTH} letras).`),
})
export type VoidOwnNote = z.infer<typeof voidOwnNoteSchema>

/** Lo que contesta `POST /api/mantencion/sync/notas-pedido/anular`: 200 con `ok: true` (también si ya estaba anulada); 409/422 es un rechazo con su motivo. */
export type SyncVoidOwnNoteResponse =
  | { ok: true; message: string; receivedAt: string }
  | { ok: false; code: "rejected" | "invalid"; message: string; field?: string }

/**
 * Lo que el catálogo cuenta de los pedidos del propio mecánico (`MantCatalog.ownRequests`): las OT que pidió y siguen «por asignar»
 * («Esperando OT») y las correcciones que pidió y siguen abiertas («Corrección pedida»). Con eso la app lo dice sin que el teléfono
 * lo deduzca.
 */
export interface CatalogMechanicRequest {
  /** El id con el que el teléfono lo envió (`SyncMechanicRequest.id`): no se lista dos veces el que aún está en la cola. */
  id: string
  kind: "work_order" | "correction"
  createdAt: string
  text: string
  /** `work_order`: la OT que nació del pedido. `correction` sobre un ingreso: la OT del ingreso. */
  workOrderId: string | null
  workOrderFolio: string | null
  /** El equipo del pedido o del destino de la corrección; `null` si no lo tiene (una nota sin OT). */
  vehicleId: string | null
  equipmentCode: string | null
  equipmentPlate: string | null
  /** `correction`: qué se pidió corregir y su id (para `entry`, el de la OT). `null` en un pedido de OT. */
  target: { type: CorrectionTarget; id: string } | null
}
