"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { SummaryBar, type SummaryLinkProps, type SummaryStat } from "@/components/ui/summary-bar"
import { NEXT_THRESHOLD } from "@/lib/mantencion/status"
import type { MantUnit } from "@/lib/mantencion/types"
import { planningStateHref } from "@/lib/services/mantencion/looker/filter-hrefs"
import type { PlanningData, PlanningState } from "@/lib/services/mantencion/looker/types"
import { cn } from "@/lib/utils"

interface SummaryCell {
  key: "total" | PlanningState
  state: PlanningState | null
  stat: Omit<SummaryStat, "href" | "hint">
}

function cells(counts: PlanningData["counts"], unit: MantUnit): SummaryCell[] {
  return [
    { key: "total", state: null, stat: { key: "total", label: "Equipos controlados", value: counts.total, valueKind: "number", secondary: unit === "km" ? "por kilómetros" : "por horas" } },
    { key: "vencida", state: "vencida", stat: { key: "vencida", label: "Vencidas", value: counts.vencida, tone: "danger", secondary: "superaron la próxima" } },
    { key: "proxima", state: "proxima", stat: { key: "proxima", label: "Próximas", value: counts.proxima, tone: "signal", secondary: `dentro del ${Math.round(NEXT_THRESHOLD * 100)} % final` } },
    { key: "al_dia", state: "al_dia", stat: { key: "al_dia", label: "Al día", value: counts.al_dia, secondary: "con margen" } },
    // Más largo que lo que cabe al lado de la cifra: la tira lo pasa al `title`.
    { key: "sin_dato", state: "sin_dato", stat: { key: "sin_dato", label: "Sin próxima calculada", value: counts.sin_dato, secondary: "sin pauta, lectura o preventiva" } },
  ]
}

/**
 * La tira de cifras de Planificación. Cada una FILTRA la tabla y los gráficos por estado (`estado=`): navega con
 * `replace` y sin mover el scroll, y un segundo clic sobre la vigente la quita. «Equipos controlados» quita el
 * filtro. La vigente se marca con `aria-current`, el fondo y la palabra «filtrando» (el color no va solo). Las
 * cifras cuentan con todos los demás filtros (faena, equipo, frecuencia, fechas), no con el estado.
 */
export function PlanningSummary({ counts, unit }: { counts: PlanningData["counts"]; unit: MantUnit }) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const current = React.useMemo(() => new URLSearchParams(Array.from(searchParams.entries())), [searchParams])
  const activeState = current.get("estado")

  const items = cells(counts, unit)
  // Un `estado=` que no es de ninguna cifra no marca ninguna (tampoco «Equipos controlados»).
  const activeKey = items.find(({ state }) => (state === null ? !activeState : activeState === state))?.key ?? null
  const stats: SummaryStat[] = items.map(({ state, stat }) => ({
    ...stat,
    href: planningStateHref(pathname, current, state),
    ...(state && state === activeState ? { hint: "filtrando" } : {}),
  }))

  const renderLink = ({ href, className, children, ...rest }: SummaryLinkProps, stat: SummaryStat) => {
    const active = stat.key === activeKey
    return (
      <Link
        href={href}
        replace
        scroll={false}
        aria-current={active ? "true" : undefined}
        className={cn(className, active && "bg-[var(--color-primary-tint)]")}
        {...rest}
      >
        {children}
      </Link>
    )
  }

  return (
    <div data-planning-summary="">
      <SummaryBar board numerals="sans" stats={stats} renderLink={renderLink} />
    </div>
  )
}
