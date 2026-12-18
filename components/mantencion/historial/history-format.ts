import { FORMS_CUTOVER_DATE } from "@/lib/mantencion/forms-cutover"
import type { HistoryParams } from "@/lib/mantencion/history-view"
import { WORKSHOP_KIND_LABELS } from "@/lib/mantencion/workshops"
import type { MaintenanceHistoryRow } from "@/lib/services/mantencion/maintenance-work"

/**
 * Textos de la lista y de la vista previa del Historial de mantenciones. Un módulo sin `"use client"`: la tabla (servidor)
 * y la vista previa (cliente) los usan por igual, y una función exportada desde un módulo de cliente no se puede llamar
 * desde el servidor.
 */

const DASH = "—"

/** «3 días en taller», «3 días · sigue en taller» o «—» cuando el trabajo no lo informa. */
export function workshopText(row: Pick<MaintenanceHistoryRow, "workshopDays" | "inWorkshop">): string {
  if (row.workshopDays === null) return row.inWorkshop ? "En taller" : DASH
  const days = `${row.workshopDays} ${row.workshopDays === 1 ? "día" : "días"}`
  return row.inWorkshop ? `${days} · sigue en taller` : days
}

/**
 * «Propio», «Propio · Taller Cholguán», «Externo» o «Externo · MAESTRANZA MELO»; «—» cuando el trabajo no lo informa. Los
 * rótulos son los de `WORKSHOP_KIND_LABELS` (en la base el tipo propio sigue siendo `interno`).
 */
export function responsibleText(row: Pick<MaintenanceHistoryRow, "external"> & { detail: Pick<MaintenanceHistoryRow["detail"], "responsible"> }): string {
  if (row.external === null) return DASH
  const label = WORKSHOP_KIND_LABELS[row.external ? "externo" : "interno"]
  return row.detail.responsible ? `${label} · ${row.detail.responsible}` : label
}

/**
 * ¿Se dice que los registros firmados antes del corte están en «Registros firmados»? Sólo cuando el período empieza antes del
 * corte Y la diferencia con la ficha y con Registros se nota: con un equipo filtrado o un período elegido a mano. Con los
 * últimos 12 meses por omisión el aviso quedaba fijo hasta diciembre de 2027 y dejaba de leerse (SIM-HIS-2).
 */
export function showCutoverNotice(params: Pick<HistoryParams, "view" | "from" | "period" | "vehicleId">): boolean {
  return params.view !== "formularios" && params.from < FORMS_CUTOVER_DATE && (Boolean(params.vehicleId) || params.period !== "12m")
}
