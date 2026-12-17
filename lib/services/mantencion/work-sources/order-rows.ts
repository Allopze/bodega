/**
 * Fuente «ot»: `mant_work_orders` que ya entraron a taller (ingreso no nulo) y no están anuladas. Su fecha es el día de
 * ingreso (hora de Chile). Las horas caen a la regla del registro vigente que la sigue (UI-PAN-7).
 */
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantWorkOrders, worksites } from "@/db/schema"
import { workOrderActionType } from "@/lib/mantencion/action-type"
import { formatReading } from "@/lib/mantencion/format"
import { workshopDisplayName } from "@/lib/mantencion/workshops"
import { vehicleNowInWorksitesSql } from "../work-orders/access"
import { equipmentText, textOrNull, workScope, type MaintenanceWorkRow, type RowFilter } from "./common"
import { workshopDaysBetween, workshopDaysWithinPeriod } from "./workshop-days"

const SANTIAGO_DAY = (column: unknown) => sql<string | null>`to_char(${column} AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')`

/** «12.345 km · 1.234 h» con las lecturas que la OT declaró al ingreso; `null` si no declaró ninguna. */
function orderReading(odometer: number | null, hourmeter: number | null): string | null {
  const parts = [odometer !== null ? formatReading(odometer, "km") : null, hourmeter !== null ? formatReading(hourmeter, "h") : null].filter((part): part is string => part !== null)
  return parts.length ? parts.join(" · ") : null
}

export async function loadOrderRows(filter: RowFilter): Promise<MaintenanceWorkRow[]> {
  if (!filter.orderVisibility) return []
  const detail = !!filter.detail
  const entryDay = SANTIAGO_DAY(mantWorkOrders.workshopEntryAt)
  const exitDay = SANTIAGO_DAY(mantWorkOrders.workshopExitAt)
  const rows = await db.select({
    id: mantWorkOrders.id,
    folio: mantWorkOrders.folio,
    entryDay,
    exitDay,
    vehicleId: mantWorkOrders.vehicleId,
    code: fuelVehicles.code,
    plate: fuelVehicles.plate,
    vehicleType: fuelEquipmentTypes.name,
    worksiteId: mantWorkOrders.worksiteId,
    worksiteName: worksites.name,
    actionType: mantWorkOrders.actionType,
    repair: mantWorkOrders.repair,
    maintenance: mantWorkOrders.maintenance,
    // Misma regla que la pestaña Correctivo (`looker/corrective-union.ts`, UI-PAN-7): las horas de la OT y, si no las
    // trae, las del registro vigente que la sigue. Así «Hoy» y «Correctivo» suman lo mismo.
    laborHours: sql<number | null>`coalesce(${mantWorkOrders.laborHours}, (select c.hours from mant_record_correctives c join mant_records r on r.id = c.record_id where r.work_order_id = ${mantWorkOrders.id} and r.status = 'vigente' order by r.work_date desc limit 1))::float8`,
    workshopKind: mantWorkOrders.workshopKind,
    workshopId: detail ? mantWorkOrders.workshopId : sql<string | null>`NULL`,
    workshopName: detail ? mantWorkOrders.workshopName : sql<string | null>`NULL`,
    workPerformed: detail ? mantWorkOrders.workPerformed : sql<string | null>`NULL`,
    repairDescription: detail ? mantWorkOrders.repairDescription : sql<string | null>`NULL`,
    observations: detail ? mantWorkOrders.observations : sql<string | null>`NULL`,
    entryOdometer: detail ? mantWorkOrders.entryOdometer : sql<number | null>`NULL`,
    entryHourmeter: detail ? mantWorkOrders.entryHourmeter : sql<number | null>`NULL`,
    specialties: detail ? mantWorkOrders.specialties : sql<string[] | null>`NULL`,
  })
    .from(mantWorkOrders)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantWorkOrders.vehicleId))
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, mantWorkOrders.worksiteId))
    .where(and(
      // Estas dos condiciones definen qué OT cuenta como trabajo. Su complemento exacto, en `recordCountsOnItsOwnSql`,
      // decide qué registros cuentan por sí mismos: si una cambia, la otra cambia con ella.
      ne(mantWorkOrders.status, "anulada"),
      // Sólo las OT que ya entraron a taller son trabajo hecho; la fecha es el día de ingreso.
      isNotNull(mantWorkOrders.workshopEntryAt),
      filter.orderVisibility,
      sql`${entryDay} >= ${filter.from} AND ${entryDay} <= ${filter.to}`,
      workScope(filter, mantWorkOrders.worksiteId, vehicleNowInWorksitesSql),
      filter.vehicleIds ? inArray(mantWorkOrders.vehicleId, filter.vehicleIds.length ? [...filter.vehicleIds] : ["__none__"]) : undefined,
    ))
  return rows.map((row) => {
    const open = !!row.entryDay && !row.exitDay
    // La columna es texto libre en el tipo: sólo `interno` y `externo` son talleres (el check de la base lo garantiza).
    const workshopKind = row.workshopKind === "interno" || row.workshopKind === "externo" ? row.workshopKind : null
    return {
      id: `ot:${row.id}`,
      source: "ot" as const,
      reference: row.folio,
      date: row.entryDay!,
      vehicleId: row.vehicleId,
      vehicleCode: row.code ?? null,
      vehiclePlate: row.plate ?? null,
      vehicleType: row.vehicleType ?? null,
      equipmentLabel: equipmentText(row.code, row.plate, ""),
      worksiteId: row.worksiteId,
      worksiteName: row.worksiteName,
      actionType: workOrderActionType({ actionType: row.actionType, repair: row.repair, maintenance: row.maintenance }),
      laborHours: row.laborHours,
      workshopDays: open ? workshopDaysBetween(row.entryDay, filter.today) : workshopDaysBetween(row.entryDay, row.exitDay),
      workshopDaysInPeriod: workshopDaysWithinPeriod(row.entryDay, row.exitDay, filter.today, filter.from, filter.to),
      inWorkshop: open,
      external: row.workshopKind ? row.workshopKind === "externo" : null,
      ...(detail ? {
        // El taller propio del catálogo (talleres propios, 2026-12-17): lo que filtra «Hecho por».
        ownWorkshopId: workshopKind === "interno" ? row.workshopId ?? null : null,
        detail: {
          description: textOrNull(row.workPerformed) ?? textOrNull(row.repairDescription) ?? textOrNull(row.observations) ?? "",
          entryDate: row.entryDay,
          exitDate: row.exitDay,
          reading: orderReading(row.entryOdometer, row.entryHourmeter),
          orderText: null,
          // Externo: su nombre. Propio: el del taller del catálogo; un propio sin taller asignado no trae nombre (su
          // `workshop_name` es el texto de relleno «Taller interno»: `workshopDisplayName` lo trata como «sin taller»).
          responsible: workshopKind ? workshopDisplayName({ workshopKind, workshopId: row.workshopId, workshopName: row.workshopName }) : null,
          specialties: row.specialties ?? [],
          contract: null,
          href: `/mantencion/ot/${row.id}`,
          unlinkedEquipment: false,
          unlinkedWorksite: false,
          qualityNotes: null,
        },
      } : {}),
    }
  })
}
