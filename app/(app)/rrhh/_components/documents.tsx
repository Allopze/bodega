"use client"

import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { RowActions } from "@/components/ui/row-actions"
import { SubmitButton } from "@/components/ui/submit-button"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { HR_DOCUMENT_KIND_LABELS } from "@/lib/hr/catalog"
import { HR_FILE_ACCEPT, hrFileProblem } from "@/lib/hr/document-file"
import type { HrDocumentView } from "@/lib/services/hr/documents"
import { toast } from "@/lib/toast"
import { formatDate } from "@/lib/utils"
import { uploadDocumentAction, voidDocumentAction } from "../actions"

interface UploadTarget {
  workerId: string
  /** Vacaciones aprobadas que no tienen su comprobante. */
  vacations: Array<{ absenceId: string; period: string }>
}

export function WorkerDocuments({ workerId, vacations, documents }: UploadTarget & { documents: HrDocumentView[] }) {
  const [uploading, setUploading] = React.useState(false)
  const [voiding, setVoiding] = React.useState<HrDocumentView | null>(null)
  const closeUpload = React.useCallback(() => setUploading(false), [])
  const op = useOperation({ feedback: "toast" })

  return (
    <>
      {documents.length === 0 ? (
        <p className="text-sm text-[var(--color-text-subtle)]">Todavía no hay documentos. Sube el primero.</p>
      ) : (
        <ul className="divide-y divide-[var(--color-border)]">
          {documents.map((document) => (
            <li key={document.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-[var(--color-text)]">{document.title}</p>
                <p className="text-xs text-[var(--color-text-subtle)]">
                  {HR_DOCUMENT_KIND_LABELS[document.kind]} · {formatDate(document.createdAt)}
                  {document.uploadedByName ? ` · ${document.uploadedByName}` : ""}
                  {document.visibleToWorker ? "" : " · La persona no lo ve"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {document.status === "anulado" && <MetaBadge meta={{ label: "Anulado", variant: "neutral" }} />}
                <Button asChild variant="ghost" size="sm">
                  <a href={document.href} target="_blank" rel="noreferrer" aria-label={`Abrir ${document.title}`}>Abrir</a>
                </Button>
                <RowActions
                  label={`documento ${document.title}`}
                  actions={[{ label: "Anular", tone: "danger", hidden: !document.canVoid, onSelect: () => setVoiding(document) }]}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="secondary" className="mt-3" onClick={() => setUploading(true)}>Subir documento</Button>

      <Dialog open={uploading} onOpenChange={setUploading}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Subir documento</DialogTitle>
            <DialogDescription>Se guarda cifrado y cada lectura queda registrada.</DialogDescription>
          </DialogHeader>
          {uploading && <UploadForm workerId={workerId} vacations={vacations} onSaved={closeUpload} />}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(open) => { if (!open) setVoiding(null) }}
        title="Anular documento"
        description={`«${voiding?.title ?? ""}» deja de verse en el teléfono de la persona. No se puede deshacer.`}
        confirmLabel="Anular"
        variant="destructive"
        reasonLabel="Motivo"
        loading={op.pending}
        onConfirm={(reason) => {
          const documentId = voiding!.id
          op.run(() => voidDocumentAction({ workerId, documentId, reason }), () => setVoiding(null))
        }}
      />
    </>
  )
}

function UploadForm({ workerId, vacations, onSaved }: UploadTarget & { onSaved: () => void }) {
  const [state, action, pending, fieldError] = useFormAction(async (prev, data: FormData) => {
    // Antes de subirlo: uno muy pesado no llega al servidor, y el error no diría por qué.
    const problem = hrFileProblem(data.get("file") as File)
    return problem ? { ok: false, fieldErrors: { file: [problem] } } : uploadDocumentAction(prev, data)
  })
  const [kind, setKind] = React.useState("contrato")
  const [absenceId, setAbsenceId] = React.useState("")
  const [title, setTitle] = React.useState("")

  React.useEffect(() => {
    if (!state.ok) return
    toast.success(state.message ?? "Documento guardado.")
    onSaved()
  }, [state, onSaved])

  return (
    <form onSubmit={submitWithoutReset(action)} className="space-y-4">
      <input type="hidden" name="workerId" value={workerId} />
      {!state.ok && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
      <Field label="Tipo" htmlFor="doc-kind">
        <OptionSelect
          id="doc-kind" name="kind" value={kind} onValueChange={setKind}
          options={Object.entries(HR_DOCUMENT_KIND_LABELS).map(([value, label]) => ({ value, label }))}
        />
      </Field>
      {kind === "comprobante_vacaciones" && vacations.length > 0 && (
        <Field label="De qué vacaciones es" htmlFor="doc-absence" helper="Así deja de contarse entre los comprobantes que faltan.">
          <OptionSelect
            id="doc-absence" name="absenceId" value={absenceId} emptyLabel="Otras que no están aquí"
            onValueChange={(value) => {
              setAbsenceId(value)
              const chosen = vacations.find((vacation) => vacation.absenceId === value)
              if (chosen) setTitle(`Comprobante de vacaciones, ${chosen.period}`)
            }}
            options={vacations.map((vacation) => ({ value: vacation.absenceId, label: vacation.period }))}
          />
        </Field>
      )}
      <Field label="Nombre" htmlFor="doc-title" required error={fieldError("title")}>
        <Input id="doc-title" name="title" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
      </Field>
      {kind === "liquidacion" && (
        <Field label="Mes" htmlFor="doc-period" helper="Año y mes, por ejemplo 2026-12." error={fieldError("period")}>
          <Input id="doc-period" name="period" placeholder="2026-12" className="max-w-32" />
        </Field>
      )}
      <Field label="Archivo" htmlFor="doc-file" required helper="PDF o imagen, hasta 10 MB." error={fieldError("file")}>
        <FileInput id="doc-file" name="file" accept={HR_FILE_ACCEPT} />
      </Field>
      <Checkbox id="doc-visible" name="visibleToWorker" defaultChecked label="La persona lo ve en su teléfono" />
      <DialogFooter>
        <SubmitButton label="Subir" pending={pending} variant="primary" />
      </DialogFooter>
    </form>
  )
}
