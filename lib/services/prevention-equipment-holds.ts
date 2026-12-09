/**
 * lib/services/prevention-equipment-holds.ts
 *
 * Contrato compartido de la Tanda 3 del plan normativo (Paso 0): «No operar».
 * Lo completa la línea 3-C (chequeo preuso: banner, aviso a jefatura, Mantención
 * y Prevención, liberación con firma); la línea 3-F lo llama al declarar un
 * riesgo grave e inminente que involucra un equipo.
 *
 * Es un paro PREVENTIVO: no toca el estado operacional de la flota (sale de la
 * OT) ni `fuel_vehicles.worksite_id` (sólo cambia por traslado).
 */

import { and, eq, isNull } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import { preventionEquipmentHolds, type PreventionEquipmentHold } from "@/db/schema"
import { nanoid } from "@/lib/id"

type Client = DB | Tx

export type EquipmentHoldSource = "inspection_finding" | "imminent_risk" | "manual"

export const EQUIPMENT_HOLD_SOURCE_LABEL: Record<EquipmentHoldSource, string> = {
  inspection_finding: "Falla en chequeo o inspección",
  imminent_risk:      "Riesgo grave e inminente",
  manual:             "Paro manual",
}

export class EquipmentHoldError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "EquipmentHoldError"
  }
}

export async function getOpenEquipmentHold(vehicleId: string, client: Client = db): Promise<PreventionEquipmentHold | null> {
  const [row] = await client
    .select()
    .from(preventionEquipmentHolds)
    .where(and(eq(preventionEquipmentHolds.vehicleId, vehicleId), isNull(preventionEquipmentHolds.releasedAt)))
    .limit(1)
  return row ?? null
}

/**
 * Deja el equipo en «No operar». Idempotente: si ya hay un paro abierto lo
 * devuelve con `created: false` (el segundo hallazgo se suma al mismo paro).
 */
export async function openEquipmentHold(
  client: Client,
  input: {
    vehicleId: string
    worksiteId: string | null
    source: EquipmentHoldSource
    sourceRef: string | null
    reason: string
    heldByUserId: string | null
    heldAt?: string
  },
): Promise<{ hold: PreventionEquipmentHold; created: boolean }> {
  const reason = input.reason.trim()
  if (reason.length < 5) throw new EquipmentHoldError("Escribe el motivo del paro (al menos 5 caracteres).")

  const [created] = await client
    .insert(preventionEquipmentHolds)
    .values({
      id:           nanoid(),
      vehicleId:    input.vehicleId,
      worksiteId:   input.worksiteId,
      source:       input.source,
      sourceRef:    input.sourceRef,
      reason,
      heldAt:       input.heldAt ?? new Date().toISOString(),
      heldByUserId: input.heldByUserId,
    })
    .onConflictDoNothing()
    .returning()
  if (created) return { hold: created, created: true }

  const existing = await getOpenEquipmentHold(input.vehicleId, client)
  if (!existing) throw new EquipmentHoldError("No se pudo registrar el paro del equipo.")
  return { hold: existing, created: false }
}

/**
 * Libera el paro. La firma de quien libera la registra quien llama, en
 * `prevention_signatures` con `subject_type = 'equipment_release'` y
 * `subject_id = holdId`, dentro de la misma transacción.
 */
export async function releaseEquipmentHold(
  client: Client,
  input: { holdId: string; releasedByUserId: string; releaseNote: string; releasedAt?: string },
): Promise<PreventionEquipmentHold> {
  const note = input.releaseNote.trim()
  if (note.length < 5) throw new EquipmentHoldError("Escribe qué se corrigió antes de liberar el equipo (al menos 5 caracteres).")
  const [released] = await client
    .update(preventionEquipmentHolds)
    .set({
      releasedAt:       input.releasedAt ?? new Date().toISOString(),
      releasedByUserId: input.releasedByUserId,
      releaseNote:      note,
    })
    .where(and(eq(preventionEquipmentHolds.id, input.holdId), isNull(preventionEquipmentHolds.releasedAt)))
    .returning()
  if (!released) throw new EquipmentHoldError("El paro ya fue liberado o no existe.")
  return released
}
