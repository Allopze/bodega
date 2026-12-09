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

import { and, eq, inArray, isNull, notInArray } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  fuelVehicles,
  mantWorkOrders,
  preventionEquipmentHolds,
  preventionInspectionFindings,
  preventionInspectionRuns,
  worksites,
  type PreventionEquipmentHold,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { vehicleLabel } from "@/lib/fleet-vehicle-label"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { OT_PERMISSIONS } from "@/lib/mantencion/work-order-states"
import { NO_OPERAR_OVERRIDE_NOTE_MIN } from "@/lib/prevention/inspection-no-operar"
import type { SignatureCaptureInput } from "@/lib/prevention/signatures"
import { createNotifications } from "@/lib/services/notifications"
import { getUserIdsWithPermissionForWorksite } from "@/lib/services/notification-targeting"
import { captureSignature } from "@/lib/services/prevention-signatures"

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

/* ── Lectura: qué equipos están en «No operar» ────────────────────────────── */

export interface OpenEquipmentHoldRow {
  hold: PreventionEquipmentHold
  vehicleLabel: string
  worksiteName: string | null
  /** Inspección que originó el paro, si nació de un hallazgo. */
  runId: string | null
  runCode: string | null
}

/** Inspección a la que pertenece el hallazgo que originó el paro (`sourceRef`). */
async function runOfFindings(client: Client, findingIds: string[]) {
  if (findingIds.length === 0) return new Map<string, { runId: string; runCode: string }>()
  const rows = await client
    .select({ findingId: preventionInspectionFindings.id, runId: preventionInspectionRuns.id, runCode: preventionInspectionRuns.code })
    .from(preventionInspectionFindings)
    .innerJoin(preventionInspectionRuns, eq(preventionInspectionRuns.id, preventionInspectionFindings.runId))
    .where(inArray(preventionInspectionFindings.id, findingIds))
  return new Map(rows.map((row) => [row.findingId, { runId: row.runId, runCode: row.runCode }]))
}

/** Los paros abiertos dentro del alcance de faenas de quien mira, del más antiguo al más reciente. */
export async function listOpenEquipmentHolds(scope: WorksiteScope, client: Client = db): Promise<OpenEquipmentHoldRow[]> {
  if (scope.mode === "none" || (scope.mode === "some" && scope.ids.length === 0)) return []
  const rows = await client
    .select({ hold: preventionEquipmentHolds, plate: fuelVehicles.plate, code: fuelVehicles.code, worksiteName: worksites.name })
    .from(preventionEquipmentHolds)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, preventionEquipmentHolds.vehicleId))
    .leftJoin(worksites, eq(worksites.id, preventionEquipmentHolds.worksiteId))
    .where(and(
      isNull(preventionEquipmentHolds.releasedAt),
      scope.mode === "some" ? inArray(preventionEquipmentHolds.worksiteId, scope.ids) : undefined,
    ))
    .orderBy(preventionEquipmentHolds.heldAt)
  const runs = await runOfFindings(client, rows.flatMap((row) => row.hold.source === "inspection_finding" && row.hold.sourceRef ? [row.hold.sourceRef] : []))
  return rows.map((row) => {
    const run = row.hold.sourceRef ? runs.get(row.hold.sourceRef) : undefined
    return {
      hold: row.hold,
      vehicleLabel: vehicleLabel({ plate: row.plate, code: row.code }),
      worksiteName: row.worksiteName,
      runId: run?.runId ?? null,
      runCode: run?.runCode ?? null,
    }
  })
}

/**
 * Órdenes de trabajo correctivas todavía abiertas que nacieron de hallazgos de la
 * inspección que originó el paro. Mientras sigan abiertas la reparación no
 * terminó: liberar exige nota explícita de quien tiene la revisión.
 */
export async function listOpenCorrectiveWorkOrders(hold: Pick<PreventionEquipmentHold, "vehicleId" | "source" | "sourceRef">, client: Client = db) {
  if (hold.source !== "inspection_finding" || !hold.sourceRef) return []
  const [finding] = await client.select({ runId: preventionInspectionFindings.runId })
    .from(preventionInspectionFindings).where(eq(preventionInspectionFindings.id, hold.sourceRef)).limit(1)
  if (!finding) return []
  const runFindings = await client.select({ id: preventionInspectionFindings.id })
    .from(preventionInspectionFindings).where(eq(preventionInspectionFindings.runId, finding.runId))
  if (runFindings.length === 0) return []
  return client.select({ id: mantWorkOrders.id, folio: mantWorkOrders.folio, status: mantWorkOrders.status })
    .from(mantWorkOrders)
    .where(and(
      eq(mantWorkOrders.vehicleId, hold.vehicleId),
      inArray(mantWorkOrders.inspectionFindingId, runFindings.map((row) => row.id)),
      notInArray(mantWorkOrders.status, ["anulada", "cerrada"]),
    ))
}

/** El paro abierto del equipo con lo que la pantalla necesita para mostrarlo y liberarlo. */
export async function getEquipmentHoldView(vehicleId: string, client: Client = db) {
  const hold = await getOpenEquipmentHold(vehicleId, client)
  if (!hold) return null
  const [run, openWorkOrders] = await Promise.all([
    runOfFindings(client, hold.sourceRef && hold.source === "inspection_finding" ? [hold.sourceRef] : []),
    listOpenCorrectiveWorkOrders(hold, client),
  ])
  const found = hold.sourceRef ? run.get(hold.sourceRef) : undefined
  return { hold, runId: found?.runId ?? null, runCode: found?.runCode ?? null, openWorkOrders }
}

/* ── Aviso inmediato ──────────────────────────────────────────────────────── */

/**
 * Avisa del paro a la jefatura de la faena y a Prevención (quien ejecuta y quien
 * revisa inspecciones en la faena), a Mantención (jefatura de OT) y a quien
 * administra la flota. Post-commit y sin propagar el error: una notificación
 * caída no puede revertir un paro ya confirmado. Una sola vez por paro
 * (`dedupeKey`). Como ya sale aquí, `createFindingCapa` no repite el aviso de
 * «falla crítica» para los hallazgos de la inspección que originó el paro.
 */
export async function notifyEquipmentHold(input: {
  hold: Pick<PreventionEquipmentHold, "id" | "vehicleId" | "worksiteId" | "reason">
  vehicleLabel: string
  runId: string | null
  actorUserId: string | null
}): Promise<void> {
  try {
    const worksiteId = input.hold.worksiteId
    if (!worksiteId) return
    const groups = await Promise.all([
      getUserIdsWithPermissionForWorksite("prevention:inspections:execute", worksiteId),
      getUserIdsWithPermissionForWorksite("prevention:inspections:review", worksiteId),
      getUserIdsWithPermissionForWorksite(OT_PERMISSIONS.manage, worksiteId),
      getUserIdsWithPermissionForWorksite("combustibles:manage_vehicles", worksiteId),
    ])
    const targets = [...new Set(groups.flat())].filter((id) => id !== input.actorUserId)
    if (targets.length === 0) return
    await createNotifications(targets, {
      type: "system_alert",
      title: `NO OPERAR: ${input.vehicleLabel}`,
      body: `${input.hold.reason} El equipo queda detenido hasta que Mantención lo corrija y se libere con firma.`,
      entityType: input.runId ? "inspection_run" : "fuel_vehicle",
      entityId: input.runId ?? input.hold.vehicleId,
      entityHref: input.runId ? `/prevencion/inspecciones/${input.runId}` : `/flota/${input.hold.vehicleId}`,
      dedupeKey: `equipment-hold:${input.hold.id}`,
    })
  } catch (error) {
    logger.error({ err: error }, "[equipment-holds] no se pudo avisar del paro")
  }
}

/* ── Liberación con firma ─────────────────────────────────────────────────── */

export interface ReleaseHoldAccess {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}

/**
 * Libera el paro con nota y firma, en una sola transacción: la firma
 * (`equipment_release`, `subjectId` = id del paro) y el cierre del paro quedan
 * juntos o ninguno.
 *
 * Quién libera: `prevention:inspections:review` en cualquier caso;
 * `prevention:inspections:execute` sólo cuando no queda una OT correctiva
 * abierta (la reparación terminó). Con una OT abierta, sólo quien revisa puede
 * liberar, y debe marcar `overrideOpenWorkOrder` y escribir una nota de al menos
 * 10 caracteres que lo justifique.
 */
export async function releaseEquipmentHoldWithSignature(
  input: { holdId: string; releaseNote: string; signature: SignatureCaptureInput; overrideOpenWorkOrder?: boolean },
  access: ReleaseHoldAccess,
): Promise<{ hold: PreventionEquipmentHold; signatureId: string }> {
  const canReview = access.permissions.includes("prevention:inspections:review")
  const canExecute = access.permissions.includes("prevention:inspections:execute")
  if (!canReview && !canExecute) throw new EquipmentHoldError("No tienes permiso para liberar equipos.")

  return db.transaction(async (tx) => {
    const [hold] = await tx.select().from(preventionEquipmentHolds).where(eq(preventionEquipmentHolds.id, input.holdId)).limit(1)
    const inScope = hold && (access.scope.mode === "all" || (hold.worksiteId !== null && access.scope.mode === "some" && access.scope.ids.includes(hold.worksiteId)))
    if (!hold || !inScope) throw new EquipmentHoldError("El paro no existe o está fuera de tu alcance.")
    if (hold.releasedAt) throw new EquipmentHoldError("El paro ya fue liberado.")

    const openWorkOrders = await listOpenCorrectiveWorkOrders(hold, tx)
    if (openWorkOrders.length > 0) {
      const folios = openWorkOrders.map((order) => order.folio).join(", ")
      if (!canReview) {
        throw new EquipmentHoldError(`La orden de trabajo ${folios} sigue abierta: sólo quien revisa inspecciones puede liberar el equipo antes de que se cierre.`)
      }
      if (!input.overrideOpenWorkOrder) {
        throw new EquipmentHoldError(`La orden de trabajo ${folios} sigue abierta. Para liberar igual, marca que lo haces con la orden abierta y explica por qué.`)
      }
      if (input.releaseNote.trim().length < NO_OPERAR_OVERRIDE_NOTE_MIN) {
        throw new EquipmentHoldError(`Con la orden de trabajo abierta, explica por qué se libera (al menos ${NO_OPERAR_OVERRIDE_NOTE_MIN} caracteres).`)
      }
    }

    const released = await releaseEquipmentHold(tx, { holdId: hold.id, releasedByUserId: access.userId, releaseNote: input.releaseNote })
    const signature = await captureSignature(tx, {
      subjectType: "equipment_release",
      subjectId: hold.id,
      role: canReview ? "prevencionista" : "supervisor",
      signature: input.signature,
      worksiteId: hold.worksiteId,
      capturedByUserId: access.userId,
    })
    return { hold: released, signatureId: signature.id }
  })
}
