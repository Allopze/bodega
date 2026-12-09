"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { RiskClassificationBadge } from "@/components/prevention/risk-classification-badge"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useOperation } from "@/lib/hooks/use-operation"
import { RISK_CLASSIFICATIONS, type RiskClassification } from "@/lib/prevention/miper/methodology"
import { cn } from "@/lib/utils"
import type { LinkableRisk, PtsRiskLinkRow, PtsRiskStatus } from "@/lib/services/prevention-documents/pts-risks"
import { addPtsRisksAction, removePtsRiskAction } from "./actions/pts"

function asClassification(value: string | null): RiskClassification | null {
  return value && (RISK_CLASSIFICATIONS as readonly string[]).includes(value) ? (value as RiskClassification) : null
}

function riskText(row: { risk: string | null; hazard: string | null }): string {
  return row.risk?.trim() || row.hazard?.trim() || "Riesgo sin descripción"
}

/**
 * «Riesgos que controla» (GOB-25): los riesgos de la MIPER vigente que este
 * procedimiento de trabajo seguro recoge (arts. 7, 9 y 10 DS 44). Con al menos
 * uno, un PTS publicado acredita la N°43 del programa; sin ninguno se publica
 * igual pero no acredita.
 */
export function PtsRisksCard({ documentId, status, links, linkable, canManage, corporate }: {
  documentId: string
  status: Pick<PtsRiskStatus, "linkCount" | "published" | "accredits" | "warnsNoAccreditation">
  links: PtsRiskLinkRow[]
  linkable: LinkableRisk[]
  canManage: boolean
  /** Documento sin faena: ofrece los riesgos de todas las faenas del alcance. */
  corporate: boolean
}) {
  const router = useRouter()
  const operation = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  const [query, setQuery] = React.useState("")
  const [picked, setPicked] = React.useState<Set<string>>(new Set())

  const linkedIds = React.useMemo(() => new Set(links.map((link) => link.riskEntryId)), [links])
  const groups = React.useMemo(() => {
    const needle = query.trim().toLowerCase()
    const byGroup = new Map<string, { label: string; rows: LinkableRisk[] }>()
    for (const row of linkable) {
      if (linkedIds.has(row.riskEntryId)) continue
      const haystack = `${riskText(row)} ${row.hazard ?? ""} ${row.positionName ?? ""} ${row.taskName ?? ""}`.toLowerCase()
      if (needle && !haystack.includes(needle)) continue
      const place = [row.positionName, row.taskName].filter(Boolean).join(" · ") || "Sin puesto ni tarea"
      const label = corporate ? `${row.worksiteName} · ${place}` : place
      const group = byGroup.get(label) ?? { label, rows: [] }
      group.rows.push(row)
      byGroup.set(label, group)
    }
    return [...byGroup.values()]
  }, [corporate, linkable, linkedIds, query])

  const toggle = (id: string, on: boolean) => setPicked((current) => {
    const next = new Set(current)
    if (on) next.add(id); else next.delete(id)
    return next
  })

  return (
    <Card as="section" aria-labelledby="pts-risks-title" className="mb-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="pts-risks-title" className="font-semibold">Riesgos que controla</h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--color-text-muted)]">
            Declara qué riesgos de la MIPER vigente recoge este procedimiento, con sus controles en orden jerárquico (arts. 7, 9 y 10 del DS 44).
            Es una declaración: no verifica el texto del archivo.
          </p>
        </div>
        <MetaBadge meta={{
          label: status.linkCount === 0 ? "Ningún riesgo declarado" : status.linkCount === 1 ? "1 riesgo declarado" : `${status.linkCount} riesgos declarados`,
          variant: status.linkCount > 0 ? "success" : "warning",
        }} />
      </div>

      {status.warnsNoAccreditation && (
        <Callout tone="warning" className="mt-3" title="No acredita la N°43: declara los riesgos que controla">
          Este procedimiento está publicado, pero la actividad N°43 del programa sólo se acredita con un procedimiento que declare al menos un riesgo de la MIPER.
          Al declarar el primero se acredita en ese momento.
        </Callout>
      )}
      {status.accredits && (
        <p className="mt-3 text-sm text-[var(--color-success-ink)]">Acredita la actividad N°43 del programa.</p>
      )}

      {links.length > 0 ? (
        <ul className="mt-4 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
          {links.map((link) => (
            <li key={link.linkId} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-[var(--color-text)]">{riskText(link)}</p>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  {[link.worksiteName, link.positionName, link.taskName].filter(Boolean).join(" · ")}
                  {!link.matrixPublished ? " · de una MIPER que ya no está vigente" : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <RiskClassificationBadge classification={asClassification(link.classification)} size="sm" />
                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-11 sm:min-h-0"
                    disabled={operation.pending}
                    aria-label={`Quitar el riesgo: ${riskText(link)}`}
                    onClick={() => operation.run(() => removePtsRiskAction({ documentId, riskEntryId: link.riskEntryId }))}
                  >
                    Quitar
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {canManage && (
        <div className="mt-4 space-y-3">
          {linkable.length === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">
              {corporate ? "Ninguna faena de tu alcance tiene una MIPER vigente." : "La faena de este documento no tiene una MIPER vigente."}
              {" "}Publica la MIPER para poder declarar sus riesgos aquí.
            </p>
          ) : (
            <>
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar por riesgo, peligro, puesto o tarea"
                aria-label="Buscar riesgos de la MIPER"
                className="max-w-md"
              />
              {groups.length === 0 ? (
                <p className="text-sm text-[var(--color-text-muted)]">
                  {query.trim() ? "Ningún riesgo coincide con la búsqueda." : "Ya declaraste todos los riesgos de la MIPER vigente."}
                </p>
              ) : (
                <div className="max-h-96 space-y-3 overflow-y-auto rounded-[var(--radius)] border border-[var(--color-border)] p-3">
                  {groups.map((group) => (
                    <fieldset key={group.label}>
                      <legend className="text-xs font-medium text-[var(--color-text-muted)]">{group.label}</legend>
                      <ul className="mt-1 space-y-1">
                        {group.rows.map((row) => (
                          <li key={row.riskEntryId}>
                            <label className={cn("flex min-h-11 items-start gap-3 text-sm sm:min-h-0")}>
                              <input
                                type="checkbox"
                                className="mt-1 size-5 sm:size-4"
                                checked={picked.has(row.riskEntryId)}
                                onChange={(event) => toggle(row.riskEntryId, event.target.checked)}
                              />
                              <span className="min-w-0 flex-1">{riskText(row)}</span>
                              <RiskClassificationBadge classification={asClassification(row.classification)} size="sm" />
                            </label>
                          </li>
                        ))}
                      </ul>
                    </fieldset>
                  ))}
                </div>
              )}
              <Button
                type="button"
                className="min-h-11 sm:min-h-0"
                disabled={operation.pending || picked.size === 0}
                loading={operation.pending}
                onClick={() => operation.run(
                  () => addPtsRisksAction({ documentId, riskEntryIds: [...picked] }),
                  () => setPicked(new Set()),
                )}
              >
                {picked.size > 1 ? `Agregar ${picked.size} riesgos` : "Agregar riesgo"}
              </Button>
            </>
          )}
        </div>
      )}
    </Card>
  )
}
