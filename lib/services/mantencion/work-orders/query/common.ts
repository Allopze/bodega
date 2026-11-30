import { inArray } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { mantWorkOrders, worksites } from "@/db/schema"
import { OT_OPEN_STATUSES } from "@/lib/mantencion/work-order-states"

const iso = (value: string) => new Date(value).toISOString()

const isoOrNull = (value: string | null) => (value ? iso(value) : null)

/** OT abierta: todo lo que no está cerrado ni anulado. */
const isOpenSql = () => inArray(mantWorkOrders.status, [...OT_OPEN_STATUSES])

/** Faena actual del equipo (`fuel_vehicles.worksite_id`), para la marca «Equipo ahora en X» y la regla de la OT que sigue al equipo. */
const equipmentWorksite = alias(worksites, "equipment_worksite")

export { isOpenSql, isoOrNull, iso, equipmentWorksite }
