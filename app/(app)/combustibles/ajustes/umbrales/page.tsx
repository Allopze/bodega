import type { Metadata } from "next"
import type { Session } from "next-auth"
import { redirect } from "next/navigation"
import { and, asc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { worksiteFuelSettings, worksites } from "@/db/schema"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { DegradedDataBanner } from "@/components/ui/degraded-data-banner"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { FuelBreadcrumbs } from "@/components/combustibles/fuel-breadcrumbs"
import { FuelHeaderActions } from "@/components/combustibles/fuel-header-actions"
import { FUEL_PATHS } from "@/lib/combustibles/routes"
import {
  DEFAULT_FUEL_CYCLE_THRESHOLDS,
  getFuelCycleThresholds,
  type ResolvedFuelCycleThresholds,
} from "@/lib/settings/fuel"
import { loadThresholdsData } from "../config-queries"
import { CycleThresholdsForm, type WorksiteCycleDraftRow } from "./cycle-thresholds-form"
import { ThresholdsForm } from "./thresholds-form"

export const metadata: Metadata = { title: "Umbrales de revisión" }

/**
 * Tolerancia de la cuadratura: el par global y la fila de cada faena del
 * alcance. Se lee con `settle` para que una consulta caída no tumbe la pantalla
 * y se anuncie en el banner en vez de mostrar una tabla vacía como dato real.
 */
async function loadCycleTolerance(session: Session): Promise<{
  global: ResolvedFuelCycleThresholds
  worksites: WorksiteCycleDraftRow[]
  degraded: string[]
}> {
  const scope = resolveWorksiteScope(session)

  const [globalResult, worksiteResult, overrideResult] = await Promise.allSettled([
    getFuelCycleThresholds(),
    scope.mode === "none"
      ? Promise.resolve([])
      : db.select({ id: worksites.id, name: worksites.name }).from(worksites)
        .where(and(
          eq(worksites.isActive, true),
          scope.mode === "some" ? inArray(worksites.id, scope.ids) : undefined,
        ))
        .orderBy(asc(worksites.name)),
    db.select({
      worksiteId: worksiteFuelSettings.worksiteId,
      cycleNormalPct: worksiteFuelSettings.cycleNormalPct,
      cycleWarningPct: worksiteFuelSettings.cycleWarningPct,
    }).from(worksiteFuelSettings),
  ])

  const degraded: string[] = []
  const resolvedGlobal: ResolvedFuelCycleThresholds = globalResult.status === "fulfilled"
    ? globalResult.value
    : (degraded.push("tolerancia global"),
      { ...DEFAULT_FUEL_CYCLE_THRESHOLDS, source: "global", worksiteId: null })
  const sites: Array<{ id: string; name: string }> = worksiteResult.status === "fulfilled"
    ? worksiteResult.value
    : (degraded.push("faenas"), [])
  const overrides: Array<{ worksiteId: string; cycleNormalPct: number | null; cycleWarningPct: number | null }> =
    overrideResult.status === "fulfilled"
      ? overrideResult.value
      : (degraded.push("tolerancias por faena"), [])
  const overrideByWorksite = new Map(overrides.map((row) => [row.worksiteId, row]))

  return {
    global: resolvedGlobal,
    worksites: sites.map((worksite) => {
      const override = overrideByWorksite.get(worksite.id)
      return {
        id: worksite.id,
        name: worksite.name,
        normalPct: override?.cycleNormalPct ?? null,
        warningPct: override?.cycleWarningPct ?? null,
      }
    }),
    degraded,
  }
}

export default async function AjustesUmbralesPage() {
  let session
  try { session = await requirePermission("combustibles:manage_control", FUEL_PATHS.ajustes) } catch { redirect("/forbidden") }

  const [{ settings, failed }, cycle] = await Promise.all([
    loadThresholdsData(),
    loadCycleTolerance(session),
  ])

  return (
    <PageContainer>
      <PageHeader
        title="Umbrales de revisión"
        description="¿Cuándo una carga pide revisión y cuándo una cuadratura deja de cuadrar? Los umbrales que marcan la diferencia"
        breadcrumb={<FuelBreadcrumbs items={[{ label: "Ajustes", href: FUEL_PATHS.ajustes }, { label: "Umbrales de revisión" }]} />}
        actions={<FuelHeaderActions />}
      />
      <div className="space-y-4">
        <DegradedDataBanner degraded={[...(failed ? ["umbrales"] : []), ...cycle.degraded]} total={4} />
        <p className="max-w-3xl text-sm text-[var(--color-text-muted)]">
          La plataforma deja una carga «por decidir» cuando algo no calza. Estos valores deciden cuándo pasa.
          Mientras nadie decide, sus litros cuentan, pero no entra a los promedios.
        </p>
        {/* Con la lectura caída el formulario partiría de los valores por defecto y guardaría encima de los reales. */}
        {failed ? null : <ThresholdsForm settings={settings} />}
        {cycle.degraded.length === 0 ? (
          <CycleThresholdsForm global={cycle.global} worksites={cycle.worksites} />
        ) : null}
      </div>
    </PageContainer>
  )
}
