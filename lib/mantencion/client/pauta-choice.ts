import type { MantCatalog } from "../contracts"
import type { MantScheduleSnapshot } from "../types"
import type { FleetRow } from "./fleet-view"

/**
 * Las pautas que el mecánico puede elegir para un equipo (Trinorma 2026-12, decisión del usuario: «puede elegir la sugerida u
 * otra», sin motivo). La primera es la SUGERIDA, la propia del equipo; las demás son las que el catálogo marca como permitidas
 * (`allowedScheduleIds`: las de su tipo, vigentes y de su unidad). Sin esa lista (catálogo anterior al formato 12) sólo se
 * ofrece la propia, y el servidor vuelve a confirmar la elección al registrar.
 *
 * Vacío si el equipo no tiene pauta propia: el paso de Lectura ya dice que no se puede registrar la preventiva.
 */
export function pautasElegibles(row: FleetRow, catalog: Pick<MantCatalog, "schedules"> | null | undefined): MantScheduleSnapshot[] {
  const own = row.schedule
  if (!own) return []
  const allowed = row.eq.allowedScheduleIds
  if (!allowed) return [own]
  const byId = new Map((catalog?.schedules ?? []).map((schedule) => [schedule.id, schedule]))
  const others = allowed
    .filter((id) => id !== own.id)
    .map((id) => byId.get(id))
    .filter((schedule): schedule is MantScheduleSnapshot => schedule !== undefined)
  return [own, ...others]
}
