"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import {
  assessDocumentSections,
  DOCUMENT_PAGE_REF_MAX,
  PTS_DOCUMENT_TYPE_CODE,
  PTS_SECTIONS,
  sanitizeNotApplicable,
  sanitizeSectionPages,
} from "@/lib/prevention/document-sections"
import { setPtsSectionsAction } from "./actions/pts"

/**
 * «Contenido mínimo» del procedimiento de trabajo seguro (GOB-26). Mismo patrón
 * que el del Reglamento Interno: la persona declara dónde está cada ítem
 * (página o capítulo del archivo); la plataforma no guarda el contenido.
 *
 * La sección de riesgos sale de la tarjeta «Riesgos que controla». Sustancias y
 * manual del fabricante admiten «No aplica» con su motivo. Las versiones
 * nuevas no se publican con ítems obligatorios faltantes (GOB-26).
 */
export function PtsSectionsCard({ documentId, sections, pages = {}, notApplicable = {}, riskLinkCount, published, canManage }: {
  documentId: string
  sections: string[]
  pages?: Record<string, string>
  notApplicable?: Record<string, string>
  /** Riesgos declarados en la tarjeta «Riesgos que controla»: dan por presente esa sección. */
  riskLinkCount: number
  /** El documento ya tiene una versión vigente: ahí la advertencia importa. */
  published: boolean
  canManage: boolean
}) {
  const router = useRouter()
  const operation = useOperation()
  const [checked, setChecked] = React.useState<string[]>(sections)
  const [pageRefs, setPageRefs] = React.useState<Record<string, string>>(pages)
  const [reasons, setReasons] = React.useState<Record<string, string>>(notApplicable)
  const [naOn, setNaOn] = React.useState<Set<string>>(new Set(Object.keys(notApplicable)))

  const effectiveReasons = React.useMemo(
    () => sanitizeNotApplicable(PTS_SECTIONS, Object.fromEntries(Object.entries(reasons).filter(([id]) => naOn.has(id)))),
    [naOn, reasons],
  )
  const completeness = assessDocumentSections(PTS_DOCUMENT_TYPE_CODE, {
    checked,
    notApplicable: effectiveReasons,
    derived: riskLinkCount > 0 ? ["riesgos_medidas"] : [],
  })!
  const dirty = JSON.stringify([[...checked].sort(), sanitizeSectionPages(PTS_SECTIONS, pageRefs), effectiveReasons])
    !== JSON.stringify([[...sections].sort(), sanitizeSectionPages(PTS_SECTIONS, pages), sanitizeNotApplicable(PTS_SECTIONS, notApplicable)])

  function toggle(id: string, on: boolean) {
    setChecked((current) => on ? [...current, id] : current.filter((item) => item !== id))
    if (on) setNaOn((current) => { const next = new Set(current); next.delete(id); return next })
  }
  function toggleNa(id: string, on: boolean) {
    setNaOn((current) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next })
    if (on) setChecked((current) => current.filter((item) => item !== id))
  }
  function save() {
    // La persona se queda en la tarjeta: el éxito es el check del botón; sólo el error va a toast.
    operation.run(
      () => setPtsSectionsAction({ documentId, sections: checked, pages: pageRefs, notApplicable: effectiveReasons }),
      () => router.refresh(),
      (result) => toast.error(result.message ?? "No se pudo guardar el contenido."),
    )
  }

  return (
    <Card as="section" aria-labelledby="pts-sections-title" className="mb-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="pts-sections-title" className="font-semibold">Contenido mínimo del procedimiento</h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--color-text-muted)]">
            Arts. 9, 10, 13 y 15 del DS 44. Es una declaración: no verifica el texto del archivo. Indica dónde está cada ítem para poder ubicarlo al fiscalizar.
          </p>
        </div>
        <MetaBadge meta={{
          label: `Contenido mínimo declarado: ${completeness.declaredCount} de ${completeness.mandatoryCount}`,
          variant: completeness.complete ? "success" : "warning",
        }} />
      </div>

      {published && !completeness.complete && (
        <Callout tone="warning" className="mt-3" title="Publicado con contenido mínimo incompleto">
          Falta declarar: {completeness.missing.map((section) => section.title.split(":")[0]).join("; ")}.
          Las versiones nuevas no se pueden publicar sin ese contenido; esta ya estaba publicada y un procedimiento sin él es difícil de defender en una fiscalización.
        </Callout>
      )}

      <ul className="mt-4 space-y-3">
        {PTS_SECTIONS.map((section) => {
          if (section.derived) {
            const done = riskLinkCount > 0
            return (
              <li key={section.id} className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1 size-5 sm:size-4" checked={done} disabled readOnly aria-label={section.title} />
                <span>
                  <span className={done ? undefined : "text-[var(--color-text-muted)]"}>{section.title}</span>
                  <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">
                    {section.legalBasis} · {done ? "Sale de «Riesgos que controla»" : "Se completa declarando riesgos en «Riesgos que controla»"}
                  </span>
                </span>
              </li>
            )
          }
          const isChecked = checked.includes(section.id)
          const isNa = naOn.has(section.id)
          return (
            <li key={section.id}>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 size-5 sm:size-4"
                  checked={isChecked}
                  disabled={!canManage}
                  onChange={(event) => toggle(section.id, event.target.checked)}
                />
                <span>
                  <span className={isChecked || isNa ? undefined : "text-[var(--color-text-muted)]"}>{section.title}</span>
                  <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">{section.legalBasis}</span>
                </span>
              </label>
              {isChecked && (
                <div className="ml-8 mt-1">
                  <label className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                    <span>Página o capítulo del archivo</span>
                    <input
                      type="text"
                      className="h-9 w-40 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-sm text-[var(--color-text)]"
                      maxLength={DOCUMENT_PAGE_REF_MAX}
                      value={pageRefs[section.id] ?? ""}
                      disabled={!canManage}
                      placeholder="Ej.: cap. 4, p. 12"
                      onChange={(event) => setPageRefs((current) => ({ ...current, [section.id]: event.target.value }))}
                    />
                  </label>
                </div>
              )}
              {section.allowNotApplicable && !isChecked && (
                <div className="ml-8 mt-1 space-y-1">
                  <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                    <input
                      type="checkbox"
                      className="size-5 sm:size-4"
                      checked={isNa}
                      disabled={!canManage}
                      onChange={(event) => toggleNa(section.id, event.target.checked)}
                    />
                    <span>No aplica a este procedimiento</span>
                  </label>
                  {isNa && (
                    <label className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                      <span>Motivo</span>
                      <input
                        type="text"
                        className="h-9 w-full max-w-md rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-sm text-[var(--color-text)]"
                        maxLength={300}
                        value={reasons[section.id] ?? ""}
                        disabled={!canManage}
                        placeholder="Ej.: la tarea no usa sustancias peligrosas"
                        onChange={(event) => setReasons((current) => ({ ...current, [section.id]: event.target.value }))}
                      />
                    </label>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {canManage && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {/* Tras guardar, la página llega con lo nuevo y `dirty` se apaga: el botón no se atenúa mientras muestra el check. */}
          <Button type="button" className="min-h-11 sm:min-h-0" onClick={save} disabled={operation.pending || (!dirty && !operation.justSucceeded)} done={operation.justSucceeded}>Guardar contenido</Button>
        </div>
      )}
    </Card>
  )
}
