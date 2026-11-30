/**
 * Fuente «registro»: `mant_records` vigentes, firmados desde la plataforma. Lo que tiene una OT que cuenta lo cuenta la OT
 * (`recordCountsOnItsOwnSql` es el complemento exacto de `order-rows.ts`). Desde el corte, o en la hoja de vida, según el modo.
 */
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantRecordCorrectives, mantRecords, mantWorkOrders, mantWorkshopUpdates, worksites } from "@/db/schema"
import { FORMS_CUTOVER_DATE } from "@/lib/mantencion/forms-cutover"
import { formatReading } from "@/lib/mantencion/format"
import { workshopState } from "@/lib/mantencion/status"
import { todayInChile } from "@/lib/utils"
import { equipmentCurrentlyInWorksites } from "../access"
import { equipmentText, textOrNull, workScope, type MaintenanceWorkRow, type RowFilter } from "./common"
import { workshopDaysWithinPeriod } from "./workshop-days"

/**
 * ¿El registro firmado cuenta como trabajo propio? Sí cuando no tiene OT, o cuando su OT NO cuenta como trabajo:
 * es el complemento exacto del predicado de `loadOrderRows` (OT no anulada y con ingreso a taller). Así cada
 * trabajo se cuenta una sola vez y ninguno se pierde: mientras la OT cuenta, ella es el trabajo y su registro no
 * se repite; si la OT se anula después de que el mecánico firmó (REG4-1), o nunca entró a taller, el registro
 * vigente es el único rastro de lo que se hizo y no puede desaparecer del Historial, del Panel ni del Excel.
 *
 * Es sólo del estado de la OT (no de quién la ve ni de su fecha): se aplica sobre `mant_records`.
 */
export function recordCountsOnItsOwnSql(): SQL {
  return sql`(${mantRecords.workOrderId} IS NULL OR NOT EXISTS (
    SELECT 1 FROM ${mantWorkOrders} AS wo_counted
    WHERE wo_counted.id = ${mantRecords.workOrderId}
      AND wo_counted.status <> 'anulada'
      AND wo_counted.workshop_entry_at IS NOT NULL
  ))`
}

/** Los registros firmados de la plataforma como trabajos (ver la cabecera del archivo para el corte y el «sin OT que cuente»). */
export async function loadRecordRows(filter: RowFilter): Promise<MaintenanceWorkRow[]> {
  if (!filter.recordVisibility) return []
  const detail = !!filter.detail
  const rows = await db.select({
    id: mantRecords.id,
    folio: mantRecords.folio,
    kind: mantRecords.kind,
    workDate: mantRecords.workDate,
    vehicleId: mantRecords.vehicleId,
    code: fuelVehicles.code,
    plate: fuelVehicles.plate,
    vehicleType: fuelEquipmentTypes.name,
    worksiteId: mantRecords.worksiteId,
    worksiteName: worksites.name,
    executorKind: mantRecords.executorKind,
    hours: mantRecordCorrectives.hours,
    inWorkshop: mantRecordCorrectives.inWorkshop,
    workshopEntryDate: mantRecordCorrectives.workshopEntryDate,
    reading: detail ? mantRecords.reading : sql<number>`0`,
    unit: detail ? mantRecords.unit : sql<string>`'km'`,
    executorName: detail ? mantRecords.executorName : sql<string>`''`,
    scheduleName: detail ? mantRecords.scheduleNameSnapshot : sql<string | null>`NULL`,
    notes: detail ? mantRecords.notes : sql<string | null>`NULL`,
    correctiveDescription: detail ? mantRecordCorrectives.description : sql<string | null>`NULL`,
  })
    .from(mantRecords)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantRecords.vehicleId))
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, mantRecords.worksiteId))
    .leftJoin(mantRecordCorrectives, eq(mantRecordCorrectives.recordId, mantRecords.id))
    .where(and(
      eq(mantRecords.status, "vigente"),
      filter.recordVisibility,
      sql`${mantRecords.workDate} >= ${filter.from} AND ${mantRecords.workDate} <= ${filter.to}`,
      // Lo que tiene una OT que cuenta ya se cuenta por la OT; antes del corte, por el historial. La hoja de vida de
      // un equipo (`timeline`) no tiene corte, pero tampoco repite lo que ya muestra su OT. Con la OT anulada (o sin
      // ingreso a taller) el registro cuenta por sí mismo, en los dos modos (REG4-1).
      filter.mode === "panel"
        ? and(recordCountsOnItsOwnSql(), sql`${mantRecords.workDate} >= ${FORMS_CUTOVER_DATE}`)
        : filter.mode === "timeline" ? recordCountsOnItsOwnSql() : undefined,
      workScope(filter, mantRecords.worksiteId, (ids) => equipmentCurrentlyInWorksites(mantRecords.vehicleId, ids)),
      filter.vehicleIds ? inArray(mantRecords.vehicleId, filter.vehicleIds.length ? [...filter.vehicleIds] : ["__none__"]) : undefined,
    ))

  // Novedades de taller sólo de las correctivas que pasaron por taller: de ahí salen la salida y los días.
  const inShopIds = rows.filter((row) => row.inWorkshop).map((row) => row.id)
  const updates = inShopIds.length
    ? await db.select({
      recordId: mantWorkshopUpdates.recordId, kind: mantWorkshopUpdates.kind, exitDate: mantWorkshopUpdates.exitDate, createdAt: mantWorkshopUpdates.createdAt,
    })
      .from(mantWorkshopUpdates)
      .where(inArray(mantWorkshopUpdates.recordId, inShopIds))
      .orderBy(asc(mantWorkshopUpdates.createdAt))
    : []
  const updatesByRecord = new Map<string, Array<{ kind: "sigue" | "salio"; createdDate: string; exitDate: string | null }>>()
  for (const update of updates) {
    const list = updatesByRecord.get(update.recordId) ?? []
    list.push({ kind: update.kind as "sigue" | "salio", createdDate: todayInChile(update.createdAt), exitDate: update.exitDate })
    updatesByRecord.set(update.recordId, list)
  }

  return rows.map((row) => {
    const corrective = row.kind === "C"
    // Mismo cálculo que la ficha del registro (regla 11); sin paso por taller no hay días que inventar.
    const state = corrective && row.inWorkshop
      ? workshopState({ inWorkshop: true, entryDate: row.workshopEntryDate, workDate: row.workDate, updates: updatesByRecord.get(row.id) ?? [] }, filter.today)
      : null
    return {
      id: `r:${row.id}`,
      source: "registro" as const,
      reference: row.folio ?? "",
      date: row.workDate,
      vehicleId: row.vehicleId,
      vehicleCode: row.code ?? null,
      vehiclePlate: row.plate ?? null,
      vehicleType: row.vehicleType ?? null,
      equipmentLabel: equipmentText(row.code, row.plate, ""),
      worksiteId: row.worksiteId,
      worksiteName: row.worksiteName,
      actionType: corrective ? "correctiva" as const : "preventiva" as const,
      laborHours: corrective ? row.hours : null,
      workshopDays: state?.daysStopped ?? null,
      // Mismo ingreso y salida que `workshopState` (la ficha del registro), recortados al período: un registro de este
      // período puede tener un ingreso a taller anterior. Sin paso por taller no hay días que acotar.
      workshopDaysInPeriod: state ? workshopDaysWithinPeriod(row.workshopEntryDate, state.exitDate, filter.today, filter.from, filter.to) : null,
      inWorkshop: !!state?.inWorkshop,
      external: row.executorKind === "externo",
      ...(detail ? {
        detail: {
          description: corrective
            ? row.correctiveDescription ?? ""
            : [textOrNull(row.scheduleName), textOrNull(row.notes)].filter((part): part is string => part !== null).join(" — "),
          entryDate: corrective ? row.workshopEntryDate : null,
          exitDate: state?.exitDate ?? null,
          reading: formatReading(row.reading, row.unit === "h" ? "h" : "km"),
          orderText: null,
          responsible: row.executorKind === "externo" ? textOrNull(row.executorName) : null,
          specialties: [],
          contract: null,
          href: `/mantencion/registros/${row.id}`,
          unlinkedEquipment: false,
          unlinkedWorksite: false,
          qualityNotes: null,
        },
      } : {}),
    }
  })
}
