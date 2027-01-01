import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { mantWorkOrders, users } from "@/db/schema"
import { equipmentSystemsOf, type EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import type { MantUnit } from "@/lib/mantencion/types"
import { OT_OPEN_STATUSES, type OtStatus } from "@/lib/mantencion/work-order-states"
import { todayInChile } from "@/lib/utils"
import type { MantViewer } from "./access"
import { workOrderScopeWhere } from "./equipment-life"
import { loadWorkshopEvents, workshopSpells } from "./work-orders/workshop-time"

/**
 * Lo que el Resumen de la ficha dice de las órdenes de un equipo (ficha con el camión, 2026-12-31): las abiertas, con la parte que falla y
 * si el equipo puede seguir trabajando, y los últimos trabajos de cada parte. Mismo alcance que la lista de órdenes; `null` sin permiso de
 * OT, para no decir «sin órdenes» a quien no puede verlas.
 */

export interface EquipmentOpenOrder {
  id: string
  folio: string
  status: OtStatus
  repair: boolean
  /** La falla o, en una mantención, lo que se pidió hacer. */
  problem: string
  systems: EquipmentSystem[]
  /** `null` = nadie lo ha respondido (órdenes anteriores, del teléfono o de un hallazgo). */
  canKeepWorking: boolean | null
  requestDate: string
  /** Día en que entró a taller, si sigue adentro. */
  inWorkshopSince: string | null
  /** La entrega que estimó el mecánico; sólo mientras está en taller. */
  estimatedDelivery: string | null
  mechanicName: string | null
}

export interface EquipmentSystemWork {
  id: string
  folio: string
  description: string
  date: string
  reading: number | null
  systems: EquipmentSystem[]
}

/** Lo que se pidió, en una línea: la falla, las mantenciones pedidas o la observación. */
const REQUEST_TEXT = sql<string | null>`coalesce(
  nullif(btrim(${mantWorkOrders.repairDescription}), ''),
  (select string_agg(i.description, ' · ' order by i.sort_order) from mant_work_order_items i
    where i.work_order_id = ${mantWorkOrders.id} and i.kind = 'mantencion' and i.origin = 'solicitud'),
  nullif(btrim(${mantWorkOrders.observations}), ''))`

const kindText = (order: { repair: boolean }) => (order.repair ? "Reparación" : "Mantención")

/** Abiertas, primero la que hoy deja el equipo detenido (`isStoppingEquipment`) y después la más antigua. */
export async function loadEquipmentOpenOrders(vehicleId: string, viewer: MantViewer): Promise<EquipmentOpenOrder[] | null> {
  const scope = workOrderScopeWhere(viewer)
  if (scope === null) return null
  const rows = await db.select({
    id: mantWorkOrders.id, folio: mantWorkOrders.folio, status: mantWorkOrders.status, repair: mantWorkOrders.repair,
    request: REQUEST_TEXT, affectedSystems: mantWorkOrders.affectedSystems, canKeepWorking: mantWorkOrders.canKeepWorking,
    requestDate: mantWorkOrders.requestDate, workshopEntryAt: mantWorkOrders.workshopEntryAt, workshopExitAt: mantWorkOrders.workshopExitAt,
    estimatedDeliveryDate: mantWorkOrders.estimatedDeliveryDate, mechanicName: users.name,
  })
    .from(mantWorkOrders)
    .leftJoin(users, eq(users.id, mantWorkOrders.assignedToUserId))
    .where(and(eq(mantWorkOrders.vehicleId, vehicleId), inArray(mantWorkOrders.status, [...OT_OPEN_STATUSES]), scope))
    .orderBy(asc(sql`case when ${mantWorkOrders.canKeepWorking} is false and ${mantWorkOrders.status} in ('solicitada', 'asignada', 'en_ejecucion') then 0 else 1 end`), asc(mantWorkOrders.requestDate), asc(mantWorkOrders.createdAt), asc(mantWorkOrders.id))
  const events = await loadWorkshopEvents(rows.map((row) => row.id))
  return rows.map((row) => {
    const spell = workshopSpells(events.get(row.id) ?? [], row).at(-1)
    const inWorkshopSince = spell && spell.endAt === null ? todayInChile(spell.startAt) : null
    return {
      id: row.id, folio: row.folio, status: row.status as OtStatus, repair: row.repair,
      problem: row.request ?? kindText(row),
      systems: equipmentSystemsOf(row.affectedSystems),
      canKeepWorking: row.canKeepWorking,
      requestDate: row.requestDate,
      inWorkshopSince,
      estimatedDelivery: inWorkshopSince ? row.estimatedDeliveryDate?.slice(0, 10) || null : null,
      mechanicName: row.mechanicName,
    }
  })
}

const DONE_AT = sql`coalesce(${mantWorkOrders.workshopExitAt}, ${mantWorkOrders.closedAt}, ${mantWorkOrders.createdAt})`

/**
 * Trabajos ya cerrados que dicen en qué parte fueron, del más reciente al más antiguo: los últimos `perSystem` de CADA parte. Un tope
 * parejo para todas dejaría «sin trabajos» a la que falla poco.
 */
export async function loadEquipmentSystemWorks(vehicleId: string, viewer: MantViewer, unit: MantUnit, perSystem = 3): Promise<EquipmentSystemWork[]> {
  const scope = workOrderScopeWhere(viewer)
  if (scope === null) return []
  const latest = sql`(select ranked.id from (
    select ${mantWorkOrders.id} as id, row_number() over (partition by part order by ${DONE_AT} desc, ${mantWorkOrders.id}) as place
    from ${mantWorkOrders} cross join unnest(${mantWorkOrders.affectedSystems}) as part
    where ${mantWorkOrders.vehicleId} = ${vehicleId} and ${mantWorkOrders.status} = 'cerrada' and ${scope}
  ) ranked where ranked.place <= ${perSystem})`
  const rows = await db.select({
    id: mantWorkOrders.id, folio: mantWorkOrders.folio, repair: mantWorkOrders.repair,
    description: sql<string | null>`coalesce(nullif(btrim(${mantWorkOrders.workPerformed}), ''), ${REQUEST_TEXT})`,
    affectedSystems: mantWorkOrders.affectedSystems, workshopExitAt: mantWorkOrders.workshopExitAt, closedAt: mantWorkOrders.closedAt,
    createdAt: mantWorkOrders.createdAt, entryOdometer: mantWorkOrders.entryOdometer, entryHourmeter: mantWorkOrders.entryHourmeter,
  })
    .from(mantWorkOrders)
    .where(inArray(mantWorkOrders.id, latest))
    .orderBy(desc(DONE_AT), asc(mantWorkOrders.id))
  return rows.map((row) => ({
    id: row.id, folio: row.folio,
    description: row.description ?? kindText(row),
    date: todayInChile(row.workshopExitAt ?? row.closedAt ?? row.createdAt),
    reading: unit === "km" ? row.entryOdometer : row.entryHourmeter,
    systems: equipmentSystemsOf(row.affectedSystems),
  }))
}
