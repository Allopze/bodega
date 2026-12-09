"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Progress } from "@/components/ui/progress"
import { WorksiteSelect } from "@/components/ui/worksite-select"
import type { IngestUploadResult } from "@/lib/services/prevention-inspections/paper-intake-types"
import {
  ACCEPT_ATTRIBUTE,
  EMPTY_TOTALS,
  MAX_UPLOAD_MB,
  addUploadFailure,
  addUploadResult,
  isCleanUpload,
  reviewHref,
  uploadFileProblem,
  uploadSummary,
  type UploadTotals,
} from "../_lib/queue"

const UPLOAD_URL = "/api/prevencion/inspecciones/intake"

type Phase = "choose" | "uploading" | "done"

/** Sube un archivo y devuelve su resultado, o el motivo legible del fallo. */
async function uploadOne(file: File, worksiteId: string, paperDate: string): Promise<{ result: IngestUploadResult } | { error: string }> {
  const body = new FormData()
  body.append("files", file)
  body.append("worksiteId", worksiteId)
  if (paperDate) body.append("paperDate", paperDate)
  try {
    const response = await fetch(UPLOAD_URL, { method: "POST", body })
    const payload = await response.json().catch(() => null)
    if (!response.ok) return { error: (payload as { error?: string } | null)?.error ?? "No se pudo subir el archivo." }
    return { result: payload as IngestUploadResult }
  } catch {
    return { error: "Sin conexión: no se pudo subir el archivo. Revisa la señal e inténtalo de nuevo." }
  }
}

/**
 * Subir el PDF de CamScanner (o fotos) del día. Cada archivo se sube por separado para mostrar el avance
 * y para que uno que falla no tumbe a los demás. Una subida limpia lleva directo a revisar la primera
 * página nueva; si hubo duplicadas o errores, el resultado queda a la vista antes de seguir.
 */
export function UploadDialog({ open, onOpenChange, worksites }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  worksites: { id: string; name: string }[]
}) {
  const router = useRouter()
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [files, setFiles] = React.useState<File[]>([])
  const [worksiteId, setWorksiteId] = React.useState("")
  const [paperDate, setPaperDate] = React.useState("")
  const [phase, setPhase] = React.useState<Phase>("choose")
  const [progress, setProgress] = React.useState({ done: 0, total: 0 })
  const [totals, setTotals] = React.useState<UploadTotals>(EMPTY_TOTALS)
  const [error, setError] = React.useState("")

  const effectiveWorksite = worksites.length === 1 ? (worksites[0]?.id ?? "") : worksiteId
  const problems = files.map((file) => uploadFileProblem(file)).filter((problem): problem is string => problem !== null)

  function reset() {
    setFiles([])
    setPaperDate("")
    setPhase("choose")
    setProgress({ done: 0, total: 0 })
    setTotals(EMPTY_TOTALS)
    setError("")
  }

  function close(next: boolean) {
    if (phase === "uploading") return
    onOpenChange(next)
    if (!next) {
      if (phase === "done") router.refresh()
      reset()
    }
  }

  async function start() {
    if (files.length === 0) return setError("Elige al menos un archivo.")
    if (problems.length > 0) return setError(problems[0] ?? "Revisa los archivos elegidos.")
    if (!effectiveWorksite) return setError("Elige la faena de los reportes.")
    setError("")
    setPhase("uploading")
    setProgress({ done: 0, total: files.length })
    let acc = EMPTY_TOTALS
    for (const [index, file] of files.entries()) {
      const outcome = await uploadOne(file, effectiveWorksite, paperDate)
      acc = "result" in outcome ? addUploadResult(acc, file.name, outcome.result) : addUploadFailure(acc, file.name, outcome.error)
      setProgress({ done: index + 1, total: files.length })
      setTotals(acc)
    }
    setPhase("done")
    const first = acc.created[0]
    if (first && isCleanUpload(acc)) {
      onOpenChange(false)
      reset()
      router.push(reviewHref(first.id))
    }
  }

  const firstCreated = totals.created[0]

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Subir reportes de turno</DialogTitle>
          <DialogDescription>
            El PDF de CamScanner con los reportes en papel del día, o sus fotos. Cada página queda pendiente de revisión.
          </DialogDescription>
        </DialogHeader>

        {phase === "choose" && (
          <div className="space-y-4">
            <div>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept={ACCEPT_ATTRIBUTE}
                aria-label="Archivos de los reportes"
                className="sr-only"
                onChange={(event) => {
                  setFiles(Array.from(event.target.files ?? []))
                  setError("")
                  event.target.value = ""
                }}
              />
              <Button type="button" variant="secondary" onClick={() => inputRef.current?.click()}>
                {files.length > 0 ? "Cambiar archivos" : "Elegir archivos"}
              </Button>
              <p className="mt-1.5 text-xs text-[var(--color-text-subtle)]">PDF, JPG o PNG. Máximo {MAX_UPLOAD_MB} MB por archivo.</p>
              {files.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-sm" aria-label="Archivos elegidos">
                  {files.map((file) => <li key={`${file.name}-${file.size}`} className="truncate">{file.name}</li>)}
                </ul>
              )}
            </div>
            {worksites.length > 1 && (
              <Field label="Faena" required>
                <WorksiteSelect worksites={worksites} value={worksiteId} onChange={setWorksiteId} includeAll={false} placeholder="Elige la faena" aria-label="Faena de los reportes" />
              </Field>
            )}
            {worksites.length === 0 && <Callout tone="danger">No tienes una faena asignada para cargar reportes.</Callout>}
            <Field label="Fecha de los reportes (opcional)" helper="En blanco se toma la fecha del nombre del archivo y, si no trae una, la de hoy. Después se puede corregir página por página.">
              <DatePicker value={paperDate} onChange={setPaperDate} ariaLabel="Fecha de los reportes" />
            </Field>
            {(error || problems.length > 0) && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{error || problems[0]}</p>}
          </div>
        )}

        {phase === "uploading" && (
          <div role="status" aria-live="polite" className="space-y-2 py-2">
            <p className="text-sm font-medium">Subiendo {progress.done + 1 > progress.total ? progress.total : progress.done + 1} de {progress.total}…</p>
            <Progress value={progress.done} max={progress.total} label="Avance de la subida" />
            <p className="text-xs text-[var(--color-text-subtle)]">Se separan las páginas y se leen en el servidor. No cierres esta ventana.</p>
          </div>
        )}

        {phase === "done" && (
          <div className="space-y-3" role="status" aria-live="polite">
            <p className="text-sm font-medium">{uploadSummary(totals)}</p>
            {totals.duplicates > 0 && <Callout tone="info">Las duplicadas ya estaban cargadas y no se agregaron de nuevo.</Callout>}
            {totals.failed.length > 0 && (
              <Callout tone="danger" role="alert" title="No se pudieron cargar">
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {totals.failed.map((item, index) => (
                    <li key={`${item.file}-${index}`}>{item.file}{item.pageNumber ? ` (pág. ${item.pageNumber})` : ""}: {item.reason}</li>
                  ))}
                </ul>
              </Callout>
            )}
          </div>
        )}

        <DialogFooter>
          {phase === "choose" && (
            <>
              <Button type="button" variant="secondary" onClick={() => close(false)}>Cancelar</Button>
              <Button type="button" variant="primary" disabled={worksites.length === 0} onClick={() => void start()}>Subir</Button>
            </>
          )}
          {phase === "done" && (
            <>
              <Button type="button" variant="secondary" onClick={() => close(false)}>Cerrar</Button>
              {firstCreated && (
                <Button type="button" variant="primary" onClick={() => { onOpenChange(false); reset(); router.push(reviewHref(firstCreated.id)) }}>
                  Revisar la primera página
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
