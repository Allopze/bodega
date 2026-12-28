import type { WorksiteScope } from "@/lib/auth/scope"
import { getOperationalCalendarBounds, type OperationalPeriodSpan } from "@/lib/services/operational-period-bounds"
import { MONTH_LABELS } from "@/lib/utils"
import {
  DEFAULT_DASHBOARD_VIEW,
  parseDashboardView,
  type DashboardView,
  type DashboardViewKey,
} from "./dashboard-views"

/**
 * Alcance global del dashboard: **faena + período**, los dos únicos filtros de
 * la pantalla.
 *
 * Vive en `searchParams` y no en `sessionStorage` a diferencia del orden de la
 * cola, y la distinción importa: esto reencuadra consultas de **servidor**, y un
 * Server Component sólo reconsulta si el alcance viaja en la URL. De paso
 * resuelve la pérdida de estado en `router.refresh()` en vez de sufrirla —
 * El orden de la cola sigue en `sessionStorage` porque es preferencia de UI, no
 * alcance de datos.
 *
 * Precedente en el repo: `/prevencion/pdtp` pone año y faena en la URL;
 * `/prevencion/indicadores` pone el año.
 */

export const DASHBOARD_PERIODS = [
  { value: "mes", label: "Mes", comparison: "vs. mes anterior" },
  { value: "trimestre", label: "Trimestre", comparison: "vs. trimestre anterior" },
  { value: "anio", label: "Año", comparison: "vs. año anterior" },
] as const satisfies ReadonlyArray<{ value: OperationalPeriodSpan; label: string; comparison: string }>

export const DEFAULT_DASHBOARD_PERIOD: OperationalPeriodSpan = "mes"

export const ALL_WORKSITES = "all"

export interface DashboardScope {
  /** Faena elegida, o `"all"` para todas las autorizadas. */
  worksiteId: string | typeof ALL_WORKSITES
  period: OperationalPeriodSpan
  /** Nombre de la faena elegida; `null` con `"all"`. Para rótulos. */
  worksiteName: string | null
  /**
   * Vista activa. Vive en el mismo objeto que faena y período porque es lo que
   * la URL dice, y porque todo enlace del tablero debe conservar las tres: sin
   * esto, cambiar de faena te devolvía al Resumen.
   */
  view: DashboardViewKey
  /**
   * La vista con la que abre el Inicio sin `?vista=` (el Resumen, salvo el perfil de supervisión operacional). Los
   * enlaces la omiten de la URL; si falta se entiende el Resumen.
   */
  defaultView?: DashboardViewKey
}

export interface DashboardScopeSearchParams {
  faena?: string | string[]
  periodo?: string | string[]
  vista?: string | string[]
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function isPeriod(value: string | undefined): value is OperationalPeriodSpan {
  return DASHBOARD_PERIODS.some((period) => period.value === value)
}

/**
 * Resuelve el alcance desde la URL contra las faenas que el usuario **sí**
 * tiene autorizadas.
 *
 * Un `?faena=` desconocido o no autorizado cae a `"all"` en vez de dejar el
 * tablero en cero: el permiso ya es el techo en cada consulta, así que esto no
 * es una barrera de seguridad sino de legibilidad — un id inválido produciría
 * una pantalla de ceros indistinguible de "no hay datos".
 */
export function parseDashboardScope(
  searchParams: DashboardScopeSearchParams,
  authorizedWorksites: ReadonlyArray<{ id: string; name: string }>,
  availableViews: readonly DashboardView[],
  defaultView: DashboardViewKey = DEFAULT_DASHBOARD_VIEW,
): DashboardScope {
  const rawPeriod = firstValue(searchParams.periodo)
  const period = isPeriod(rawPeriod) ? rawPeriod : DEFAULT_DASHBOARD_PERIOD

  const rawWorksite = firstValue(searchParams.faena)
  const match = rawWorksite && rawWorksite !== ALL_WORKSITES
    ? authorizedWorksites.find((worksite) => worksite.id === rawWorksite)
    : undefined

  return {
    worksiteId: match?.id ?? ALL_WORKSITES,
    worksiteName: match?.name ?? null,
    period,
    view: parseDashboardView(firstValue(searchParams.vista), availableViews, defaultView),
    // Sólo viaja cuando no es el Resumen: el resto de los perfiles conserva la forma de siempre.
    ...(defaultView === DEFAULT_DASHBOARD_VIEW ? {} : { defaultView }),
  }
}

/** `undefined` cuando el alcance es "todas": las consultas lo leen como "sin filtro extra". */
export function scopedWorksiteId(scope: DashboardScope): string | undefined {
  return scope.worksiteId === ALL_WORKSITES ? undefined : scope.worksiteId
}

/**
 * Intersecta el alcance de permisos con la faena elegida, en la forma que
 * esperan los servicios que reciben `WorksiteScope` (PDTP, indicadores, EPP).
 *
 * Con una faena elegida el modo pasa a `some` con un solo id **sólo si ese id
 * está dentro del alcance del rol**; si no, `none`. El permiso sigue siendo el
 * techo: elegir una faena nunca amplía lo que se ve.
 */
export function intersectWorksiteScope(base: WorksiteScope, scope: DashboardScope): WorksiteScope {
  const worksiteId = scopedWorksiteId(scope)
  if (!worksiteId) return base
  if (base.mode === "all") return { mode: "some", ids: [worksiteId] }
  // `none` ya no ve nada: elegir una faena no puede devolverle acceso.
  if (base.mode === "none") return base
  return base.ids.includes(worksiteId)
    ? { mode: "some", ids: [worksiteId] }
    : { mode: "none", ids: [] }
}

/** Rótulo del comparativo del período en curso ("vs. mes anterior"). */
export function periodComparisonLabel(period: OperationalPeriodSpan) {
  return DASHBOARD_PERIODS.find((entry) => entry.value === period)?.comparison ?? "vs. período anterior"
}

/**
 * Rótulo corto del período anterior para las variaciones (`<Delta>`): "vs. sep",
 * "vs. T3", "vs. 2025". El largo ("vs. mes anterior") no cabe junto a la cifra
 * de un tile y no dice cuál mes.
 */
export function periodComparisonShortLabel(period: OperationalPeriodSpan, now = new Date()) {
  const previous = new Date(getOperationalCalendarBounds(now, period).previousStart)
  const month = previous.getUTCMonth()
  switch (period) {
    case "anio": return `vs. ${previous.getUTCFullYear()}`
    case "trimestre": return `vs. T${Math.floor(month / 3) + 1}`
    default: return `vs. ${MONTH_LABELS[month]?.toLowerCase()}`
  }
}

/** Rótulo del período para las cabeceras de sección ("Trimestre en curso"). */
export function periodScopeLabel(period: OperationalPeriodSpan) {
  switch (period) {
    case "anio": return "Año en curso"
    case "trimestre": return "Trimestre en curso"
    default: return "Mes en curso"
  }
}

/**
 * Título de la lista de flujos del aside. Estaba escrito "Flujo del mes" a mano,
 * así que con el trimestre elegido rotulaba una ventana que no era la suya.
 */
export function periodFlowTitle(period: OperationalPeriodSpan) {
  switch (period) {
    case "anio": return "Flujo del año"
    case "trimestre": return "Flujo del trimestre"
    default: return "Flujo del mes"
  }
}

/** El alcance como va en la URL: lo que vale su valor por omisión es `null` y no viaja. */
export function dashboardScopeParams({ worksiteId, period, view, defaultView }: DashboardScope) {
  return {
    // `vista` primero: es lo que el usuario acaba de elegir y lo que verá en la
    // barra de direcciones si copia el enlace.
    // Con otra vista por defecto (subgerencia de operaciones) el Resumen debe pedirse explícito: sin `vista` abre en la suya.
    vista: view !== (defaultView ?? DEFAULT_DASHBOARD_VIEW) ? view : null,
    faena: worksiteId !== ALL_WORKSITES ? worksiteId : null,
    periodo: period !== DEFAULT_DASHBOARD_PERIOD ? period : null,
  }
}

/** Href que conserva el alcance completo y cambia sólo lo que el patch pide. */
export function dashboardScopeHref(
  scope: DashboardScope,
  patch: Partial<Pick<DashboardScope, "worksiteId" | "period" | "view">>,
) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(dashboardScopeParams({ ...scope, ...patch }))) if (value) params.set(key, value)
  const query = params.toString()
  return query ? `/dashboard?${query}` : "/dashboard"
}

/**
 * Destino de lista que reproduce lo que la cifra del período cuenta: la ventana
 * calendario [desde, hasta) del período **y la faena elegida**.
 *
 * DASH-002 (auditoría 2026-09-14): este helper vivía dentro de `resumen-view`
 * y agregaba sólo `desde` y `hasta`. Con una faena seleccionada, las métricas
 * de Solicitudes, OC e Inversión contaban una faena y abrían una lista de
 * todas las faenas autorizadas: quien pulsaba la cifra no aterrizaba en el
 * conjunto que la explica. El caso de la cola ya estaba resuelto en
 * `pendientesHref`; esta es la misma propagación de alcance, ahora al lado de
 * `dashboardScopeHref` para que ningún destino del tablero vuelva a olvidarla.
 *
 * El nombre del parámetro es `faena`, que es el que leen y aplican los
 * destinos (`parseListParams` en `/compras` y `/solicitudes`); `/pendientes`
 * usa `worksiteId` y por eso conserva su propio helper. Con alcance "todas" no
 * se emite el parámetro: sería un filtro que la pantalla no pidió.
 */
export function periodWindowHref(scope: DashboardScope, path: string, now = new Date()) {
  const bounds = getOperationalCalendarBounds(now, scope.period)
  const search = new URLSearchParams()
  search.set("desde", bounds.currentStart.slice(0, 10))
  search.set("hasta", bounds.currentEnd.slice(0, 10))
  const worksiteId = scopedWorksiteId(scope)
  if (worksiteId) search.set("faena", worksiteId)
  return `${path}?${search.toString()}`
}
