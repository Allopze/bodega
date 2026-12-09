"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { useOperation } from "@/lib/hooks/use-operation"
import { assessRiohsCompleteness, RIOHS_PAGE_REF_MAX, RIOHS_SECTIONS, sanitizeRiohsPages } from "@/lib/prevention/riohs"
import { setRiohsSectionsAction } from "../actions/riohs"
import { assignSstDocumentToWorkforceAction } from "../actions/distribution"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Card } from "@/components/ui/card"

/**
 * Contenido mínimo del Reglamento Interno (DS 44 art. 58, más arts. 59 a 61).
 *
 * Es la llave del gate de publicación: `publishDocumentVersion` rechaza un
 * RIOHS al que le falte cualquier capítulo obligatorio, así que sin esta
 * pantalla el documento no se podría publicar nunca.
 */
export function RiohsChecklist({ documentId, currentVersionId, sections, pages = {}, canManage, canDistribute }: {
  documentId: string
  /** Sólo la versión vigente se puede distribuir. */
  currentVersionId: string | null
  sections: string[]
  /** Página o capítulo del archivo donde está cada ítem. */
  pages?: Record<string, string>
  canManage: boolean
  canDistribute: boolean
}) {
  const router = useRouter()
  const operation = useOperation()
  const distribution = useOperation()
  const [checked, setChecked] = React.useState<string[]>(sections)
  const [pageRefs, setPageRefs] = React.useState<Record<string, string>>(pages)
  const completeness = assessRiohsCompleteness(checked)
  const pagesChanged = JSON.stringify(sanitizeRiohsPages(pageRefs)) !== JSON.stringify(sanitizeRiohsPages(pages))
  const dirty = checked.length !== sections.length || checked.some((id) => !sections.includes(id)) || pagesChanged
  function toggle(id: string, on: boolean) {
    setChecked((current) => on ? [...current, id] : current.filter((item) => item !== id))
  }
  function save() {
    operation.run(() => setRiohsSectionsAction({ documentId, sections: checked, pages: pageRefs }), () => router.refresh())
  }
  return (
    <Card as="section" className="mb-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Contenido mínimo del Reglamento Interno</h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            DS 44 arts. 58 a 61 y art. 154 del Código del Trabajo. Es una declaración: no verifica el texto del archivo. Indique dónde está cada ítem para que se pueda ubicar al fiscalizar. No se puede publicar una versión a la que le falte un capítulo obligatorio.
          </p>
        </div>
        <MetaBadge meta={{ label: `Contenido mínimo declarado: ${completeness.declaredCount} de ${completeness.mandatoryCount}`, variant: completeness.complete ? "success" : "warning" }} />
      </div>

      {!completeness.complete && (
        <p role="status" className="mt-3 rounded-lg border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] p-3 text-sm">
          Faltan {completeness.missing.length} capítulo(s) obligatorio(s) para poder publicar.
        </p>
      )}

      <ul className="mt-4 space-y-2">
        {RIOHS_SECTIONS.map((section) => {
          const isChecked = checked.includes(section.id)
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
                  <span className={isChecked ? undefined : "text-[var(--color-text-muted)]"}>{section.title}</span>
                  <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">
                    {section.legalBasis}{section.mandatory ? "" : " · Recomendado: no bloquea la publicación"}
                  </span>
                </span>
              </label>
              {(isChecked || pageRefs[section.id]) && (
                <div className="ml-8 mt-1">
                  <label className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                    <span>Página o capítulo del archivo</span>
                    <input
                      type="text"
                      className="h-9 w-40 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-sm text-[var(--color-text)]"
                      maxLength={RIOHS_PAGE_REF_MAX}
                      value={pageRefs[section.id] ?? ""}
                      disabled={!canManage}
                      placeholder="Ej.: cap. 4, p. 12"
                      onChange={(event) => setPageRefs((current) => ({ ...current, [section.id]: event.target.value }))}
                    />
                  </label>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {canManage && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="button" onClick={save} disabled={operation.pending || !dirty}>Guardar contenido</Button>
          <OperationMessage operation={operation} />
        </div>
      )}

      {canDistribute && currentVersionId && (
        <div className="mt-4 border-t border-[var(--color-border)] pt-4">
          <p className="text-sm">
            El DS 44 art. 56 exige entregar el reglamento a <strong>todas</strong> las personas
            trabajadoras. La asignación masiva alcanza a la dotación activa de la faena del
            documento y omite a quien ya lo tiene.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              disabled={distribution.pending}
              onClick={() => distribution.run(
                () => assignSstDocumentToWorkforceAction({
                  documentId,
                  versionId: currentVersionId,
                  assignmentReason: "Entrega del Reglamento Interno de Higiene y Seguridad (DS 44 art. 56).",
                }),
                () => router.refresh(),
              )}
            >
              Asignar a toda la dotación
            </Button>
            <OperationMessage operation={distribution} />
          </div>
        </div>
      )}
    </Card>
  )
}
