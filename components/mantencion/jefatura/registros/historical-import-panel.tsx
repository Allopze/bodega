"use client"

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { FileDropzone } from "@/components/ui/file-dropzone"
import { useOperation } from "@/lib/hooks/use-operation"
import { cutoverNotice } from "@/lib/mantencion/forms-cutover"
import type { HistoricalPreview, HistoricalSummary } from "@/lib/services/mantencion/historical-import"
import { commitHistoricalAction, previewHistoricalAction } from "@/app/(app)/mantencion/registros/historicos/actions"
import { SectionCard } from "../shared/section-card"

type Stage = { name: "choose" } | { name: "preview"; file: File; preview: HistoricalPreview } | { name: "done"; summary: HistoricalSummary }

const subscribeHydration = () => () => {}
const clientHydrated = () => true
const serverNotHydrated = () => false

export function HistoricalImportPanel() {
  const [stage, setStage] = React.useState<Stage>({ name: "choose" })
  const hydrated = React.useSyncExternalStore(subscribeHydration, clientHydrated, serverNotHydrated)
  const read = useOperation()
  // Modo mensaje: un fallo se queda bajo el botón para que la persona lo lea antes de reintentar (UI-HIS-5).
  const commit = useOperation()

  function start(file: File) {
    const body = new FormData(); body.set("file", file)
    read.run(async () => {
      const result = await previewHistoricalAction(body)
      return { ok: result.ok, message: result.message, data: result.ok ? { preview: result.data } : undefined }
    }, (result) => { if (result.data?.preview) setStage({ name: "preview", file, preview: result.data.preview as HistoricalPreview }) })
  }
  function confirm(file: File) {
    const body = new FormData(); body.set("file", file)
    commit.run(async () => {
      const result = await commitHistoricalAction(body)
      return { ok: result.ok, message: result.message, data: result.ok ? { summary: result.data } : undefined }
    }, (result) => { if (result.data?.summary) setStage({ name: "done", summary: result.data.summary as HistoricalSummary }) })
  }
  if (stage.name === "done") return (
    <SectionCard title="Importación terminada">
      <p className="text-sm">{stage.summary.created} trabajos guardados · {stage.summary.relinked} completados con equipo o faena · {stage.summary.unchanged} sin cambios.</p>
      <p className="mt-2 text-sm text-[var(--color-text-muted)]">
        {stage.summary.unmatched + stage.summary.conflicts} trabajos tienen el equipo sin identificar y {stage.summary.unresolvedWorksites} tienen la faena sin identificar.
      </p>
      {stage.summary.differing > 0 && (
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">{stage.summary.differing} ya estaban cargadas con contenido distinto (se conservó lo cargado).</p>
      )}
      {stage.summary.possibleDuplicates > 0 && (
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">{stage.summary.possibleDuplicates} se guardaron como posibles duplicados: revísalas en el historial.</p>
      )}
      {stage.summary.completed > 0 && (
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">{stage.summary.completed} ya cargadas recibieron horas, tipo de acción o prueba donde estaban vacíos.</p>
      )}
      {stage.summary.skipped > 0 && (
        <p className="mt-2 text-sm text-[var(--color-warning-ink)]">{stage.summary.skipped} filas se omitieron (sin fecha de envío o correo, o repetidas en la planilla); no se guardaron.</p>
      )}
      {stage.summary.readWarnings > 0 && (
        <p className="mt-2 text-sm text-[var(--color-warning-ink)]">{stage.summary.readWarnings} filas tienen un dato que no se entendió (horas): quedó vacío y se informa.</p>
      )}
      {stage.summary.afterCutover > 0 && <p className="mt-2 text-sm text-[var(--color-warning-ink)]">{cutoverNotice(stage.summary.afterCutover)}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild><Link href="/mantencion/registros/historicos?vista=formularios">Ver las respuestas de formularios</Link></Button>
        <Button variant="secondary" onClick={() => setStage({ name: "choose" })}>Revisar otra planilla</Button>
      </div>
    </SectionCard>
  )
  return (
    <div className="flex flex-col gap-5">
      <SectionCard title="1. Elige la exportación de Google Forms" description="Usa el Excel de respuestas del formulario de mantención, hasta el corte de los formularios. Lo ya cargado no se sobrescribe.">
        <FileDropzone
          id="historical-import-file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          acceptLabel="Planilla Excel (.xlsx)"
          description="Formato .xlsx, hasta 5 MB y 10.000 respuestas."
          disabled={!hydrated || read.pending}
          onFileSelect={start}
        />
        <div aria-live="polite" className="mt-3 text-sm">
          {read.pending && <p>Revisando la planilla…</p>}
          {read.message && read.messageTone === "error" && <Callout tone="danger" role="alert">{read.message}</Callout>}
        </div>
      </SectionCard>
      {stage.name === "preview" && (
        <SectionCard title="2. Revisa y confirma" description={`${stage.file.name} · todavía no se ha guardado nada.`}>
          <p className="text-sm">
            {stage.preview.summary.total} respuestas · {stage.preview.summary.created} nuevas · {stage.preview.summary.unchanged} ya importadas · {stage.preview.summary.relinked} por completar.
          </p>
          <p className="mt-2 text-sm">
            {stage.preview.summary.linked} con equipo identificado · {stage.preview.summary.unmatched} sin coincidencia · {stage.preview.summary.conflicts} con datos de equipo dudosos · {stage.preview.summary.unresolvedWorksites} con faena sin identificar.
          </p>
          {stage.preview.summary.differing > 0 && (
            <Callout tone="info" className="mt-3" title="Ya cargadas con contenido distinto">
              {stage.preview.summary.differing} ya estaban cargadas con contenido distinto (se conservó lo cargado). No se sobrescriben; sólo se completan el equipo o la faena si faltaban.
            </Callout>
          )}
          {stage.preview.summary.possibleDuplicates > 0 && (
            <Callout tone="warning" className="mt-3" title="Posibles duplicados">
              {stage.preview.summary.possibleDuplicates} respuestas entrarán como nuevas, pero pueden estar repetidas.
              <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs">
                {stage.preview.duplicates.map((row) => (
                  <li key={`${row.sheet}-${row.rowNumber}`}>Fila {row.rowNumber} de «{row.sheet}»: {row.message}</li>
                ))}
              </ul>
            </Callout>
          )}
          {stage.preview.summary.afterCutover > 0 && (
            <Callout tone="warning" className="mt-3" title="Posteriores al corte de formularios">
              {cutoverNotice(stage.preview.summary.afterCutover)}
            </Callout>
          )}
          {stage.preview.summary.skipped > 0 && (
            <Callout tone="warning" className="mt-3" title="Filas que no se importarán">
              {stage.preview.summary.skipped} filas se omitirán (sin fecha de envío o correo, o repetidas en la planilla). No se guardan.
              <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs">
                {stage.preview.skipped.map((row) => (
                  <li key={`${row.sheet}-${row.rowNumber}`}>Fila {row.rowNumber} de «{row.sheet}»: {row.reason}</li>
                ))}
              </ul>
              {stage.preview.summary.skipped > stage.preview.skipped.length && (
                <p className="mt-2 text-xs">Se muestran {stage.preview.skipped.length} de {stage.preview.summary.skipped}.</p>
              )}
            </Callout>
          )}
          {stage.preview.summary.readWarnings > 0 && (
            <Callout tone="warning" className="mt-3" title="Datos que no se entendieron">
              {stage.preview.summary.readWarnings} filas tienen un dato que no se entendió (horas). Se guardan sin ese dato, que queda vacío.
              <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs">
                {stage.preview.readWarnings.map((warning) => (
                  <li key={`${warning.sheet}-${warning.rowNumber}`}>Fila {warning.rowNumber} de «{warning.sheet}»: {warning.message}</li>
                ))}
              </ul>
              {stage.preview.summary.readWarnings > stage.preview.readWarnings.length && (
                <p className="mt-2 text-xs">Se muestran {stage.preview.readWarnings.length} de {stage.preview.summary.readWarnings}.</p>
              )}
            </Callout>
          )}
          {stage.preview.pending.length > 0 && (
            <Callout tone="warning" className="mt-3" title="Equipo o faena sin identificar">
              Se guardarán con sus datos originales y podrás identificarlos después, desde cada trabajo.
            </Callout>
          )}
          {stage.preview.pending.length > 0 && (
            <div className="mt-3 max-h-64 overflow-auto">
              <ul className="space-y-1 text-xs">
                {stage.preview.pending.map((row) => (
                  <li key={`${row.sheet}-${row.rowNumber}`}>
                    Fila {row.rowNumber} de «{row.sheet}» ({row.equipment || "sin equipo"} · {row.worksite || "sin faena"}): {row.issue}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-[var(--color-text-muted)]">Se muestran hasta 50 filas por completar.</p>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => confirm(stage.file)} loading={commit.pending} disabled={!stage.preview.summary.created && !stage.preview.summary.relinked}>Importar respuestas de formularios</Button>
            <Button variant="secondary" onClick={() => setStage({ name: "choose" })} disabled={commit.pending}>Elegir otro archivo</Button>
          </div>
          {commit.message && commit.messageTone === "error" && <Callout tone="danger" role="alert" className="mt-3">{commit.message}</Callout>}
        </SectionCard>
      )}
    </div>
  )
}
