"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Plus, Trash } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import {
  PDTP_EVALUATION_CONCLUSIONS_MIN,
  PDTP_EVALUATION_MET_LABEL,
  type PdtpEvaluationMet,
} from "@/lib/prevention/pdtp-evaluation"
import { savePdtpAnnualEvaluationAction, signPdtpAnnualEvaluationAction } from "./actions"

export type EvaluationObjectiveRow = {
  objectiveId: string | null
  label: string
  target: string | null
  achieved: string | null
  met: PdtpEvaluationMet | null
  comment: string | null
}

export type EvaluationImprovementRow = {
  description: string
  ownerName: string | null
  dueOn: string | null
}

const MET_OPTIONS = (Object.keys(PDTP_EVALUATION_MET_LABEL) as PdtpEvaluationMet[]).map((value) => ({
  value,
  label: PDTP_EVALUATION_MET_LABEL[value],
}))

/**
 * Evaluación anual del programa (art. 14 DS 44): cumplimiento por objetivo,
 * conclusiones y medidas de mejora. Los botones son imperativos (guardar y
 * firmar), por eso `useOperation` y no `useFormAction`: no hay un `<form
 * action>` que envíe.
 */
export function PdtpAnnualEvaluationForm({
  programId,
  year,
  initialObjectives,
  initialConclusions,
  initialImprovements,
  initialBackupPath,
  signBlockedReason = null,
}: {
  programId: string
  year: number
  initialObjectives: EvaluationObjectiveRow[]
  initialConclusions: string
  initialImprovements: EvaluationImprovementRow[]
  initialBackupPath: string | null
  /** Por qué no se ofrece firmar (programa sin actividades); `null` si se puede. */
  signBlockedReason?: string | null
}) {
  const router = useRouter()
  // Firmar cierra la evaluación (la página cambia): su aviso es un toast. «Guardar borrador» deja a la persona
  // editando: lleva su propio estado para que el check sea sólo suyo, y sólo su error va a toast.
  const operation = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  const draft = useOperation()
  const busy = operation.pending || draft.pending
  const [objectives, setObjectives] = React.useState(initialObjectives)
  const [conclusions, setConclusions] = React.useState(initialConclusions)
  const [improvements, setImprovements] = React.useState(initialImprovements)
  const [backupPath, setBackupPath] = React.useState(initialBackupPath ?? "")
  const [confirmingSign, setConfirmingSign] = React.useState(false)

  const conclusionsReady = conclusions.trim().length >= PDTP_EVALUATION_CONCLUSIONS_MIN
  const improvementsReady = improvements.every((row) => row.description.trim().length >= 3)

  function payload() {
    return {
      programId,
      objectives,
      conclusions,
      improvements,
      signedBackupPath: backupPath || null,
    }
  }

  function updateObjective(index: number, patch: Partial<EvaluationObjectiveRow>) {
    setObjectives((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  function updateImprovement(index: number, patch: Partial<EvaluationImprovementRow>) {
    setImprovements((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="eval-objectives" className="space-y-3">
        <h2 id="eval-objectives" className="text-sm font-semibold text-[var(--color-text)]">Cumplimiento por objetivo</h2>
        {objectives.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">
            El programa no tiene objetivos declarados. Evalúa el cumplimiento general en las conclusiones.
          </p>
        ) : (
          <ul className="space-y-3">
            {objectives.map((row, index) => (
              <li key={row.objectiveId ?? row.label} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
                <p className="text-sm font-medium text-[var(--color-text)]">{row.label}</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <Field label="Meta" htmlFor={`eval-target-${index}`}>
                    <Input id={`eval-target-${index}`} value={row.target ?? ""} maxLength={200} onChange={(event) => updateObjective(index, { target: event.target.value })} />
                  </Field>
                  <Field label="Logro" htmlFor={`eval-achieved-${index}`}>
                    <Input id={`eval-achieved-${index}`} value={row.achieved ?? ""} maxLength={200} onChange={(event) => updateObjective(index, { achieved: event.target.value })} />
                  </Field>
                  <Field label="¿Se cumplió?" htmlFor={`eval-met-${index}`}>
                    <OptionSelect
                      id={`eval-met-${index}`}
                      options={MET_OPTIONS}
                      emptyLabel="Sin responder"
                      value={row.met ?? ""}
                      onValueChange={(value) => updateObjective(index, { met: (value || null) as PdtpEvaluationMet | null })}
                    />
                  </Field>
                </div>
                <Field label="Comentario" htmlFor={`eval-comment-${index}`} className="mt-3">
                  <Input id={`eval-comment-${index}`} value={row.comment ?? ""} maxLength={1000} onChange={(event) => updateObjective(index, { comment: event.target.value })} />
                </Field>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="eval-conclusions" className="space-y-3">
        <h2 id="eval-conclusions" className="text-sm font-semibold text-[var(--color-text)]">Conclusiones de la evaluación</h2>
        <Field
          label="Conclusiones"
          htmlFor="eval-conclusions-text"
          required
          helper={`Cumplimiento y eficacia del programa del año, con lo que funcionó y lo que no. Mínimo ${PDTP_EVALUATION_CONCLUSIONS_MIN} caracteres.`}
        >
          <Textarea id="eval-conclusions-text" rows={5} maxLength={5000} value={conclusions} onChange={(event) => setConclusions(event.target.value)} />
        </Field>
      </section>

      <section aria-labelledby="eval-improvements" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="eval-improvements" className="text-sm font-semibold text-[var(--color-text)]">Medidas de mejora para el programa siguiente</h2>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="min-h-11 sm:min-h-0"
            onClick={() => setImprovements((rows) => [...rows, { description: "", ownerName: null, dueOn: null }])}
          >
            <Plus size={14} className="mr-1" />
            Agregar medida
          </Button>
        </div>
        {improvements.length === 0 && (
          <p className="text-sm text-[var(--color-text-muted)]">Sin medidas de mejora todavía. Agrega las que el programa del año siguiente debería incorporar.</p>
        )}
        <ul className="space-y-3">
          {improvements.map((row, index) => (
            <li key={index} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
              <Field label="Medida" htmlFor={`eval-improvement-${index}`} required>
                <Input id={`eval-improvement-${index}`} value={row.description} maxLength={1000} onChange={(event) => updateImprovement(index, { description: event.target.value })} />
              </Field>
              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
                <Field label="Responsable" htmlFor={`eval-owner-${index}`}>
                  <Input id={`eval-owner-${index}`} value={row.ownerName ?? ""} maxLength={200} onChange={(event) => updateImprovement(index, { ownerName: event.target.value })} />
                </Field>
                <Field label="Plazo" htmlFor={`eval-due-${index}`}>
                  <DatePicker id={`eval-due-${index}`} value={row.dueOn ?? ""} onChange={(iso) => updateImprovement(index, { dueOn: iso || null })} />
                </Field>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="min-h-11 sm:min-h-0"
                  aria-label={`Quitar la medida ${index + 1}`}
                  onClick={() => setImprovements((rows) => rows.filter((_, i) => i !== index))}
                >
                  <Trash size={14} />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="eval-backup" className="space-y-3">
        <h2 id="eval-backup" className="text-sm font-semibold text-[var(--color-text)]">Respaldo firmado (opcional)</h2>
        <EvidenceField
          label="Documento firmado de la evaluación"
          helper="PDF o imagen de la evaluación firmada por quien corresponda, si además se firma en papel."
          uploadUrl="/api/prevencion/pdtp/evaluacion-anual/evidence"
          value={backupPath}
          onChange={setBackupPath}
          disabled={busy}
        />
      </section>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-4">
        <Button
          type="button"
          variant="secondary"
          className="min-h-11 sm:min-h-0"
          loading={draft.pending}
          disabled={!conclusionsReady || !improvementsReady || operation.pending}
          done={draft.justSucceeded}
          onClick={() => draft.run(
            () => savePdtpAnnualEvaluationAction(payload()),
            () => router.refresh(),
            (result) => toast.error(result.message ?? "No se pudo guardar el borrador."),
          )}
        >
          Guardar borrador
        </Button>
        {!signBlockedReason && (
          <Button
            type="button"
            className="min-h-11 sm:min-h-0"
            loading={operation.pending}
            disabled={!conclusionsReady || !improvementsReady || draft.pending}
            onClick={() => setConfirmingSign(true)}
          >
            Firmar evaluación {year}
          </Button>
        )}
        <p className="w-full text-xs text-[var(--color-text-muted)]" role="status">
          {!conclusionsReady
            ? `Escribe las conclusiones (mínimo ${PDTP_EVALUATION_CONCLUSIONS_MIN} caracteres) para guardar o firmar. `
            : !improvementsReady
              ? "Describe cada medida de mejora o quítala para guardar o firmar. "
              : ""}
          {signBlockedReason ?? "Al firmar, las cifras del año quedan fijas y la evaluación no se puede modificar."}
          {operation.message ? ` ${operation.message}` : ""}
        </p>
      </div>
      <ConfirmDialog
        open={confirmingSign}
        onOpenChange={setConfirmingSign}
        title={`¿Firmar la evaluación ${year}?`}
        description={`Es la evaluación anual del programa ${year}. Una vez firmada no se puede modificar ni deshacer.`}
        confirmLabel={`Firmar ${year}`}
        variant="warning"
        onConfirm={() => {
          setConfirmingSign(false)
          operation.run(() => signPdtpAnnualEvaluationAction(payload()))
        }}
      />
    </div>
  )
}
