import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm"
import type { Tx } from "@/db"
import {
  fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles, mantRecordItems, mantRecordPhotos, mantRecords, mantSchedules,
} from "@/db/schema"
import { workOrderActionType } from "@/lib/mantencion/action-type"
import type { MantUnit } from "@/lib/mantencion/types"
import { effectiveMeterSql } from "../unit-sql"
import { lastReturnToExecution, type OtRow } from "./core"
import {
  closureRulesApply, correctiveClosureBlockers, preventiveRecordBlockers, scheduleChoiceOf, type ScheduleChoice,
} from "./closure-rules"

/**
 * Lectura de base de las reglas de cierre Trinorma (2026-12, WP3): la preventiva enlazada, las pautas del tipo de
 * equipo y lo que falta para cerrar. Las reglas puras (mensajes, desviación, versión) están en `closure-rules.ts`.
 *
 * El cierre (`conformWorkOrder`), el término (`finishWorkOrder`) y la ficha leen esto con la misma conexión que la
 * transición que los llama, así que dicen lo mismo.
 */

export * from "./closure-rules"

type Reader = Pick<Tx, "select">

export interface LinkedPreventive {
  recordId: string
  folio: string | null
  vehicleId: string
  scheduleId: string | null
  scheduleName: string | null
  intervalValue: number | null
  suggestedIntervalValue: number | null
  manualScheduleReason: string | null
  itemCount: number
  photoKinds: string[]
}

/**
 * La preventiva vigente enlazada a la OT que cuenta: la más reciente recibida después de la última devolución a
 * ejecución (la misma regla que `linkedRecordState`).
 */
export async function latestLinkedPreventive(client: Reader, workOrderId: string): Promise<LinkedPreventive | null> {
  const since = await lastReturnToExecution(client, workOrderId)
  const [record] = await client
    .select({
      recordId: mantRecords.id,
      folio: mantRecords.folio,
      vehicleId: mantRecords.vehicleId,
      scheduleId: mantRecords.scheduleId,
      scheduleName: mantRecords.scheduleNameSnapshot,
      intervalValue: mantRecords.intervalValue,
      suggestedIntervalValue: mantRecords.suggestedIntervalValue,
      manualScheduleReason: mantRecords.manualScheduleReason,
    })
    .from(mantRecords)
    .where(and(
      eq(mantRecords.workOrderId, workOrderId),
      eq(mantRecords.kind, "P"),
      eq(mantRecords.status, "vigente"),
      since ? sql`${mantRecords.receivedAt} > ${since}::timestamptz` : undefined,
    ))
    .orderBy(desc(mantRecords.receivedAt))
    .limit(1)
  if (!record) return null
  const [itemRows] = await client.select({ count: sql<number>`count(*)::int` }).from(mantRecordItems).where(eq(mantRecordItems.recordId, record.recordId))
  const photoRows = await client.select({ kind: mantRecordPhotos.kind }).from(mantRecordPhotos).where(eq(mantRecordPhotos.recordId, record.recordId))
  return { ...record, itemCount: itemRows?.count ?? 0, photoKinds: photoRows.map((photo) => photo.kind) }
}

const UNIT_OF_METER: Record<string, MantUnit> = { odometer: "km", hour_meter: "h" }

/**
 * Pautas que puede usar un equipo: las vigentes de SU unidad efectiva que están asociadas a SU tipo, es decir, la de su
 * perfil y las que tienen asignadas otros equipos activos del mismo tipo. Una pauta de otro tipo se rechaza aunque
 * tenga la misma unidad: el registro sólo mira la unidad, así que esta es la regla que la OT aplica.
 */
export async function schedulesForVehicle(client: Reader, vehicleId: string): Promise<{ ownScheduleId: string | null; allowed: Set<string> }> {
  const [vehicle] = await client
    .select({ typeId: fuelVehicles.equipmentTypeId, ownScheduleId: mantEquipmentProfiles.scheduleId, meter: effectiveMeterSql })
    .from(fuelVehicles)
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
    .where(eq(fuelVehicles.id, vehicleId))
    .limit(1)
  if (!vehicle) return { ownScheduleId: null, allowed: new Set() }
  const ownScheduleId = vehicle.ownScheduleId ?? null
  const unit = UNIT_OF_METER[vehicle.meter]
  if (!unit) return { ownScheduleId, allowed: new Set() }

  const sameType = await client
    .select({ scheduleId: mantEquipmentProfiles.scheduleId })
    .from(mantEquipmentProfiles)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantEquipmentProfiles.vehicleId))
    .where(and(eq(fuelVehicles.equipmentTypeId, vehicle.typeId), eq(fuelVehicles.isActive, true), isNotNull(mantEquipmentProfiles.scheduleId)))
  const ids = [...new Set([ownScheduleId, ...sameType.map((row) => row.scheduleId)].filter((id): id is string => !!id))]
  if (ids.length === 0) return { ownScheduleId, allowed: new Set() }
  const live = await client
    .select({ id: mantSchedules.id })
    .from(mantSchedules)
    .where(and(inArray(mantSchedules.id, ids), isNull(mantSchedules.deletedAt), eq(mantSchedules.unit, unit)))
  return { ownScheduleId, allowed: new Set(live.map((row) => row.id)) }
}

/**
 * Pauta y servicio que la OT toma al terminar, desde su preventiva enlazada. Rechaza: no hay preventiva, le faltan el
 * checklist o las fotos, la pauta no es de este tipo de equipo, o la desviación no tiene motivo.
 */
export async function finishScheduleChoice(client: Reader, ot: OtRow): Promise<{ ok: true; value: ScheduleChoice } | { ok: false; message: string }> {
  const record = await latestLinkedPreventive(client, ot.id)
  if (!record) return { ok: false, message: "Registra la preventiva desde esta orden antes de terminar: lleva su pauta, el checklist y las fotos." }
  const blockers = preventiveRecordBlockers(record)
  if (blockers.length) return { ok: false, message: blockers.join(" ") }
  if (!record.scheduleId || record.intervalValue === null || record.suggestedIntervalValue === null) {
    return { ok: false, message: "El registro de la preventiva no dice qué pauta y qué servicio se hicieron." }
  }
  const { ownScheduleId, allowed } = await schedulesForVehicle(client, ot.vehicleId)
  if (!allowed.has(record.scheduleId)) {
    return { ok: false, message: `La pauta «${record.scheduleName ?? "del registro"}» no es de este tipo de equipo: no se puede usar en esta orden.` }
  }
  return scheduleChoiceOf({
    scheduleId: record.scheduleId,
    intervalValue: record.intervalValue,
    suggestedIntervalValue: record.suggestedIntervalValue,
    manualScheduleReason: record.manualScheduleReason,
  }, ownScheduleId)
}

/**
 * Lo que falta para cerrar la OT, en frases para el usuario. Vacío = se puede cerrar, o las reglas no le aplican.
 * Lo usan el cierre (la transición, bajo bloqueo) y la ficha, para que digan lo mismo.
 */
export async function closureBlockersOf(client: Reader, ot: OtRow): Promise<string[]> {
  if (!closureRulesApply(ot)) return []
  if (workOrderActionType(ot) === "correctiva") return correctiveClosureBlockers(ot)
  if (!ot.scheduleId || ot.scheduleInterval === null) {
    return ["Falta la pauta de la preventiva: termina la orden con su registro enlazado."]
  }
  const record = await latestLinkedPreventive(client, ot.id)
  if (!record) return ["Registra la preventiva desde esta orden antes de cerrarla."]
  return preventiveRecordBlockers(record)
}
