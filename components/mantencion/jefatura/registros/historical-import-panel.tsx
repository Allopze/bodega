"use client"

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { FileDropzone } from "@/components/ui/file-dropzone"
import { useOperation } from "@/lib/hooks/use-operation"
import type { HistoricalPreview, HistoricalSummary } from "@/lib/services/mantencion/historical-import"
import { commitHistoricalAction, previewHistoricalAction } from "@/app/(app)/mantencion/registros/historicos/actions"
import { SectionCard } from "../shared/section-card"
import { HistoricalOutcomeTable, doneOutcomeRows, previewOutcomeRows } from "./historical-import-outcome"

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
      <HistoricalOutcomeTable label="Resultado de la importación" rows={doneOutcomeRows(stage.summary)} />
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
        <SectionCard title="2. Revisa y confirma" description={`${stage.file.name} · ${stage.preview.summary.total} respuestas · todavía no se ha guardado nada.`}>
          <HistoricalOutcomeTable label="Qué pasará con cada caso" rows={previewOutcomeRows(stage.preview)} />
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
