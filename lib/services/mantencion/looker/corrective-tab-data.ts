import type { MantViewer } from "../access"
import {
  loadCorrectiveDrivers, loadCorrectiveEquipmentSeries, loadCorrectiveMonthly, loadCorrectiveStats, SERIES_LIMIT,
} from "./corrective-summary"
import { controlledEquipmentIds } from "./filters"
import type { CorrectiveStats, DriverRow, EquipmentSeriesRow, LookerContext, MonthlyCount } from "./types"

/**
 * Qué consulta la pestaña Correctivo y con qué filtros. La comparten la pantalla (`correctivo-tab.tsx`) y «Exportar
 * Excel», para que el libro traiga exactamente lo que la pantalla dibuja con los mismos filtros de la URL: la regla
 * «cada bloque ignora la dimensión que él mismo emite» vive en los cargadores de `corrective-summary.ts` y de la
 * tabla (`corrective.ts`), y esta función sólo los junta en paralelo.
 *
 * - Tira de cifras: todos los filtros.
 * - Horas y registros por equipo: ignora el equipo.
 * - Horas por conductor: ignora el conductor.
 * - Trabajos por mes: ignora el mes.
 * - Tabla: ignora la OT (la elige la propia fila).
 */

export interface CorrectiveTabOptions {
  /** Equipos de la serie de horas y registros (la exportación pide todos). */
  seriesLimit?: number
}

export interface CorrectiveTabData<TRows> {
  stats: CorrectiveStats
  series: EquipmentSeriesRow[]
  drivers: DriverRow[]
  monthly: MonthlyCount[]
  /** Las filas de la tabla: una página (la pantalla) o todas (el Excel), según `loadRows`. */
  rows: TRows
}

/**
 * Qué clase de error fue, sin SQL, parámetros ni mensaje: el código de Postgres (SQLSTATE) si lo hay, o el nombre del
 * error. El mensaje de un error de la base suele traer la consulta y sus valores, así que no se registra.
 */
function errorKind(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") return error.code
  return error instanceof Error ? error.name : "error"
}

/**
 * Un bloque que falla no tumba la pestaña (UI-PAN-22): queda en `null` y la pantalla dice cuál no cargó. El registro
 * trae el nombre del bloque y la clase de error, nada más.
 */
export function settledBlock<T>(block: string, load: () => Promise<T>): Promise<T | null> {
  return load().catch((error: unknown) => {
    console.error(`[mantencion] el bloque «${block}» del Panel no cargó (${errorKind(error)})`)
    return null
  })
}

/**
 * Lo que pinta la pestaña Correctivo: como `CorrectiveTabData`, pero cada bloque puede ser `null` si no cargó. La
 * exportación sigue con `loadCorrectiveTabData`, que no degrada.
 */
export type CorrectiveTabView<TRows> = { [K in keyof CorrectiveTabData<TRows>]: CorrectiveTabData<TRows>[K] | null }

export async function loadCorrectiveTabView<TRows>(
  viewer: MantViewer,
  context: LookerContext,
  loadRows: () => Promise<TRows>,
  options: CorrectiveTabOptions = {},
): Promise<CorrectiveTabView<TRows>> {
  const { filters, cross } = context
  const vehicleIds = controlledEquipmentIds(context)
  const [stats, series, drivers, monthly, rows] = await Promise.all([
    settledBlock("cifras", () => loadCorrectiveStats(viewer, filters, cross, { vehicleIds })),
    settledBlock("horas por equipo", () => loadCorrectiveEquipmentSeries(viewer, filters, cross, { limit: options.seriesLimit ?? SERIES_LIMIT })),
    settledBlock("horas por conductor", () => loadCorrectiveDrivers(viewer, filters, cross)),
    settledBlock("por mes", () => loadCorrectiveMonthly(viewer, filters, cross)),
    settledBlock("trabajos", loadRows),
  ])
  return { stats, series, drivers, monthly, rows }
}

export async function loadCorrectiveTabData<TRows>(
  viewer: MantViewer,
  context: LookerContext,
  loadRows: () => Promise<TRows>,
  options: CorrectiveTabOptions = {},
): Promise<CorrectiveTabData<TRows>> {
  const { filters, cross } = context
  const vehicleIds = controlledEquipmentIds(context)
  const [stats, series, drivers, monthly, rows] = await Promise.all([
    loadCorrectiveStats(viewer, filters, cross, { vehicleIds }),
    loadCorrectiveEquipmentSeries(viewer, filters, cross, { limit: options.seriesLimit ?? SERIES_LIMIT }),
    loadCorrectiveDrivers(viewer, filters, cross),
    loadCorrectiveMonthly(viewer, filters, cross),
    loadRows(),
  ])
  return { stats, series, drivers, monthly, rows }
}
