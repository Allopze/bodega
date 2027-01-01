import { trackedVehicleIds } from "../../equipment-tracked"
import { asc, eq, inArray } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { db } from "@/db"
import {
  fuelVehicles, mantRecords, mantSchedules, mantWorkOrderEvents, mantWorkOrderItems, mantWorkOrders, preventionInspectionFindings, users,
  worksites,
} from "@/db/schema"
import { SPECIALTIES, isActionType, workOrderActionType, type Specialty } from "@/lib/mantencion/action-type"
import { equipmentSystemsOf } from "@/lib/mantencion/equipment-systems"
import { daysBetween } from "@/lib/mantencion/readings"
import {
  type OtEventType, type OtItemDone, type OtItemKind, type OtItemOrigin, type OtStatus, type OtWorkshopKind,
} from "@/lib/mantencion/work-order-states"
import { todayInChile } from "@/lib/utils"
import { canSeeRecord, recordVisibility, type MantViewer } from "../../access"
import {
  allowedTransitions, canEditExecution, canEditRequest, canReclassifyWorkOrder, canRegisterWorkOrderRecord,
  canSeeWorkOrder, workOrderVisibility,
} from "../access"
import { closureBlockersOf, closureRulesApply } from "../closure"
import { linkedRecordState } from "../core"
import { loadWorkOrderLinkedWork, summarizeLinkedWork } from "../linked-work"
import { isWaitingParts, loadWorkOrderPartsRequests, partsWaitOf } from "../parts-requests"
import { PARTS_NOTES_VIEW_PERMISSIONS } from "@/components/mantencion/jefatura/notas-pedido/parts-notes-format"
import { pendingPartsNotesBlockers } from "../../parts-notes/close-guard"
import type { WorkOrderDetail, WorkOrderPartUsed } from "../types"
import { currentUnitsOf } from "../current-unit"
import { workshopDays, workshopSpells, type WorkshopEventRow, type WorkshopOtFacts } from "../workshop-time"
import { equipmentWorksite, isoOrNull, iso } from "./common"
import { toListRow } from "./list"

/**
 * Días calendario (Chile) que la OT estuvo en taller, sumando sus tramos; `null` si todavía está en taller o nunca
 * entró. Lo comparten el detalle, el PDF y el Excel. Antes era ingreso → salida con las columnas, y un rechazo lo
 * inflaba con el tiempo operando (OT-2).
 */
export function daysStoppedOf(events: readonly WorkshopEventRow[], row: WorkshopOtFacts): number | null {
  const spells = workshopSpells(events, row)
  const last = spells.at(-1)
  if (!last || last.endAt === null) return null
  return workshopDays(spells)
}

/** Días calendario (Chile) entre el ingreso y la salida de taller; null si falta alguno. Un solo tramo: sin rechazos. */
export function daysStopped(entryAt: string | null, exitAt: string | null): number | null {
  if (!entryAt || !exitAt) return null
  return Math.max(0, daysBetween(todayInChile(entryAt), todayInChile(exitAt)))
}

/** El `changeSet` de un evento de asignación guarda los ids del mecánico (`from`/`to`); los demás eventos no tienen ninguno. */
function assigneeIdsOfEvent(type: string, changeSet: Record<string, unknown> | null): string[] {
  if (type !== "assigned" && type !== "unassigned") return []
  return [changeSet?.from, changeSet?.to].filter((id): id is string => typeof id === "string" && id.length > 0)
}

/**
 * UI-OT-30: la línea de tiempo dice «Asignada a Juan Pérez», no un id. El nombre se agrega al leer el evento, así que
 * también sirve para los eventos ya guardados (que sólo traen ids). No cambia lo que se guardó.
 */
function withAssigneeNames(type: string, changeSet: Record<string, unknown> | null, nameOf: (userId: string | null) => string | null): Record<string, unknown> | null {
  if (type !== "assigned" && type !== "unassigned") return changeSet
  if (!changeSet) return changeSet
  const from = typeof changeSet.from === "string" ? changeSet.from : null
  const to = typeof changeSet.to === "string" ? changeSet.to : null
  return { ...changeSet, fromName: nameOf(from), toName: nameOf(to) }
}

/** Especialidades guardadas, sólo las conocidas y en orden canónico. */
export function specialtiesOf(value: readonly string[] | null | undefined): Specialty[] {
  const stored = new Set(value ?? [])
  return SPECIALTIES.filter((specialty) => stored.has(specialty))
}

const executionWorksite = alias(worksites, "execution_worksite")

/** `null` si no existe o está fuera del alcance (la página responde notFound). */
export async function loadWorkOrderDetail(viewer: MantViewer, id: string): Promise<WorkOrderDetail | null> {
  const [head] = await db
    .select({
      ot: mantWorkOrders, worksiteName: worksites.name, executionWorksiteName: executionWorksite.name,
      equipmentWorksiteId: fuelVehicles.worksiteId, equipmentWorksiteName: equipmentWorksite.name,
    })
    .from(mantWorkOrders)
    .innerJoin(worksites, eq(worksites.id, mantWorkOrders.worksiteId))
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantWorkOrders.vehicleId))
    .innerJoin(equipmentWorksite, eq(equipmentWorksite.id, fuelVehicles.worksiteId))
    .leftJoin(executionWorksite, eq(executionWorksite.id, mantWorkOrders.executionWorksiteId))
    .where(eq(mantWorkOrders.id, id))
    .limit(1)
  if (!head) return null
  const ot = head.ot
  const status = ot.status as OtStatus
  // La OT sigue al equipo: la faena actual del equipo (`vehicleWorksiteId`) decide la visibilidad junto con la de imputación,
  // y es la que da la recepción y la conformidad.
  const facts = {
    status, worksiteId: ot.worksiteId, requestedByUserId: ot.requestedByUserId, assignedToUserId: ot.assignedToUserId,
    vehicleWorksiteId: head.equipmentWorksiteId,
  }
  if (!canSeeWorkOrder(workOrderVisibility(viewer), facts)) return null

  const [itemRows, eventRows, recordRows, findingRows, recordState, partsRequests, linkedWork, pendingNotes] = await Promise.all([
    db.select().from(mantWorkOrderItems).where(eq(mantWorkOrderItems.workOrderId, id))
      .orderBy(asc(mantWorkOrderItems.kind), asc(mantWorkOrderItems.sortOrder), asc(mantWorkOrderItems.createdAt)),
    db.select().from(mantWorkOrderEvents).where(eq(mantWorkOrderEvents.workOrderId, id)).orderBy(asc(mantWorkOrderEvents.createdAt), asc(mantWorkOrderEvents.id)),
    db.select({
      id: mantRecords.id, folio: mantRecords.folio, kind: mantRecords.kind, workDate: mantRecords.workDate, signedAt: mantRecords.signedAt,
      status: mantRecords.status, worksiteId: mantRecords.worksiteId, registeredBy: mantRecords.registeredBy, executorUserId: mantRecords.executorUserId,
    }).from(mantRecords).where(eq(mantRecords.workOrderId, id)).orderBy(asc(mantRecords.signedAt)),
    ot.inspectionFindingId
      ? db.select({ id: preventionInspectionFindings.id, runId: preventionInspectionFindings.runId, capaActionId: preventionInspectionFindings.capaActionId })
        .from(preventionInspectionFindings).where(eq(preventionInspectionFindings.id, ot.inspectionFindingId)).limit(1)
      : Promise.resolve([]),
    // Sólo en taller importa si ya está el trabajo que exige «terminar».
    status === "en_ejecucion" ? linkedRecordState(db, id) : Promise.resolve(null),
    // Ver la OT incluye ver lo pedido para ella y lo que los registros enlazados declararon usar: `canSeeWorkOrder` ya pasó arriba.
    loadWorkOrderPartsRequests(id),
    loadWorkOrderLinkedWork(id),
    // Lo que el cierre va a rechazar por las notas de pedido (F36): la MISMA consulta que `assertNoPendingPartsNotesTx`. Sólo importa
    // cuando el trabajo ya terminó: es cuando alguien va a dar la conformidad.
    status === "trabajo_terminado" || status === "recepcionada" ? pendingPartsNotesBlockers(db, id) : Promise.resolve([]),
  ])

  const userIds = [...new Set([
    ot.requestedByUserId, ot.assignedToUserId, ot.assignedByUserId, ot.startedByUserId, ot.finishedByUserId, ot.receivedByUserId,
    ot.faenaReceivedByUserId, ot.voidedByUserId,
    ...itemRows.map((item) => item.markedByUserId), ...eventRows.map((event) => event.actorUserId),
    ...eventRows.flatMap((event) => assigneeIdsOfEvent(event.type, event.changeSet)),
  ].filter((value): value is string => !!value))]
  const names = new Map((await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, userIds))).map((row) => [row.id, row.name]))
  const nameOf = (userId: string | null) => (userId ? names.get(userId) ?? null : null)

  // Trinorma (2026-12): nombres de las pautas de la preventiva y lo que falta para cerrar (lo mismo que exige el cierre).
  const scheduleIds = [...new Set([ot.scheduleId, ot.suggestedScheduleId].filter((value): value is string => !!value))]
  const scheduleNames = new Map(scheduleIds.length
    ? (await db.select({ id: mantSchedules.id, name: mantSchedules.name }).from(mantSchedules).where(inArray(mantSchedules.id, scheduleIds))).map((row) => [row.id, row.name])
    : [])
  const closureBlockers = status === "cerrada" || status === "anulada" ? [] : await closureBlockersOf(db, ot)

  const today = todayInChile()
  const list = toListRow({
    ...ot, worksiteName: head.worksiteName, equipmentWorksiteId: head.equipmentWorksiteId, equipmentWorksiteName: head.equipmentWorksiteName, assignedToName: nameOf(ot.assignedToUserId), waitingParts: isWaitingParts(status, partsRequests), partsWait: partsWaitOf(status, partsRequests),
  }, today, eventRows)
  // Un registro anulado quedó sin efecto: lo que declaró usar no cuenta.
  const partsUsed: WorkOrderPartUsed[] = linkedWork
    .filter((record) => !record.voided)
    .flatMap((record) => record.parts.map((part) => ({
      recordId: record.id, recordFolio: record.folio, quantity: part.quantity, description: part.description,
    })))
  const visibility = recordVisibility(viewer)
  const finding = findingRows[0]

  return {
    ...list,
    version: ot.version,
    // La unidad VIGENTE del equipo decide la lectura que pide la OT; el snapshot sólo si el equipo ya no tiene unidad (OT-15).
    unit: (await currentUnitsOf([ot.vehicleId])).get(ot.vehicleId) ?? ot.equipmentSnapshot.unit,
    repairDescription: ot.repairDescription,
    observations: ot.observations,
    actionType: isActionType(ot.actionType) ? ot.actionType : null,
    effectiveActionType: workOrderActionType(ot),
    specialties: specialtiesOf(ot.specialties),
    affectedSystems: equipmentSystemsOf(ot.affectedSystems),
    equipmentTracked: (await trackedVehicleIds([ot.vehicleId])).has(ot.vehicleId),
    canKeepWorking: ot.canKeepWorking,
    laborHours: ot.laborHours,
    executionWorksiteId: ot.executionWorksiteId,
    executionWorksiteName: head.executionWorksiteName ?? null,
    workPerformed: ot.workPerformed,
    diagnosis: ot.diagnosis,
    schedule: ot.scheduleId && ot.scheduleInterval !== null
      ? {
        scheduleId: ot.scheduleId,
        scheduleName: scheduleNames.get(ot.scheduleId) ?? null,
        interval: ot.scheduleInterval,
        suggestedScheduleId: ot.suggestedScheduleId,
        suggestedScheduleName: ot.suggestedScheduleId ? scheduleNames.get(ot.suggestedScheduleId) ?? null : null,
        suggestedInterval: ot.suggestedInterval ?? ot.scheduleInterval,
        deviationReason: ot.deviationReason,
      }
      : null,
    closureRules: closureRulesApply(ot),
    closureBlockers,
    // El detalle de las líneas (código de nota, descripción) sólo para quien ve las notas de pedido; los demás, la cuenta.
    pendingNotes: PARTS_NOTES_VIEW_PERMISSIONS.some((permission) => viewer.permissions.includes(permission)) ? pendingNotes : [],
    pendingNotesCount: pendingNotes.length,
    daysStopped: daysStoppedOf(eventRows, ot),
    requestedByUserId: ot.requestedByUserId,
    requestedByName: nameOf(ot.requestedByUserId) ?? ot.requesterName,
    assignedByName: nameOf(ot.assignedByUserId),
    assignedAt: isoOrNull(ot.assignedAt),
    entry: ot.workshopEntryAt && ot.workshopKind && ot.estimatedDeliveryDate
      ? {
        workshopKind: ot.workshopKind as OtWorkshopKind,
        workshopId: ot.workshopId,
        workshopName: ot.workshopName,
        workshopManagerName: ot.workshopManagerName,
        operatorDriverId: ot.operatorDriverId,
        operatorName: ot.operatorName,
        entryAt: iso(ot.workshopEntryAt),
        odometer: ot.entryOdometer,
        hourmeter: ot.entryHourmeter,
        estimatedDeliveryDate: ot.estimatedDeliveryDate,
        startedByName: nameOf(ot.startedByUserId),
      }
      : null,
    exit: ot.workshopExitAt ? { exitAt: iso(ot.workshopExitAt), finishedByName: nameOf(ot.finishedByUserId) } : null,
    reception: ot.receivedAt && ot.receiverName && ot.receivedRecordedAt
      ? { receivedAt: iso(ot.receivedAt), receiverName: ot.receiverName, recordedByName: nameOf(ot.receivedByUserId), recordedAt: iso(ot.receivedRecordedAt) }
      : null,
    faenaReception: ot.faenaReceivedAt && ot.faenaReceiverName && ot.closedAt
      ? { receivedAt: iso(ot.faenaReceivedAt), receiverName: ot.faenaReceiverName, recordedByName: nameOf(ot.faenaReceivedByUserId), closedAt: iso(ot.closedAt) }
      : null,
    voided: ot.voidedAt && ot.voidReason ? { at: iso(ot.voidedAt), byName: nameOf(ot.voidedByUserId), reason: ot.voidReason } : null,
    items: itemRows.map((item) => ({
      id: item.id,
      kind: item.kind as OtItemKind,
      origin: item.origin as OtItemOrigin,
      description: item.description,
      sortOrder: item.sortOrder,
      done: item.done as OtItemDone | null,
      note: item.note,
      markedByName: nameOf(item.markedByUserId),
      markedAt: isoOrNull(item.markedAt),
    })),
    events: eventRows.map((event) => ({
      id: event.id,
      type: event.type as OtEventType,
      fromStatus: event.fromStatus as OtStatus | null,
      toStatus: event.toStatus as OtStatus | null,
      reason: event.reason,
      changeSet: withAssigneeNames(event.type, event.changeSet, nameOf),
      actorName: nameOf(event.actorUserId) ?? "—",
      createdAt: iso(event.createdAt),
    })),
    linkedRecords: recordRows.map((record) => ({
      id: record.id,
      folio: record.folio,
      kind: record.kind as "P" | "C",
      workDate: record.workDate,
      signedAt: iso(record.signedAt),
      status: record.status as "vigente" | "anulado",
      canOpen: canSeeRecord(visibility, { ...record, vehicleWorksiteId: head.equipmentWorksiteId }),
    })),
    inspectionFinding: finding ? { id: finding.id, runId: finding.runId, capaActionId: finding.capaActionId } : null,
    partsRequests,
    partsUsed,
    linkedWorkSummary: summarizeLinkedWork(linkedWork),
    allowedTransitions: allowedTransitions(viewer, facts),
    canEditRequest: canEditRequest(viewer, facts).ok,
    // Una sola puerta: si todavía se puede editar la solicitud, la clasificación se corrige ahí.
    canReclassify: canReclassifyWorkOrder(viewer, facts).ok && !canEditRequest(viewer, facts).ok,
    canEditExecution: canEditExecution(viewer, facts).ok,
    canRegisterRecord: canRegisterWorkOrderRecord(viewer, facts).ok,
    needsLinkedRecord: recordState !== null && !recordState.linked,
  }
}
