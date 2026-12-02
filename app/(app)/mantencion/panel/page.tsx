import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import type { Session } from "next-auth"
import { Callout } from "@/components/ui/callout"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { LookerExcelButton } from "@/components/mantencion/panel/looker/looker-export-button"
import { PanelExportRowPhone } from "@/components/mantencion/jefatura/panel/panel-export"
import { LookerFilterBar, LookerRegion } from "@/components/mantencion/panel/looker/filter-bar"
import { PanelTabs, PANEL_TABS } from "@/components/mantencion/panel/looker/panel-tabs"
import { PlanningDateFilter } from "@/components/mantencion/panel/looker/planning-date-filter"
import { LookerNavigationProvider } from "@/components/mantencion/panel/looker/use-cross-filter"
import { COMPACT_BOARD } from "@/components/dashboard/compact-board"
import { can, requireAnyPermission } from "@/lib/auth/can"
import { earlyMonthAwareRange } from "@/lib/indicators/period"
import { viewerFromSession } from "@/lib/services/mantencion/access"
import { loadPanelWorksites } from "@/lib/services/mantencion/panel"
import { filterChips } from "@/lib/services/mantencion/looker/filter-chips"
import { legacyTabRedirect, multiValue, parseLookerTab, pickFilterParams } from "@/lib/services/mantencion/looker/filters"
import { PANEL_FAENA_COOKIE, parsePanelFaenaCookie, withRememberedFaenaHref } from "@/lib/services/mantencion/looker/panel-faena-memory"
import { hasExplicitUnit, pickPlanningUnit, withUnitHref } from "@/lib/services/mantencion/looker/planning-unit"
import { loadLookerContext, loadPlanningUnitCounts } from "@/lib/services/mantencion/looker/resolve"
import { logger } from "@/lib/logger"
import { todayInChile } from "@/lib/utils"
import { CorrectivoTab } from "./correctivo-tab"
import { renderHoyTab } from "./hoy-tab"
import { PlanificacionTab } from "./planificacion-tab"
import { PreventivoTab } from "./preventivo-tab"

export const metadata: Metadata = { title: "Panel de mantención" }
export const dynamic = "force-dynamic"

type SearchParams = Record<string, string | string[] | undefined>

const PANEL = "/mantencion/panel"

/**
 * Panel de mantención con cuatro pestañas: «Hoy» (el Panel operativo de siempre), Planificación, Correctivo y
 * Preventivo. La pestaña viaja en `pestana` y la unidad de control en `unidad` (km por defecto, omitido en la URL de
 * Correctivo y Preventivo); cada pestaña es un enlace que conserva la unidad, el período y la faena y suelta los filtros
 * propios.
 *
 * Planificación sin `unidad` abre en la unidad que tiene equipos vencidos (o, si las dos o ninguna, en la que tiene más
 * equipos): la página redirige a la misma URL con `unidad` escrita, así no cambia sola al tocar un filtro y el Excel, los
 * chips y los enlaces de las pestañas ven la unidad que se ve (crítica 2026-12-01, R1). Abría en kilómetros: 14 equipos y
 * «Vencidas 0» mientras los 114 por horas (7 vencidas) quedaban detrás de un segmento sin cifras.
 *
 * Compatibilidad: un enlace guardado con `pestana=camiones|maquinas` (las pestañas «Por kilómetros» y «Por horas»
 * de antes) se redirige a `pestana=correctivo` con su unidad y el resto de los parámetros intactos, así la URL que
 * queda es la canónica (las pestañas, los chips y el botón de exportar ven el valor nuevo). Esa compatibilidad se
 * retira el 01-03-2027 (UI-PAN-41): hasta entonces sigue aquí (`legacyTabRedirect`, `isLegacyLookerTab`).
 *
 * Gate: `mant:records:view_*`. Las consultas de OT y de registros vuelven a aplicar su propia
 * visibilidad y el alcance por faena: ocultar una pestaña no es autorización.
 */
export default async function MantencionPanelPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  let session: Session
  try {
    session = await requireAnyPermission(["mant:records:view_worksite", "mant:records:view_all"])
  } catch {
    redirect("/forbidden")
  }
  const params = await searchParams
  const legacy = legacyTabRedirect(PANEL, params)
  if (legacy) redirect(legacy)
  const viewer = viewerFromSession(session)
  // Sin `faena` en la URL, el Panel abre con la última que la persona eligió (punto 8). La cookie sólo cuenta si la
  // faena está en el alcance de quien mira: si no, se ignora y se abre con todas, como antes. Una sola redirección.
  if (params.faena === undefined) {
    const remembered = parsePanelFaenaCookie((await cookies()).get(PANEL_FAENA_COOKIE)?.value)
    if (remembered.length > 0) {
      const allowed = new Set((await loadPanelWorksites(viewer)).map((site) => site.id))
      const valid = remembered.filter((id) => allowed.has(id))
      if (valid.length > 0) redirect(withRememberedFaenaHref(PANEL, params, valid))
    }
  }
  const tab = parseLookerTab(params)

  if (tab === "hoy") return renderHoyTab(session, params)

  const today = todayInChile()

  // Planificación: los equipos y las vencidas de cada unidad, para decidir con cuál abre y para rotular los segmentos.
  // Si la consulta falla la pestaña sigue (sin cifras en los segmentos y en kilómetros, como antes): es un complemento.
  const unitCounts = tab === "planificacion"
    ? loadPlanningUnitCounts(viewer, multiValue(params, "faena"), today).catch((error: unknown) => {
      logger.error("[panel-mantencion] equipos por unidad fallaron", error)
      return null
    })
    : null
  if (unitCounts && !hasExplicitUnit(params)) {
    const counts = await unitCounts
    if (counts) redirect(withUnitHref(PANEL, params, pickPlanningUnit(counts)))
  }
  const [context, planningUnitCounts] = await Promise.all([loadLookerContext(viewer, params, today), unitCounts])
  const chips = filterChips(context.filters, context.options, context.cross)
  const tabLabel = PANEL_TABS.find((item) => item.value === tab)?.label ?? ""

  return (
    <PageContainer>
      <PageHeader
        title="Panel de mantención"
        breadcrumb={<Breadcrumbs items={[
          { label: "Control operacional", href: "/control-operacional" },
          { label: "Mantención" },
          { label: "Panel" },
          { label: tabLabel },
        ]} />}
        // Acción de página: el libro de la pestaña con los filtros de la URL, sólo con `mant:export` (el mismo criterio que
        // el Excel de «Hoy»). La acción de servidor vuelve a exigirlo y arma el libro con el alcance de quien exporta.
        // En el teléfono, el mismo botón va al final de la página (abajo): en la cabecera iba antes de las pestañas.
        actions={can(session, "mant:export") ? <div className="hidden sm:flex"><LookerExcelButton tab={tab} params={pickFilterParams(params)} /></div> : undefined}
      />

      <PanelTabs active={tab} params={params} />

      {/* Planificación no usa el período (es el estado de hoy, PAN4-6): un rango malo en la dirección no le cambia nada. */}
      {context.filters.invalidPeriod && tab !== "planificacion" && (
        <Callout tone="warning" className="mb-4">
          El rango de fechas de la dirección no es válido: el Panel muestra {earlyMonthAwareRange(today).label}.
        </Callout>
      )}
      {context.filters.invalidDateRange && tab === "planificacion" && (
        <Callout tone="warning" className="mb-4">
          Las fechas del filtro de la dirección no son válidas: se muestran todos los equipos, sin filtrar por fecha.
        </Callout>
      )}

      {/* Sin pozo (UI-PAN-35): la barra y el contenido van sobre el lienzo, como en «Hoy». `.mant-looker` sólo lleva la paleta. */}
      <LookerNavigationProvider>
        <div className="mant-looker" {...COMPACT_BOARD}>
          <LookerFilterBar
            filters={context.filters}
            options={context.options}
            cross={context.cross}
            chips={chips}
            overflow={tab === "planificacion" ? <PlanningDateFilter filters={context.filters} today={today} part="range" /> : undefined}
            unitCounts={planningUnitCounts}
          >
            {tab === "planificacion" ? <PlanningDateFilter filters={context.filters} today={today} part="shortcuts" /> : null}
          </LookerFilterBar>
          <LookerRegion>
            {tab === "planificacion" && <PlanificacionTab context={context} viewer={viewer} rawParams={params} />}
            {tab === "correctivo" && <CorrectivoTab context={context} viewer={viewer} rawParams={params} />}
            {tab === "preventivo" && <PreventivoTab context={context} viewer={viewer} rawParams={params} />}
          </LookerRegion>
          {can(session, "mant:export") && (
            <PanelExportRowPhone>
              <LookerExcelButton tab={tab} params={pickFilterParams(params)} />
            </PanelExportRowPhone>
          )}
        </div>
      </LookerNavigationProvider>
    </PageContainer>
  )
}
