/**
 * Pautas preventivas en los indicadores del Panel: estado de las pautas por equipo hoy (única fuente: `loadFleet`) y el
 * porcentaje de equipos al día. La fecha estimada sale de `toPlanningRow`, el mismo cálculo de Planificación.
 */
import { MANT_EQUIPMENT_STATES, type MantEquipmentState } from "@/lib/mantencion/types"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import type { MantViewer } from "../access"
import { DUE_SOON_DAYS } from "../equipment-list"
import { loadFleet, type FleetRow } from "../fleet"
import { toPlanningRow } from "../looker/planning"
import { fleetScopeFor } from "../panel"

export interface PautaCompliance {
  /** Equipos con pauta (todo menos dados de baja y sin pauta): la base del porcentaje. */
  withSchedule: number
  onTime: number
  /** `null` sin equipos con pauta: no hay porcentaje que inventar. */
  percent: number | null
}

/**
 * % de equipos con la pauta al día: `al_dia / (total − baja − sin_pauta)`. Los que no tienen
 * información de preventiva cuentan en el total y no como al día: su estado se desconoce.
 */
export function pautaCompliance(counts: Record<MantEquipmentState, number>): PautaCompliance {
  const withSchedule = counts.vencida + counts.proxima + counts.sin_preventiva + counts.al_dia + counts.sin_lecturas
  return {
    withSchedule,
    onTime: counts.al_dia,
    percent: withSchedule > 0 ? (counts.al_dia / withSchedule) * 100 : null,
  }
}

export interface PautaState {
  counts: Record<MantEquipmentState, number>
  total: number
  /** Equipos detenidos en taller hoy (correctiva u OT abierta): la misma regla que la ficha y Equipos «En taller». */
  inWorkshop: number
  /**
   * De esos, los que están por una OT en ejecución; el resto, por una correctiva sin OT. El Panel lo dice
   * junto a la cifra porque el gráfico de OT de al lado cuenta OT en la etapa «En taller», no equipos, y
   * «Equipos en taller 6» sobre «En taller 4 OT» se leía como una contradicción (crítica 2026-11-15).
   */
  inWorkshopByOrder: number
  /**
   * Equipos cuyo estado se apoya en una preventiva DECLARADA (anterior a la plataforma), no firmada: el
   * Panel, su PDF y su Excel lo dicen y muestran el respaldo. Ausente = ninguno.
   */
  declaredPreventives?: DeclaredPreventiveRow[]
  /**
   * Equipos cuya próxima preventiva vence en los próximos 7 días (hoy incluido), en km y en horas juntas, más las
   * vencidas (`dueWithin`): el mismo conjunto que lista `/mantencion/equipos?vence=7`, el destino de la cifra. La fecha
   * estimada sale de `toPlanningRow`, el mismo cálculo de Planificación. Sin GPS: `loadFleet` se llama sin
   * `includeGpsEstimate`, como en `looker/planning.ts`. Sin fecha estimada no cuentan.
   */
  dueIn7Days: number
}

export interface DeclaredPreventiveRow {
  vehicleId: string
  code: string
  plate: string
  state: MantEquipmentState
  /** `YYYY-MM-DD` */
  date: string
  reading: number
  intervalValue: number
  /** Respaldo: número de orden de trabajo o de factura. */
  evidence: string
}

/** La fecha estimada de la próxima preventiva es `<= limit`: la misma `toPlanningRow` que usa Planificación (sin GPS). */
function estimatedBy(row: FleetRow, today: string, limit: string): boolean {
  const estimated = toPlanningRow(row, { from: today, to: limit }, today).estimatedDate
  return estimated !== null && estimated <= limit
}

/**
 * Los equipos de `fleet` que cuenta «Vencen en N días»: vencidos, o con la próxima preventiva estimada para dentro de
 * N días o menos (hoy incluido). `fleet` debe venir de `loadFleet` SIN estimación GPS y con sus lecturas por defecto
 * (la estimación de uso diario necesita más de una): así lo cargan el Panel y `loadDueVehicleIds`.
 */
export function dueWithin(fleet: readonly FleetRow[], today: string, days: number = DUE_SOON_DAYS): FleetRow[] {
  const limit = addDaysToPlainDate(today, days)
  return fleet.filter((row) => !row.retired && (row.status.state === "vencida" || estimatedBy(row, today, limit)))
}

/**
 * Ids de los equipos que cuenta «Vencen en N días», en todo el alcance de equipos de quien mira. Es el destino de la
 * cifra del Panel: `/mantencion/equipos?vence=7` filtra con este conjunto, así la lista y la cifra cuentan lo mismo
 * en km y en horas a la vez (antes el enlace iba a Planificación, que abre una unidad a la vez).
 */
export async function loadDueVehicleIds(viewer: MantViewer, today: string = todayInChile(), days: number = DUE_SOON_DAYS): Promise<Set<string>> {
  const fleet = await loadFleet({ scope: fleetScopeFor(viewer, undefined), today })
  return new Set(dueWithin(fleet, today, days).map((row) => row.vehicleId))
}

/** Estado de las pautas hoy: la única fuente es `loadFleet`. */
export async function loadPautaState(viewer: MantViewer, worksiteId: string | undefined, today: string = todayInChile(), vehicleId?: string): Promise<PautaState> {
  const fleet = await loadFleet({ scope: fleetScopeFor(viewer, worksiteId), today, ...(vehicleId ? { vehicleIds: [vehicleId] } : {}) })
  const counts = Object.fromEntries(MANT_EQUIPMENT_STATES.map((state) => [state, 0])) as Record<MantEquipmentState, number>
  for (const row of fleet) counts[row.status.state] += 1
  const inWorkshop = fleet.filter((row) => row.workshop)
  return {
    counts,
    total: fleet.length,
    inWorkshop: inWorkshop.length,
    inWorkshopByOrder: inWorkshop.filter((row) => row.workshop?.workOrderId).length,
    dueIn7Days: dueWithin(fleet, today, DUE_SOON_DAYS).length,
    declaredPreventives: fleet
      .filter((row) => row.status.lastPreventive?.origin === "declarada")
      .map((row) => {
        const last = row.status.lastPreventive!
        return { vehicleId: row.vehicleId, code: row.code, plate: row.plate, state: row.status.state, date: last.date, reading: last.reading, intervalValue: last.intervalValue, evidence: last.evidence?.trim() ?? "" }
      })
      .sort((a, b) => a.code.localeCompare(b.code, "es", { numeric: true })),
  }
}
