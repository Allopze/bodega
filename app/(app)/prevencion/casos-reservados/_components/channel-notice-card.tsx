"use client"

/**
 * Difusión semestral de los canales de denuncia (art. 211-A CT): estado del
 * semestre actual y registro de la difusión (fecha, medio y respaldo). Es un acto
 * de la empresa: una fila por semestre, sin datos de ninguna denuncia.
 */
import * as React from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { OperationMessage } from "@/components/prevention/operation-message"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { KARIN_NOTICE_MEDIUMS, KARIN_NOTICE_MEDIUM_LABELS, type KarinNoticeMedium } from "@/lib/prevention/karin"
import { formatDate } from "@/lib/utils"
import { recordKarinNoticeAction } from "../actions"

export type KarinNoticeView = {
  period: string
  label: string
  /** Lo registrado para el semestre actual, o `null` si falta. */
  current: { noticedOn: string; medium: string; evidenceName: string | null } | null
  /** Los semestres anteriores registrados, del más reciente al más antiguo. */
  history: Array<{ period: string; noticedOn: string; medium: string; evidenceName: string | null }>
  /** El semestre anterior quedó sin difundir. */
  previousMissing: { period: string } | null
}

function evidenceHref(name: string | null) {
  return name ? `/api/prevencion/karin/evidence/${name}` : null
}

function mediumLabel(value: string) {
  return KARIN_NOTICE_MEDIUM_LABELS[value as KarinNoticeMedium] ?? value
}

export function ChannelNoticeCard({ notice, canRecord, canDownload, today }: {
  notice: KarinNoticeView
  canRecord: boolean
  canDownload: boolean
  today: string
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const done = React.useCallback(() => {
    setOpen(false)
    router.refresh()
  }, [router])
  const proof = (name: string | null) => {
    const href = canDownload ? evidenceHref(name) : null
    return href ? <a href={href} target="_blank" rel="noreferrer" className="text-[var(--color-primary-ink)] underline">Ver respaldo</a> : null
  }

  return (
    <Card as="section" aria-labelledby="karin-notice-title" className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="karin-notice-title" className="text-sm font-semibold text-[var(--color-text)]">Difusión de los canales de denuncia</h2>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
            La empresa informa cada semestre cómo y dónde denunciar (art. 211-A del Código del Trabajo). Semestre actual: {notice.label}.
          </p>
        </div>
        {notice.current
          ? <MetaBadge meta={{ label: `Registrada el ${formatDate(notice.current.noticedOn)}`, variant: "success" }} dot />
          : <MetaBadge meta={{ label: "Falta registrar", variant: "warning" }} dot />}
      </div>

      {notice.current && (
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">
          Medio: {mediumLabel(notice.current.medium)}. {proof(notice.current.evidenceName)}
        </p>
      )}
      {!notice.current && notice.previousMissing && (
        <p className="mt-2 text-sm font-medium text-[var(--color-danger-ink)]">El semestre {notice.previousMissing.period} quedó sin difusión registrada.</p>
      )}
      {!notice.current && canRecord && (
        <div className="mt-3">
          <Button type="button" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setOpen(true)}>Registrar difusión</Button>
        </div>
      )}
      {notice.history.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-[var(--color-border)] pt-2 text-xs text-[var(--color-text-muted)]">
          {notice.history.map((row) => (
            <li key={row.period}>
              <span className="font-medium text-[var(--color-text)]">{row.period}</span>: {formatDate(row.noticedOn)} · {mediumLabel(row.medium)} {proof(row.evidenceName)}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar difusión de canales</DialogTitle>
            <DialogDescription>El semestre sale de la fecha de la difusión. Hay una sola por semestre.</DialogDescription>
          </DialogHeader>
          {open && <NoticeForm today={today} onDone={done} />}
        </DialogContent>
      </Dialog>
    </Card>
  )
}

function NoticeForm({ today, onDone }: { today: string; onDone: () => void }) {
  const [state, action, pending, fieldError] = useFormAction(recordKarinNoticeAction, { keep: ["notes"] })
  const [noticedOn, setNoticedOn] = React.useState("")
  const [medium, setMedium] = React.useState("")
  const [evidencePath, setEvidencePath] = React.useState("")
  const kept = keptValues(state)

  React.useEffect(() => {
    if (state.ok) onDone()
  }, [state, onDone])

  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Fecha de la difusión" htmlFor="notice-date" required error={fieldError("noticedOn")}>
          <DatePicker id="notice-date" name="noticedOn" value={noticedOn} onChange={setNoticedOn} max={today} />
        </Field>
        <Field label="Medio" htmlFor="notice-medium" required error={fieldError("medium")}>
          <OptionSelect
            id="notice-medium"
            name="medium"
            value={medium}
            onValueChange={setMedium}
            placeholder="Cómo se informó"
            options={KARIN_NOTICE_MEDIUMS.map((value) => ({ value, label: KARIN_NOTICE_MEDIUM_LABELS[value] }))}
          />
        </Field>
      </div>
      <input type="hidden" name="evidencePath" value={evidencePath} />
      <EvidenceField
        label="Respaldo"
        helper="El correo enviado, la foto del diario mural o la asistencia a la charla. PDF o imagen."
        uploadUrl="/api/prevencion/karin/evidence"
        value={evidencePath}
        onChange={setEvidencePath}
        disabled={pending}
      />
      {fieldError("evidencePath") && <p role="alert" className="text-xs text-[var(--color-danger-ink)]">{fieldError("evidencePath")}</p>}
      <Field label="Observaciones" htmlFor="notice-notes" helper="Opcional." error={fieldError("notes")}>
        <Textarea id="notice-notes" name="notes" rows={2} maxLength={1000} defaultValue={kept("notes") ?? ""} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="min-h-11 sm:min-h-0" disabled={pending || !evidencePath}>{pending ? "Guardando…" : "Registrar difusión"}</Button>
        <OperationMessage operation={{ message: state.message, messageTone: state.ok ? "success" : "error" }} />
      </div>
    </form>
  )
}
