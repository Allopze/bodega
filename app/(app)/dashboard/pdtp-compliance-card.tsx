import Link from "next/link"
import { cn, formatDateTime, MONTH_LABELS, formatQty } from "@/lib/utils"
import { Progress } from "@/components/ui/progress"
import { getPdtpIntegralCompliance } from "@/lib/services/prevention-pdtp"
import { listPendingPdtpExecutions } from "@/lib/services/prevention-pdtp"
import { getPdtpComplianceIndicatorsForScope, getPdtpYearComplianceIndicators } from "@/lib/services/pdtp/compliance"
import { currentPdtpPeriod, pdtpReferencePeriodForYear } from "@/lib/services/pdtp/period"
import { getPdtpOperationalYears } from "@/lib/services/pdtp/operational-years"
import { loadPdtpProgramForYearForRequest } from "@/lib/services/pdtp/request-cache"
import { loadPdtpEmptyReason } from "@/lib/services/pdtp/empty-reason"
import type { PdtpEmptyReason } from "@/lib/prevention/pdtp/empty-reason"
import { DASHBOARD_GLOSSARY } from "./dashboard-glossary"

type PdtpComplianceCardProps = {
  year: number
  /**
   * PREV-C03.7 (D23): el año anterior, cuando sigue activo sin cierre anual
   * mientras el nuevo ya opera. Se muestra como una línea, no como otra
   * tarjeta (A5): el 1 de enero el resultado del año que se cierra no puede
   * desaparecer del tablero.
   */
  closingYear?: number | null
  /** Faena única seleccionada para calcular cumplimiento. */
  worksiteId?: string
  /** Faenas que suma el agregado cuando no hay faena única. */
  worksiteCount: number
  pendingCount: number
  target: number
  percent: number | null
  integralPercent: number | null
  planned: number
  executed: number
  /** Avance planificado acumulado hasta el período en curso (0–1). */
  expectedPercent: number | null
  /** Diferencia entre avance real y plan acumulado, en puntos porcentuales. */
  variancePercent: number | null
  lastExecutionUpdatedAt: string | null
  month: number
  week: number
  /**
   * PREV-C05-C (T6): las versiones del año que suma el anual ("v1", "v2").
   * Con más de una, la tarjeta dice que el número es un consolidado: tras una
   * revisión a mitad de año, sin el rótulo no se sabría que marzo viene de la
   * versión anterior.
   */
  versionLabels?: string[]
  /**
   * PD-2 (A12): por qué el avance está en «—» o en 0 % (borrador, esperando una
   * firma, sin actividades, sin ejecuciones aprobadas). `null` con avance
   * acreditado.
   */
  emptyReason?: PdtpEmptyReason | null
}

/**
 * Bloque de cumplimiento PDTP para el dashboard.
 *
 * Es **plano**: lo aloja un `PanelBlock` dentro de un `DashboardPanel` (ver
 * `sections/prevention-section.tsx`), que es quien pone superficie y bordes.
 * Usada fuera de un panel, quedaría sin marco.
 *
 * Gated por `prevention:pdtp:view` (gating se hace en page.tsx antes de
 * instanciarla). Muestra % de cumplimiento anual con barra de progreso,
 * meta, Nº de pendientes de aprobación y la semana actual.
 */
export function PdtpComplianceCard(props: PdtpComplianceCardProps) {
  const {
    year,
    closingYear,
    worksiteId,
    worksiteCount,
    pendingCount,
    target,
    percent,
    integralPercent,
    planned,
    executed,
    expectedPercent,
    variancePercent,
    lastExecutionUpdatedAt,
    month,
    week,
    versionLabels,
    emptyReason,
  } = props
  const targetPct = Math.round(target * 100)
  const value = percent === null ? 0 : Math.round(percent * 100)
  const expectedPct = expectedPercent === null ? null : Math.round(expectedPercent * 100)
  const belowTarget = percent !== null && percent < target
  const monthLabel = MONTH_LABELS[month - 1] ?? "—"

  return (
    <div>
    <Link
      href={`/prevencion/pdtp?anio=${year}`}
      data-pressable
      // Plana: la superficie, el borde y la separación con los vecinos los pone
      // el `DashboardPanel` que la contiene. Antes era una tarjeta flotante
      // (`rounded-2xl border shadow-xs`) y, dentro del panel, dibujaba un marco
      // dentro del marco.
      className={cn(
        "group block p-5 transition-colors duration-150 ease-out",
        "hover:bg-[var(--color-surface-2)]",
        "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)]",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {/* h3 como los demás bloques del panel (`ChartFrame`). */}
          <h3 className="text-eyebrow text-[var(--color-text)]">PDTP {year}</h3>
        </div>
        {/* El agregado global existe (mismo motor que la sección Prevención);
            antes esta tarjeta pedía "selecciona faena" mientras esa sección
            publicaba el porcentaje global cuatro pantallas más abajo (I-04). */}
        <span className="text-xs text-[var(--color-text-muted)]">
          {worksiteId ? "Por faena" : `Global · ${worksiteCount} faenas`}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {/* Cifra sans, como los tiles del tablero (`DASHBOARD_KPI`). */}
        <span
          className={cn(
            "font-sans text-2xl font-semibold leading-none tabular-nums tracking-tight",
            percent === null
              ? "text-[var(--color-text-faint)]"
              : belowTarget
                ? "text-[var(--color-signal-ink)]"
                : "text-[var(--color-text)]",
          )}
        >
          {percent === null ? "—" : `${value}%`}
        </span>
        <span className="text-xs text-[var(--color-text-subtle)]">avance real</span>
        {integralPercent !== null && (
          <span className="text-xs text-[var(--color-text-muted)]">· gestión {integralPercent}%</span>
        )}
      </div>

      <Progress
        className="mt-3"
        value={percent === null ? 0 : value}
        label={`Avance real ${percent === null ? "sin datos" : `${value}%`}; avance esperado ${expectedPct === null ? "sin plan" : `${expectedPct}%`}; meta anual ${targetPct}%`}
        tone={belowTarget ? "signal" : "primary"}
        // El sliver del 2%: un avance real pero diminuto no debe verse igual
        // que no haber empezado.
        minVisible={2}
        markers={[
          ...(expectedPct !== null ? [{ at: expectedPct, label: `Avance esperado ${expectedPct}%`, emphasis: true }] : []),
          { at: targetPct, label: `Meta anual ${targetPct}%` },
        ]}
      />

      <div className="mt-3 grid gap-x-3 gap-y-1 text-xs text-[var(--color-text-muted)] sm:grid-cols-2">
        <span className="min-w-0">
          {pendingCount > 0 ? (
            <>
              <span className="font-semibold text-[var(--color-signal-ink)]">{pendingCount}</span>{" "}
              por aprobar
            </>
          ) : (
            <span className="text-[var(--color-success-ink)]">Sin pendientes</span>
          )}
        </span>
        <span className="tabular-nums text-[var(--color-text-subtle)]">
          {formatQty(executed)} de {formatQty(planned)} planificado
        </span>
        {expectedPct !== null && (
          <span>
            Esperado al período: <strong className="tabular-nums text-[var(--color-text)]">{expectedPct}%</strong>
            {variancePercent !== null && (
              <span className={cn("ml-1 tabular-nums", variancePercent < 0 ? "text-[var(--color-danger-ink)]" : "text-[var(--color-success-ink)]")}>
                ({variancePercent > 0 ? "+" : ""}{variancePercent} <abbr title={DASHBOARD_GLOSSARY.pp} className="no-underline">pp</abbr>)
              </span>
            )}
          </span>
        )}
        <span className="tabular-nums">{monthLabel} · <abbr title={DASHBOARD_GLOSSARY.S} className="no-underline">S</abbr>{week} · meta {targetPct}%</span>
        {versionLabels && versionLabels.length > 1 && (
          <span className="sm:col-span-2">Incluye las versiones {versionLabels.join(" y ")} del programa</span>
        )}
        {lastExecutionUpdatedAt && (
          <span className="sm:col-span-2">Última ejecución validada: {formatDateTime(lastExecutionUpdatedAt)}</span>
        )}
      </div>
    </Link>
    {emptyReason ? (
      /* Fuera del enlace de la tarjeta: lleva su propio enlace a quien lo corrige. */
      <div className="px-5 pb-4 text-xs text-[var(--color-text-muted)]" data-testid="pdtp-empty-reason">
        <p>
          <strong className="font-semibold text-[var(--color-warning-ink)]">{emptyReason.title}.</strong>{" "}
          {emptyReason.detail}
        </p>
        {emptyReason.href && emptyReason.hrefLabel ? (
          <Link
            href={emptyReason.href}
            className="mt-1 inline-flex min-h-6 items-center font-semibold text-[var(--color-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          >
            {emptyReason.hrefLabel}
          </Link>
        ) : null}
      </div>
    ) : null}
    {closingYear ? (
      <Link
        href={`/prevencion/pdtp?anio=${closingYear}`}
        className="block px-5 pb-4 text-xs font-medium text-[var(--color-warning-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
      >
        PDTP {closingYear} · cierre pendiente
      </Link>
    ) : null}
    </div>
  )
}

export async function loadPdtpComplianceSummary(worksiteIds: string[], viewerPermissions?: readonly string[]) {
  const today = currentPdtpPeriod()
  /*
   * PREV-C03.7: el año del tablero es el operativo, no el civil. En enero,
   * con el programa nuevo todavía sin activar, sigue siendo el anterior; con
   * los dos activos es el nuevo y el anterior queda como "cierre pendiente".
   * Un año ya terminado se mide completo (diciembre, semana 4).
   */
  const { primary: year, closing: closingYear } = await getPdtpOperationalYears()
  const period = pdtpReferencePeriodForYear(year, today)
  const targetWorksiteId = worksiteIds.length === 1 ? worksiteIds[0] : undefined
  /*
   * Multi-faena usa el mismo agregado que la sección Prevención
   * (`getPdtpComplianceIndicatorsForScope`). Antes esta tarjeta anulaba el
   * porcentaje y pedía "selecciona faena" mientras esa sección publicaba el
   * global cuatro pantallas más abajo (I-04). El integral sigue siendo
   * por-faena: ese cálculo sí no tiene versión agregada.
   */
  // PREV-C05-C: el anual del año, consolidado entre versiones (una revisión
  // v+1 a mitad de año ya no deja el tablero con sólo sus meses).
  const indicators = targetWorksiteId
    ? await getPdtpYearComplianceIndicators(period.year, targetWorksiteId)
    : await getPdtpComplianceIndicatorsForScope(period.year, worksiteIds, { consolidateYear: true })
  if (!indicators) return null
  const [pending, integral] = await Promise.all([
    listPendingPdtpExecutions(worksiteIds, { year: period.year }),
    targetWorksiteId ? getPdtpIntegralCompliance(period.year, targetWorksiteId) : Promise.resolve(null),
  ])
  const planned = indicators.annual.planned
  const executed = indicators.annual.executed
  const plannedThroughCurrentMonth = indicators.monthly
    .slice(0, period.month)
    .reduce((sum, entry) => sum + entry.planned, 0)
  const expectedPercent = planned > 0 ? plannedThroughCurrentMonth / planned : null
  // PD-2 (A12): con avance acreditado no cuesta nada (devuelve null sin consultar);
  // en «—» o en 0 % dice la causa y quién la resuelve.
  const emptyReason = await loadPdtpEmptyReason({
    year: period.year,
    program: await loadPdtpProgramForYearForRequest(period.year),
    planned,
    executed,
    pendingExecutions: pending.length,
    viewerPermissions,
  })
  const variancePercent = indicators.annual.percent !== null && expectedPercent !== null
    ? Math.round((indicators.annual.percent - expectedPercent) * 10_000) / 100
    : null

  return {
    year: period.year,
    closingYear,
    worksiteId: targetWorksiteId,
    worksiteCount: worksiteIds.length,
    pendingCount: pending.length,
    target: indicators.target,
    percent: indicators.annual.percent,
    integralPercent: integral?.integral ?? null,
    planned,
    executed,
    expectedPercent,
    variancePercent,
    lastExecutionUpdatedAt: indicators.lastExecutionUpdatedAt,
    month: period.month,
    week: period.week,
    versionLabels: (indicators.versions ?? []).map((version) => `v${version.version}`),
    emptyReason,
  } satisfies PdtpComplianceCardProps
}
