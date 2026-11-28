"use server"

import { and, eq, inArray, ne } from "drizzle-orm"
import { db } from "@/db"
import { fuelAnomalyCases, fuelOperationBatches, fuelOperationRecords, fuelVehicles, worksites } from "@/db/schema"
import { requirePermission } from "@/lib/auth/can"
import { isGlobalRole } from "@/lib/auth/scope"
import { recordAudit } from "@/lib/audit"
import { auditResetDecisions } from "@/lib/combustibles/projection-audit"
import { projectOperationRecords, removeProjectionsForOperationBatch } from "@/lib/combustibles/control/projection"
import { requireGlobalImportSession } from "@/lib/combustibles/operations-import-shared"
import { isValidReason, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import type { ActionState } from "@/lib/validation/masters"
import { FUEL_PATHS } from "@/lib/combustibles/routes"
import { revalidateFuel } from "@/lib/combustibles/revalidate"

export async function revertBatchOperationsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requireGlobalImportSession("combustibles:revert") }
  catch (e) { return { ok: false, message: e instanceof Error ? e.message : "Sin permisos" } }

  const batchId = String(formData.get("batchId") ?? "")
  if (!batchId) return { ok: false, message: "Lote requerido" }
  // Borrar cargas y recalcular rendimientos es irreversible: se exige el porqué (CMB-2).
  const reason = String(formData.get("reason") ?? "").trim()
  if (!isValidReason(reason)) return { ok: false, message: `Indica el motivo de la reversa (mínimo ${REASON_MIN_LENGTH} caracteres)` }

  const batch = await db.query.fuelOperationBatches.findFirst({ where: eq(fuelOperationBatches.id, batchId) })
  if (!batch) return { ok: false, message: "Lote no encontrado" }
  if (batch.estado === "revertido") return { ok: false, message: "Este lote ya fue revertido" }

  const outcome = await db.transaction(async (tx) => {
    // Primero el estado, condicionado: el UPDATE toma el candado de la fila del
    // lote, así que una segunda reversa simultánea espera, relee `revertido` y
    // no devuelve fila. Sin esto las dos pasaban el chequeo de arriba, borraban
    // y dejaban dos auditorías (CMB-2).
    const marked = await tx.update(fuelOperationBatches)
      .set({ estado: "revertido", updatedAt: new Date().toISOString() })
      .where(and(eq(fuelOperationBatches.id, batchId), ne(fuelOperationBatches.estado, "revertido")))
      .returning({ id: fuelOperationBatches.id })
    if (marked.length === 0) return { reverted: false as const }

    // Después la serie canónica: `removeProjectionsForOperationBatch` ubica las
    // cargas proyectadas por su registro de origen y recalcula el rendimiento de
    // los equipos afectados, así que tiene que correr antes de borrar los
    // registros. Devuelve las cargas con su decisión de revisión: el cascade se
    // lleva también las aprobadas y rechazadas, y quedan en la auditoría (CMB-12).
    const removedLoads = await removeProjectionsForOperationBatch(tx, batchId)
    // Capturar los ids ANTES de borrar: `fuel_anomaly_cases.reference_entity_id`
    // es una referencia polimórfica sin FK (apunta a cualquiera de varias
    // tablas), así que borrar estas filas no falla — deja los casos abiertos
    // apuntando a un `fuel_operation_record` que ya no existe, invisibles pero
    // eternamente "activos" en /combustibles/anomalias.
    const deletedRows = await tx.delete(fuelOperationRecords)
      .where(eq(fuelOperationRecords.batchId, batchId))
      .returning({ id: fuelOperationRecords.id })
    if (deletedRows.length > 0) {
      const deletedIds = deletedRows.map((r) => r.id)
      const now = new Date().toISOString()
      await tx.update(fuelAnomalyCases).set({
        status: "dismissed",
        resolution: `Descartado automáticamente: el lote de origen (${batchId}) fue revertido.`,
        resolvedById: session.user.id,
        resolvedAt: now,
        updatedAt: now,
      }).where(and(
        eq(fuelAnomalyCases.referenceEntityType, "fuel_operation_record"),
        inArray(fuelAnomalyCases.referenceEntityId, deletedIds),
        // No pisar un caso que un humano ya cerró — sólo los que seguían abiertos.
        inArray(fuelAnomalyCases.status, ["open", "in_review", "reopened"]),
      ))
    }

    const loadIdsByReviewStatus: Record<string, string[]> = {}
    for (const load of removedLoads) (loadIdsByReviewStatus[load.reviewStatus] ??= []).push(load.id)
    // La bitácora comparte la transacción: si falla, la reversa no queda
    // confirmada sin dejar rastro.
    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "delete",
      entityType: "fuel_operation_batch",
      entityId: batchId,
      oldState: { estado: batch.estado, loadIdsByReviewStatus },
      newState: { estado: "revertido", deletedRecords: deletedRows.length, deletedLoads: removedLoads.length },
      reason,
    }, tx)
    return { reverted: true as const }
  })

  if (!outcome.reverted) return { ok: false, message: "Este lote ya fue revertido" }

  revalidateFuel()
  return { ok: true, message: "Archivo revertido: sus cargas ya no cuentan y el rendimiento de los equipos se recalculó" }
}

export async function linkOperationVehicleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("combustibles:manage_vehicles", FUEL_PATHS.fuentes) }
  catch { return { ok: false, message: "Sin permisos" } }
  // Los lotes de operaciones son multi-faena: se restringe a roles globales,
  // igual que el resto del flujo (import/preview/confirm/revert/detalle). Sin
  // esto, un rol scoped con manage_vehicles podría vincular registros de
  // faenas que no puede ver invocando la action directamente.
  if (!isGlobalRole(session)) return { ok: false, message: "Requiere acceso global a todas las faenas" }

  const batchId = String(formData.get("batchId") ?? "")
  const plate = String(formData.get("plate") ?? "").trim().toUpperCase()
  const vehicleId = String(formData.get("vehicleId") ?? "")
  if (!batchId || !plate || !vehicleId) return { ok: false, message: "Datos incompletos" }

  const vehicle = await db.query.fuelVehicles.findFirst({ where: eq(fuelVehicles.id, vehicleId) })
  if (!vehicle) return { ok: false, message: "Vehículo no encontrado" }

  // Vincular cambia a qué equipo pertenece la carga: la serie canónica se
  // reproyecta en la misma transacción para que el rendimiento siga al vínculo.
  const updated = await db.transaction(async (tx) => {
    const rows = await tx.update(fuelOperationRecords)
      .set({ vehicleId })
      .where(and(eq(fuelOperationRecords.batchId, batchId), eq(fuelOperationRecords.plate, plate)))
      .returning({ id: fuelOperationRecords.id })
    if (rows.length > 0) {
      const projection = await projectOperationRecords(tx, rows.map((row) => row.id))
      await auditResetDecisions(tx, projection.resetLoadIds, { userId: session.user.id, userEmail: session.user.email ?? undefined }, null)
    }
    // La auditoría comparte la transacción: un vínculo que cambia a qué equipo
    // se imputan las cargas no puede quedar confirmado sin rastro (TRV-2).
    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "update",
      entityType: "fuel_operation_record",
      entityId: batchId,
      newState: { plate, vehicleId, count: rows.length },
    }, tx)
    return rows
  })

  revalidateFuel()
  return { ok: true, message: `${updated.length} registro(s) vinculados a la patente ${vehicle.plate}` }
}

export async function linkOperationWorksiteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("combustibles:manage_vehicles", FUEL_PATHS.fuentes) }
  catch { return { ok: false, message: "Sin permisos" } }
  // Lote multi-faena: restringido a roles globales (ver linkOperationVehicleAction).
  if (!isGlobalRole(session)) return { ok: false, message: "Requiere acceso global a todas las faenas" }

  const batchId = String(formData.get("batchId") ?? "")
  const faenaNombre = String(formData.get("faenaNombre") ?? "")
  const worksiteId = String(formData.get("worksiteId") ?? "")
  if (!batchId || !faenaNombre || !worksiteId) return { ok: false, message: "Datos incompletos" }

  const worksite = await db.query.worksites.findFirst({ where: eq(worksites.id, worksiteId) })
  if (!worksite) return { ok: false, message: "Faena no encontrada" }

  const updated = await db.transaction(async (tx) => {
    const rows = await tx.update(fuelOperationRecords)
      .set({ worksiteId })
      .where(and(eq(fuelOperationRecords.batchId, batchId), eq(fuelOperationRecords.faenaNombre, faenaNombre)))
      .returning({ id: fuelOperationRecords.id })
    if (rows.length > 0) {
      const projection = await projectOperationRecords(tx, rows.map((row) => row.id))
      await auditResetDecisions(tx, projection.resetLoadIds, { userId: session.user.id, userEmail: session.user.email ?? undefined }, worksiteId)
    }
    await recordAudit({
      userId: session.user.id,
      userEmail: session.user.email ?? undefined,
      action: "update",
      entityType: "fuel_operation_record",
      entityId: batchId,
      newState: { faenaNombre, worksiteId, count: rows.length },
    }, tx)
    return rows
  })

  revalidateFuel()
  return { ok: true, message: `${updated.length} registro(s) vinculados a la faena ${worksite.name}` }
}
