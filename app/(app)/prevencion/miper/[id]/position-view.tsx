"use client"

import { useMemo } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { CaretDown } from "@phosphor-icons/react"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Combobox } from "@/components/ui/combobox"
import { EmptyState } from "@/components/ui/empty-state"
import { Field } from "@/components/ui/field"
import { RiskClassificationBadge } from "@/components/prevention/risk-classification-badge"
import { normalizeCoverageName } from "@/lib/prevention/miper/coverage"
import type { MiperEntrySnapshot } from "@/lib/prevention/miper/snapshot"
import { hrefToEntry } from "@/lib/prevention/miper/workspace-url"
import { useOperation } from "@/lib/hooks/use-operation"
import type { MiperPositionRow, MiperPositionsView } from "@/lib/services/miper/positions"
import { countOf } from "@/lib/utils"
import { mapRiskPositionAction } from "./position-actions"
import { WorkspaceLink } from "./workspace-nav"

type Group = { key: string; name: string; entries: MiperEntrySnapshot[] }

/** Los riesgos agrupados por el puesto de la fila; las filas sin puesto van al final. */
function groupByPosition(rows: readonly MiperEntrySnapshot[]): Group[] {
  const groups = new Map<string, Group>()
  for (const row of rows) {
    const key = normalizeCoverageName(row.position) || "__sin_puesto"
    const group = groups.get(key)
    if (group) group.entries.push(row)
    else groups.set(key, { key, name: row.position?.trim() || "Sin puesto", entries: [row] })
  }
  return [...groups.values()].sort((a, b) => (a.key === "__sin_puesto" ? 1 : b.key === "__sin_puesto" ? -1 : a.name.localeCompare(b.name, "es")))
}

/**
 * Tercera presentación de la matriz, «Por puesto» (RIE-02): el puesto es la
 * unidad mínima del art. 7 DS 44. Cada puesto muestra sus riesgos, el cargo de la
 * nómina al que corresponde y cuántas personas activas tiene; quien edita puede
 * asociarlo a otro cargo. Abajo, los cargos de la nómina que ningún puesto cubre
 * («Sin evaluar»), la misma lista que la fila (a) de la cobertura.
 *
 * El diccionario de puestos es de la faena: asociar un puesto vale para todas
 * sus MIPER. Un puesto apunta a un solo cargo.
 */
export function PositionView({ matrixId, rows, positions, editable, printable = false }: {
  matrixId: string
  rows: readonly MiperEntrySnapshot[]
  positions: MiperPositionsView
  editable: boolean
  /** RIE-08: la MIPER tiene una versión sellada, así que hay un impreso por puesto que ofrecer. */
  printable?: boolean
}) {
  const pathname = usePathname()
  const params = useSearchParams()
  const operation = useOperation({ feedback: "toast" })
  const groups = useMemo(() => groupByPosition(rows), [rows])
  const byKey = useMemo(() => new Map(positions.positions.map((position) => [normalizeCoverageName(position.name), position])), [positions.positions])
  const options = useMemo(() => positions.options.map((option) => ({ value: option.id, label: option.name })), [positions.options])
  const uncovered = positions.roster.filter((entry) => !entry.covered)

  if (groups.length === 0) {
    return <EmptyState title="Esta MIPER todavía no tiene riesgos" description="Cuando agregues tareas, aquí verás los riesgos de cada puesto y su cargo en la nómina." />
  }
  const map = (position: MiperPositionRow, workerPositionId: string) =>
    operation.run(() => mapRiskPositionAction({ matrixId, riskPositionId: position.riskPositionId, workerPositionId: workerPositionId || null }))

  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {groups.map((group) => {
          const position = byKey.get(group.key)
          const headingId = `miper-puesto-${group.key.replace(/[^a-z0-9]+/g, "-")}`
          return (
            <li key={group.key}>
              <Card as="section" aria-labelledby={headingId} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0">
                    <h3 id={headingId} className="break-words text-sm font-semibold">{group.name}</h3>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {countOf(group.entries.length, "riesgo")}
                      {position?.workerPositionName ? ` · ${position.workerPositionName}: ${countOf(position.headcount, "persona activa", "personas activas")}` : ""}
                    </p>
                  </div>
                  {position && (editable ? (
                    <div className="w-full min-w-0 sm:w-72">
                      <Field label="Cargo de la nómina" htmlFor={`${headingId}-cargo`}
                        helper={position.mappedBy === "nombre" ? "Coincide por nombre. Elige otro para cambiarlo." : "Vale para todas las MIPER de la faena."}>
                        <Combobox id={`${headingId}-cargo`} options={options} value={position.workerPositionId ?? ""} disabled={operation.pending}
                          placeholder="Buscar un cargo…" clearLabel={position.mappedBy === "manual" ? "Quitar la asociación" : undefined}
                          onChange={(value) => map(position, value)} />
                      </Field>
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {position.workerPositionName ? `Cargo de la nómina: ${position.workerPositionName}${position.mappedBy === "nombre" ? " (por nombre)" : ""}` : "Sin cargo de la nómina asociado"}
                    </p>
                  ))}
                </div>
                {printable && group.key !== "__sin_puesto" && (
                  <a href={`/prevencion/miper/${matrixId}/puesto/${encodeURIComponent(group.key)}`} target="_blank" rel="noopener noreferrer"
                    className="mt-2 inline-flex min-h-11 items-center text-xs font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0">
                    Imprimir información del puesto
                  </a>
                )}
                <details className="group mt-2">
                  <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 text-xs font-medium text-[var(--color-primary-ink)] sm:min-h-0">
                    Ver los riesgos <CaretDown size={12} aria-hidden className="transition-transform group-open:rotate-180" />
                  </summary>
                  <ul className="mt-2 space-y-1">
                    {group.entries.map((entry) => (
                      <li key={entry.id}>
                        <WorkspaceLink href={hrefToEntry(pathname, params, entry.id)}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm hover:bg-[var(--color-surface-2)]">
                          <span className="min-w-0 break-words">
                            <span className="font-medium">Riesgo #{entry.rowNumber}: {entry.hazard ?? "Sin peligro"}</span>
                            <span className="block text-xs text-[var(--color-text-subtle)]">{[entry.activity, entry.task].filter(Boolean).join(" · ")}</span>
                          </span>
                          <RiskClassificationBadge classification={entry.classification} size="sm" />
                        </WorkspaceLink>
                      </li>
                    ))}
                  </ul>
                </details>
              </Card>
            </li>
          )
        })}
      </ul>
      <Card as="section" aria-labelledby="miper-puestos-sin-evaluar" className="p-4">
        <h3 id="miper-puestos-sin-evaluar" className="text-sm font-semibold">Cargos de la nómina sin evaluar</h3>
        {uncovered.length === 0
          ? <p className="mt-2 text-sm text-[var(--color-text-muted)]">Todos los cargos con personas activas tienen riesgos en esta MIPER.</p>
          : (
            <ul className="mt-2 space-y-1">
              {uncovered.map((entry) => (
                <li key={entry.workerPositionId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>{entry.name} <span className="text-xs text-[var(--color-text-muted)]">· {countOf(entry.headcount, "persona activa", "personas activas")}</span></span>
                  <Badge variant="signal">Sin evaluar</Badge>
                </li>
              ))}
            </ul>
          )}
      </Card>
    </div>
  )
}
