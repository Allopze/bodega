import { and, eq, isNull, or, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  mantRecordCorrectives, mantRecordDrivers, mantRecordItems, mantRecordJobs, mantRecordMilestones, mantRecordOilChanges, mantRecordParts, mantRecordPhotos, mantRecords,
  mantWorkOrderEvents, mantWorkOrders,
  type MantEquipmentSnapshot,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { isUniqueViolation } from "@/lib/action-error"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import type { SyncRecord, SyncRecordResponse } from "@/lib/mantencion/contracts"
import { canActOnRecord, recordVisibility, type MantViewer } from "./access"
import { managesWorkOrder } from "./work-orders/access"
import { nextFolio } from "./folio"
import { lockAndLoadVehicle } from "./records-create-context"
import { reject, type Author, type RecordFailure, type RecordPlan } from "./records-create-types"
import { OT_PERMISSIONS } from "@/lib/mantencion/work-order-states"
import { validateRecord } from "./records-create-validate"
import { consumeRecordParts, lineKey, NO_PARTS, PartRejection, type RecordPartsPlan } from "./records-create-parts"
import { notifyPendingStockAfterCommit, type PendingStockNotice } from "./parts/consumption-notifications"
import type { SyncContext } from "./sync-auth"

/**
 * Recepción de un registro firmado en el teléfono (`POST …/sync/registros`).
 *
 * Idempotente por `id` (lo genera el teléfono): el mismo registro enviado tres
 * veces deja UNA fila y devuelve siempre el mismo folio. Todo ocurre en una
 * transacción; el folio se toma al final para sostener lo menos posible el
 * bloqueo del contador. Un registro firmado no se modifica jamás: sólo se crea.
 *
 * Repuestos (ADR mantención 0001): las líneas `source: "stock"` descuentan de la bodega de la
 * faena dentro de esta misma transacción, con la OT ya bloqueada y antes del folio
 * (`records-create-parts.ts`). La falta de stock NUNCA rechaza el registro: la línea queda
 * «pendiente de conciliar» y se avisa a quienes concilian cuando la transacción ya confirmó.
 */

export interface RecordOutcome {
  status: 200 | 409 | 422
  body: SyncRecordResponse
}

type ExistingRecord = { id: string; folio: string | null; receivedAt: string; registeredBy: string }
type Reader = Pick<Tx, "select">

/** PK de `mant_records`: la única violación única que significa «otro envío del mismo id». */
const RECORDS_PK = "mant_records_pkey"

/**
 * Una foto que el registro nombra ya está anclada a otro registro: otra
 * transacción la reclamó primero. Se lanza para revertir TODO el registro —que
 * si no quedaría firmado sin la evidencia que declara— y se traduce a un 409.
 */
class PhotoClaimError extends Error {
  constructor(readonly photoId: string) {
    super(`La foto ${photoId} ya pertenece a otro registro`)
    this.name = "PhotoClaimError"
  }
}

const toIso = (value: string) => new Date(value).toISOString()

async function findExisting(client: Reader, id: string): Promise<ExistingRecord | null> {
  const [row] = await client
    .select({ id: mantRecords.id, folio: mantRecords.folio, receivedAt: mantRecords.receivedAt, registeredBy: mantRecords.registeredBy })
    .from(mantRecords)
    .where(eq(mantRecords.id, id))
    .limit(1)
  return row ?? null
}

function existingOutcome(existing: ExistingRecord, userId: string): RecordOutcome {
  if (existing.registeredBy !== userId) {
    return { status: 409, body: { ok: false, code: "rejected", message: "Ese identificador de registro ya pertenece a otra persona." } }
  }
  // Un registro sin folio quedó a medio guardar: un 200 con `folio: ""` hacía que
  // la app lo diera por bueno y lo borraba de la cola.
  if (!existing.folio) {
    return { status: 409, body: { ok: false, code: "rejected", message: "Ese registro quedó guardado sin folio: avisa a jefatura para regularizarlo." } }
  }
  return {
    status: 200,
    body: { ok: true, id: existing.id, folio: existing.folio, receivedAt: toIso(existing.receivedAt), duplicate: true, warnings: [] },
  }
}

function failureOutcome(failure: RecordFailure): RecordOutcome {
  return { status: failure.status, body: { ok: false, code: failure.code, message: failure.message, field: failure.field } }
}

export async function createRecord(input: SyncRecord, context: SyncContext): Promise<RecordOutcome> {
  const author: Author = { userId: context.viewer.userId, name: context.userName, viewer: context.viewer }

  // Reenvío habitual (respuesta perdida): se contesta sin abrir transacción ni bloquear nada.
  const already = await findExisting(db, input.id)
  if (already) return existingOutcome(already, author.userId)

  // Aviso «Faltó stock»: se arma dentro de la transacción y sale cuando ésta ya confirmó.
  const stockNotices: PendingStockNotice[] = []
  try {
    const outcome = await db.transaction(async (tx): Promise<RecordOutcome> => {
      const vehicle = await lockAndLoadVehicle(tx, input.vehicleId)
      // Dos envíos simultáneos del mismo id se serializan en el bloqueo del equipo: el segundo ve al primero aquí.
      const raced = await findExisting(tx, input.id)
      if (raced) return existingOutcome(raced, author.userId)

      const validated = await validateRecord(tx, input, author, vehicle)
      if (!validated.ok) return failureOutcome(validated)
      const correction = await checkCorrection(tx, input, context.viewer)
      if (correction) return failureOutcome(correction)
      // Enlace con la OT: se bloquea DESPUÉS del equipo (orden único equipo → OT, el mismo de las transiciones de la OT).
      const link = await checkWorkOrderLink(tx, input, author, validated.value.vehicle.worksiteId)
      if (!link.ok) return failureOutcome(link)

      const plan = validated.value
      // Repuestos de la bodega (ADR mantención 0001): se decide y descuenta con la OT ya bloqueada y ANTES
      // del folio (regla 8). Un `PartRejection` lanzado aquí revierte todo, también las líneas ya descontadas.
      const stock = input.kind === "C"
        ? await consumeRecordParts(tx, input, {
          recordWorksiteId: plan.vehicle.worksiteId,
          workOrderId: link.workOrder?.id ?? null,
          actorUserId: author.userId,
          userEmail: author.viewer.email ?? undefined,
        })
        : NO_PARTS
      const folio = await nextFolio(tx, plan.vehicle.worksiteId, input.kind)
      const receivedAt = await insertRecord(tx, input, plan, author, context.deviceId, folio, link.workOrder, stock)
      if (stock.pending.length > 0 && link.workOrder) {
        stockNotices.push({ recordId: input.id, recordFolio: folio, workOrderFolio: link.workOrder.folio, actorUserId: author.userId, lines: stock.pending })
      }
      return { status: 200, body: { ok: true, id: input.id, folio, receivedAt: toIso(receivedAt), duplicate: false, warnings: plan.warnings } }
    })
    for (const notice of stockNotices) notifyPendingStockAfterCommit(notice)
    return outcome
  } catch (error) {
    // Una línea de repuesto inválida: el registro no se guarda (y nada se descuenta). El teléfono lo deja «Rechazado» con el motivo.
    if (error instanceof PartRejection) {
      return { status: 422, body: { ok: false, code: "rejected", message: error.message, field: error.field } }
    }
    // Una foto reclamada por otro registro: el registro no se guarda a medias.
    if (error instanceof PhotoClaimError) {
      return {
        status: 409,
        body: { ok: false, code: "missing_photos", message: "Una foto ya pertenece a otro registro: vuelve a sacarla.", field: "photos" },
      }
    }
    if (isUniqueViolation(error)) {
      // Carrera por la llave primaria: otro envío del mismo id confirmó primero.
      if (isUniqueViolation(error, RECORDS_PK)) {
        const winner = await findExisting(db, input.id)
        if (winner) return existingOutcome(winner, author.userId)
      }
      // Cualquier otra violación única (folio, ítems) no se arregla reintentando:
      // un 500 dejaba al teléfono reintentando con backoff para siempre.
      logger.error("[mantencion/registros] violación única al guardar un registro", { recordId: input.id, error })
      return {
        status: 409,
        body: {
          ok: false,
          code: "rejected",
          message: "No se pudo guardar el registro por un conflicto con otro registro. No se reintentará solo: avisa a jefatura.",
        },
      }
    }
    throw error
  }
}

/** Regla 13: «corrige» apunta a un registro anulado del mismo equipo que el autor puede ver. */
async function checkCorrection(tx: Tx, input: SyncRecord, viewer: MantViewer): Promise<RecordFailure | null> {
  if (!input.correctsRecordId) return null
  const [target] = await tx
    .select({
      status: mantRecords.status,
      vehicleId: mantRecords.vehicleId,
      worksiteId: mantRecords.worksiteId,
      registeredBy: mantRecords.registeredBy,
      executorUserId: mantRecords.executorUserId,
    })
    .from(mantRecords)
    .where(eq(mantRecords.id, input.correctsRecordId))
    .limit(1)
  if (!target || !canActOnRecord(recordVisibility(viewer), target)) return reject("El registro que quieres corregir no existe.", "correctsRecordId")
  if (target.status !== "anulado") return reject("Sólo se puede corregir un registro que jefatura anuló.", "correctsRecordId")
  if (target.vehicleId !== input.vehicleId) return reject("El registro que quieres corregir es de otro equipo.", "correctsRecordId")
  return null
}

type LinkedWorkOrder = { id: string; folio: string }

/**
 * Enlace del registro con su orden de trabajo (`workOrderId`, opcional: hay
 * teléfonos con colas armadas antes de que existiera). La OT se bloquea y debe
 * ser del mismo equipo, estar «en taller», y el registro lo firma el mecánico
 * asignado, salvo la jefatura. Nombrar como ejecutor a otra persona NO abre la
 * OT: sin consentimiento del asignado era una forma de firmar trabajo a su
 * nombre y hacerla avanzar. La OT manda sobre el taller: un registro enlazado no
 * puede declarar «queda en taller».
 */
async function checkWorkOrderLink(
  tx: Tx,
  input: SyncRecord,
  author: Author,
  /** Faena ACTUAL del equipo (la que bloqueó `lockAndLoadVehicle`): la jefatura sólo gobierna su alcance (OT-3). */
  vehicleWorksiteId: string,
): Promise<{ ok: true; workOrder: LinkedWorkOrder | null } | RecordFailure> {
  if (!input.workOrderId) return { ok: true, workOrder: null }
  const [ot] = await tx
    .select({
      id: mantWorkOrders.id,
      folio: mantWorkOrders.folio,
      vehicleId: mantWorkOrders.vehicleId,
      status: mantWorkOrders.status,
      assignedToUserId: mantWorkOrders.assignedToUserId,
      requestedByUserId: mantWorkOrders.requestedByUserId,
      worksiteId: mantWorkOrders.worksiteId,
    })
    .from(mantWorkOrders)
    .where(eq(mantWorkOrders.id, input.workOrderId))
    .for("update")
    .limit(1)
  if (!ot) return reject("Esa orden de trabajo no existe.", "workOrderId")
  if (ot.vehicleId !== input.vehicleId) return reject(`La orden ${ot.folio} es de otro equipo.`, "workOrderId")
  if (ot.status !== "en_ejecucion") return reject(`La orden ${ot.folio} no está en taller: sólo se registra trabajo mientras está «En taller».`, "workOrderId")
  if (input.kind === "C" && input.inWorkshop) {
    return reject("La orden de trabajo ya lleva el estado de taller: este registro no puede marcar «queda en taller».", "inWorkshop")
  }
  // Misma regla que `canRegisterWorkOrderRecord` (work-orders/access.ts): jefatura de la faena ACTUAL del equipo
  // (`managesWorkOrder`, OT-3), o el asignado que además tiene `mant:ot:execute`. Un asignado al que le quitaron
  // la ejecución no firma en la OT desde el teléfono.
  const manages = managesWorkOrder(author.viewer, {
    status: ot.status,
    worksiteId: ot.worksiteId,
    requestedByUserId: ot.requestedByUserId,
    assignedToUserId: ot.assignedToUserId,
    vehicleWorksiteId,
  })
  const hasManage = author.viewer.permissions.includes(OT_PERMISSIONS.manage)
  const executes = author.viewer.permissions.includes(OT_PERMISSIONS.execute)
  const mayWork = manages || (executes && ot.assignedToUserId === author.userId)
  if (!mayWork) {
    const message = hasManage && !manages
      ? `El equipo de la orden ${ot.folio} es de otra faena: no es de tu alcance.`
      : executes
        ? `La orden ${ot.folio} está asignada a otra persona.`
        : `Tu cuenta no puede registrar trabajo en la orden ${ot.folio}: le falta el permiso de ejecutar órdenes.`
    return { ok: false, status: 409, code: "rejected", message, field: "workOrderId" }
  }
  return { ok: true, workOrder: { id: ot.id, folio: ot.folio } }
}

async function insertRecord(
  tx: Tx,
  input: SyncRecord,
  plan: RecordPlan,
  author: Author,
  deviceId: string,
  folio: string,
  workOrder: LinkedWorkOrder | null,
  stock: RecordPartsPlan,
): Promise<string> {
  const { vehicle, preventive, corrective } = plan
  const snapshot: MantEquipmentSnapshot = {
    code: vehicle.code,
    plate: vehicle.plate,
    noPlate: vehicle.noPlate,
    type: vehicle.typeName,
    brand: vehicle.brandName,
    model: vehicle.model,
    year: vehicle.year,
    worksite: vehicle.worksiteName,
    unit: vehicle.unit,
    // La ficha tal como estaba al firmar (2026-12): el aviso de características del registro se lee contra ella.
    features: [...vehicle.features],
  }
  const [created] = await tx.insert(mantRecords).values({
    id: input.id,
    folio,
    kind: input.kind,
    vehicleId: vehicle.vehicleId,
    equipmentSnapshot: snapshot,
    worksiteId: vehicle.worksiteId,
    outOfWorksite: plan.outOfWorksite,
    reading: input.reading,
    unit: vehicle.unit,
    workDate: input.workDate,
    registeredBy: author.userId,
    executorKind: plan.executor.kind,
    executorUserId: plan.executor.userId,
    executorWorkshopId: plan.executor.workshopId,
    executorName: plan.executor.name,
    signedAt: input.signedAt,
    offlineSince: input.offlineSince,
    deviceId,
    appVersion: input.appVersion,
    readingJumpAlert: plan.readingJumpAlert,
    readingJumpConfirmed: input.readingJumpConfirmed,
    duplicateOfRecordId: preventive?.duplicateOf?.id ?? null,
    duplicateConfirmed: input.duplicateConfirmed,
    correctsRecordId: input.correctsRecordId,
    workOrderId: workOrder?.id ?? null,
    scheduleId: preventive?.scheduleId ?? null,
    scheduleVersion: preventive?.scheduleVersion ?? null,
    scheduleNameSnapshot: preventive?.scheduleName ?? null,
    intervalValue: preventive?.intervalValue ?? null,
    suggestedIntervalValue: preventive?.suggestedIntervalValue ?? null,
    manualScheduleReason: preventive?.manualScheduleReason ?? null,
    notes: preventive?.notes ?? null,
    checklistFeatures: preventive ? preventive.checklistFeatures : null,
    featuresAlert: preventive?.featuresAlert ?? null,
  }).returning({ receivedAt: mantRecords.receivedAt })
  if (!created) throw new Error("No se pudo guardar el registro")

  if (preventive) {
    await tx.insert(mantRecordItems).values(preventive.items.map((item) => ({
      id: nanoid(),
      recordId: input.id,
      itemKey: item.itemKey,
      groupName: item.groupName,
      itemName: item.itemName,
      itemDetail: item.itemDetail,
      sortOrder: item.sortOrder,
      value: item.value,
      reason: item.reason,
      manufacturerWarning: item.manufacturerWarning,
    })))
    // El hito (UI-PAN-6): la tabla hija nace con el registro, en la misma transacción.
    const milestone = preventive.milestone
    await tx.insert(mantRecordMilestones).values({
      recordId: input.id,
      covered: milestone.covered,
      due: milestone.due,
      basis: milestone.basis,
      reviewCode: milestone.reviewCode,
      reason: milestone.reason,
      decidedBy: milestone.decidedBy,
      decidedAt: milestone.basis === "salto" ? sql`now()` : null,
    })
    // Un salto es una decisión de jefatura: queda su rastro propio (quién, cuándo y por qué), atómico con el registro.
    if (milestone.basis === "salto" && milestone.due !== null && milestone.covered !== null) {
      await recordAudit({
        userId: author.userId,
        userEmail: author.viewer.email ?? undefined,
        action: "create",
        entityType: "mant_record_milestone",
        entityId: input.id,
        entityCode: folio,
        worksiteId: vehicle.worksiteId,
        reason: milestone.reason ?? undefined,
        newState: { due: milestone.due, covered: milestone.covered, skipped: [milestone.due], decidedBy: author.userId },
      }, tx)
    }
  }
  if (corrective) {
    await tx.insert(mantRecordCorrectives).values({
      recordId: input.id,
      workTypes: corrective.workTypes,
      oils: corrective.oils,
      description: corrective.description,
      noParts: corrective.noParts,
      hours: corrective.hours,
      inWorkshop: corrective.inWorkshop,
      workshopEntryDate: corrective.entryDate,
      workOrder: corrective.workOrder,
      workshopReason: corrective.workshopReason,
    })
    // Trabajos y repuestos en la misma transacción: cada repuesto cuelga de su trabajo (`job_id`).
    const jobRows = corrective.jobs.map((job, index) => ({
      id: nanoid(), recordId: input.id, workTypeId: job.workTypeId, workTypeName: job.workTypeName,
      hours: job.hours, noParts: job.noParts, sortOrder: index,
    }))
    await tx.insert(mantRecordJobs).values(jobRows)
    // Cada línea ya trae lo que decidió el descuento: su id (el evento de la OT lo cita), la fuente, el movimiento y el estado.
    const partRows = corrective.jobs.flatMap((job, jobIndex) => job.parts.map((part, index) => {
      const line = stock.lines.get(lineKey(jobIndex, index))
      return {
        id: line?.id ?? nanoid(), recordId: input.id, jobId: (jobRows[jobIndex] as { id: string }).id,
        quantity: line?.quantity ?? part.quantity, description: part.description, sortOrder: index,
        source: line?.source ?? "texto", productId: line?.productId ?? null, allocationId: line?.allocationId ?? null,
        inventoryMovementId: line?.inventoryMovementId ?? null, stockStatus: line?.stockStatus ?? "no_aplica", stockNote: line?.stockNote ?? null,
      }
    }))
    if (partRows.length) await tx.insert(mantRecordParts).values(partRows)
    // El conductor es opcional desde 2026-12-11: sin conductores no hay filas (Drizzle no admite un `values([])`).
    if (corrective.drivers.length > 0) {
      await tx.insert(mantRecordDrivers).values(corrective.drivers.map((driver) => ({
        recordId: input.id, driverId: driver.id, driverName: driver.name,
      })))
    }
    // Un evento por componente cuyo aceite se cambió, con sus litros: el historial y el consumo por equipo y período lo leen de aquí.
    if (corrective.oilChanges.length > 0) {
      await tx.insert(mantRecordOilChanges).values(corrective.oilChanges.map((change) => ({
        id: nanoid(), recordId: input.id, vehicleId: vehicle.vehicleId, workDate: input.workDate,
        oilId: change.oilId, component: change.component, liters: change.liters,
      })))
    }
  }
  if (workOrder) {
    await tx.insert(mantWorkOrderEvents).values({
      id: nanoid(),
      workOrderId: workOrder.id,
      type: "record_linked",
      changeSet: { recordId: input.id, folio, kind: input.kind },
      actorUserId: author.userId,
      deviceId,
    })
    if (stock.eventItems.length > 0) {
      await tx.insert(mantWorkOrderEvents).values({
        id: nanoid(),
        workOrderId: workOrder.id,
        type: "parts_consumed",
        changeSet: { recordId: input.id, folio, items: stock.eventItems },
        actorUserId: author.userId,
        deviceId,
      })
    }
    // El catálogo del teléfono lista los registros enlazados de la OT: su marca de tiempo tiene que moverse. La versión no, para no invalidar lo que la web tiene abierto.
    await tx.update(mantWorkOrders).set({ updatedAt: sql`now()` }).where(eq(mantWorkOrders.id, workOrder.id))
  }
  // Las fotos subidas antes quedan ancladas a este registro. El `record_id IS NULL`
  // es la exclusión mutua: dos registros de EQUIPOS distintos no comparten el bloqueo
  // del perfil, así que sin él la última transacción le robaba la foto a la primera.
  // Vale también la foto que ya es de ESTE registro (la misma regla de la validación).
  for (const [index, photo] of plan.photos.entries()) {
    const [claimed] = await tx.update(mantRecordPhotos)
      .set({ recordId: input.id, sortOrder: index })
      .where(and(
        eq(mantRecordPhotos.id, photo.id),
        or(isNull(mantRecordPhotos.recordId), eq(mantRecordPhotos.recordId, input.id)),
      ))
      .returning({ id: mantRecordPhotos.id })
    if (!claimed) throw new PhotoClaimError(photo.id)
  }

  await recordAudit({
    userId: author.userId,
    userEmail: author.viewer.email ?? undefined,
    action: "create",
    entityType: "mant_record",
    entityId: input.id,
    entityCode: folio,
    worksiteId: vehicle.worksiteId,
    newState: {
      kind: input.kind,
      vehicleId: vehicle.vehicleId,
      equipment: vehicle.code,
      reading: input.reading,
      unit: vehicle.unit,
      workDate: input.workDate,
      intervalValue: preventive?.intervalValue ?? null,
      executorKind: plan.executor.kind,
      outOfWorksite: plan.outOfWorksite,
      readingJumpAlert: plan.readingJumpAlert,
      duplicateOfRecordId: preventive?.duplicateOf?.id ?? null,
      photos: plan.photos.length,
      deviceId,
      workOrder: workOrder?.folio ?? null,
      // Registro de una app anterior sin OT (2026-12): la marca queda en la auditoría, no sólo en el aviso.
      sinOrdenTrabajo: workOrder === null,
      ...(stock.eventItems.length > 0
        ? { stockParts: { descontado: stock.eventItems.length - stock.pending.length, pendienteConciliar: stock.pending.length } }
        : {}),
    },
  }, tx)
  return created.receivedAt
}
