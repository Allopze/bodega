"use client"

/**
 * Tramitación del Reglamento Interno (GOB-02): remisión para observaciones,
 * observaciones, ingreso en la Dirección del Trabajo y revisión anual. Una
 * tarjeta con cuatro pasos y su estado; las fechas que salen de la norma
 * (art. 57 DS 44) se calculan con `lib/prevention/riohs-filing.ts`.
 */
import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import {
  RIOHS_CONSULTATION_MEDIUMS,
  RIOHS_CONSULTATION_MEDIUM_LABELS,
  RIOHS_CONSULTATION_RECIPIENTS,
  RIOHS_CONSULTATION_RECIPIENT_LABELS,
  RIOHS_DT_SEREMI_NOTE,
  RIOHS_OBSERVATIONS_DAYS,
  RIOHS_OBSERVATION_RESOLUTIONS,
  RIOHS_OBSERVATION_RESOLUTION_LABELS,
  RIOHS_REMISSION_LEAD_DAYS,
  RIOHS_REVIEW_ALERT_DAYS,
  RIOHS_THIRTY_DAYS_WARNING,
  consultationDates,
  effectiveBeforeThirtyDays,
  isIsoDate,
  riohsFilingSteps,
  riohsReviewAlert,
  suggestedNextReviewOn,
  type RiohsConsultationMedium,
  type RiohsConsultationRecipient,
  type RiohsObservationResolution,
  type RiohsStepKey,
  type RiohsStepStatus,
} from "@/lib/prevention/riohs-filing"
import { formatDate } from "@/lib/utils"
import {
  saveRiohsConsultationAction,
  saveRiohsDtFilingAction,
  saveRiohsObservationsAction,
  saveRiohsReviewAction,
} from "../actions"

export type RiohsFilingCardFiling = {
  consultationSentOn: string | null
  consultationRecipients: string[]
  consultationMedium: string | null
  observationsDueOn: string | null
  observationsSummary: string | null
  observationsResolution: string | null
  effectiveFrom: string | null
  dtFiledOn: string | null
  dtFilingReference: string | null
  dtEvidencePath: string | null
  nextReviewDueOn: string | null
}

const STEP_BADGE: Record<RiohsStepStatus, { label: string; variant: "success" | "warning" | "danger" }> = {
  completo: { label: "Listo", variant: "success" },
  pendiente: { label: "Pendiente", variant: "warning" },
  alerta: { label: "Atención", variant: "danger" },
}

function evidenceHref(path: string | null): string | null {
  if (!path) return null
  const name = path.split("/").pop()
  return name ? `/api/prevencion/riohs/${name}` : null
}

export function RiohsFilingCard({
  documentId,
  versionNumber,
  filing,
  today,
  canEdit,
}: {
  documentId: string
  versionNumber: number
  filing: RiohsFilingCardFiling | null
  /** `todayInChile()` calculado en el servidor. */
  today: string
  canEdit: boolean
}) {
  const steps = riohsFilingSteps(filing, today)
  const statusOf = (key: RiohsStepKey) => steps.find((step) => step.key === key)!.status
  const consulted = Boolean(filing?.consultationSentOn)

  return (
    <Card variant="floating" as="section" aria-labelledby="riohs-filing-title" className="mb-4 p-4 sm:p-5">
      <h2 id="riohs-filing-title" className="text-h3 text-[var(--color-text)]">Tramitación del reglamento · versión {versionNumber}</h2>
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
        Se remite {RIOHS_REMISSION_LEAD_DAYS} días antes de que rija al Comité Paritario o Delegado de SST, a los sindicatos y a las personas trabajadoras;
        tienen {RIOHS_OBSERVATIONS_DAYS} días corridos para hacer observaciones fundadas (art. 57 DS 44). Este plazo es distinto del de entrega a la dotación, que está más abajo.
      </p>

      <ol className="mt-4 space-y-5">
        <StepShell number={1} title="Remisión para observaciones" status={statusOf("remision")}>
          <ConsultationStep documentId={documentId} filing={filing} today={today} canEdit={canEdit} />
        </StepShell>
        <StepShell number={2} title="Observaciones" status={statusOf("observaciones")}>
          <ObservationsStep documentId={documentId} filing={filing} canEdit={canEdit && consulted} locked={canEdit && !consulted} />
        </StepShell>
        <StepShell number={3} title="Ingreso a la Dirección del Trabajo" status={statusOf("ingreso_dt")}>
          <DtFilingStep documentId={documentId} filing={filing} today={today} canEdit={canEdit} />
        </StepShell>
        <StepShell number={4} title="Próxima revisión anual" status={statusOf("revision")}>
          <ReviewStep documentId={documentId} filing={filing} today={today} canEdit={canEdit} />
        </StepShell>
      </ol>
    </Card>
  )
}

function StepShell({ number, title, status, children }: { number: number; title: string; status: RiohsStepStatus; children: React.ReactNode }) {
  const badge = STEP_BADGE[status]
  return (
    <li className="rounded-[var(--radius-lg)] border border-[var(--color-border)] p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--color-text)]">{number}. {title}</h3>
        <MetaBadge meta={badge} size="sm" />
      </div>
      <div className="mt-3">{children}</div>
    </li>
  )
}

function Summary({ items }: { items: Array<[string, React.ReactNode]> }) {
  return (
    <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
      {items.map(([label, value]) => (
        <div key={label} className="flex gap-2">
          <dt className="text-[var(--color-text-muted)]">{label}:</dt>
          <dd className="font-medium text-[var(--color-text)]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function SubmitRow({ pending, state, label }: { pending: boolean; state: { ok: boolean; message?: string }; label: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" size="sm" className="min-h-11 sm:min-h-0" disabled={pending}>{pending ? "Guardando…" : label}</Button>
      <OperationMessage operation={{ message: state.message, messageTone: state.ok ? "success" : "error" }} />
    </div>
  )
}

/* ── Paso 1 ─────────────────────────────────────────────────────────────── */

function ConsultationStep({ documentId, filing, today, canEdit }: { documentId: string; filing: RiohsFilingCardFiling | null; today: string; canEdit: boolean }) {
  const [state, action, pending, fieldError] = useFormAction(saveRiohsConsultationAction)
  const [sentOn, setSentOn] = React.useState(filing?.consultationSentOn ?? "")
  const [effectiveFrom, setEffectiveFrom] = React.useState(filing?.effectiveFrom ?? "")
  const [recipients, setRecipients] = React.useState<string[]>(filing?.consultationRecipients ?? [])
  const [medium, setMedium] = React.useState(filing?.consultationMedium ?? "")

  const dates = isIsoDate(sentOn) ? consultationDates(sentOn) : null
  const early = effectiveBeforeThirtyDays(sentOn, effectiveFrom)

  if (!canEdit) {
    return filing?.consultationSentOn ? (
      <>
        <Summary items={[
          ["Remitido", formatDate(filing.consultationSentOn)],
          ["Medio", RIOHS_CONSULTATION_MEDIUM_LABELS[filing.consultationMedium as RiohsConsultationMedium] ?? "—"],
          ["A", filing.consultationRecipients.map((id) => RIOHS_CONSULTATION_RECIPIENT_LABELS[id as RiohsConsultationRecipient] ?? id).join(", ") || "—"],
          ["Observaciones hasta", filing.observationsDueOn ? formatDate(filing.observationsDueOn) : "—"],
          ["Puede regir desde", formatDate(consultationDates(filing.consultationSentOn).earliestEffectiveFrom)],
          ["Rige desde", filing.effectiveFrom ? formatDate(filing.effectiveFrom) : "Sin fecha"],
        ]} />
        {early && <Callout tone="warning" className="mt-3">{RIOHS_THIRTY_DAYS_WARNING}.</Callout>}
      </>
    ) : <p className="text-sm text-[var(--color-text-muted)]">Todavía no se registra la remisión.</p>
  }

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="documentId" value={documentId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Fecha de remisión" htmlFor="riohs-sent-on" required error={fieldError("consultationSentOn")}>
          <DatePicker id="riohs-sent-on" name="consultationSentOn" value={sentOn} onChange={setSentOn} max={today} />
        </Field>
        <Field label="Medio" htmlFor="riohs-consultation-medium" required>
          <OptionSelect
            id="riohs-consultation-medium"
            name="medium"
            value={medium}
            onValueChange={setMedium}
            placeholder="Cómo se remitió"
            options={RIOHS_CONSULTATION_MEDIUMS.map((value) => ({ value, label: RIOHS_CONSULTATION_MEDIUM_LABELS[value] }))}
          />
        </Field>
      </div>
      <fieldset className="space-y-1">
        <legend className="mb-1 text-sm font-medium text-[var(--color-text)]">Se remitió a<span className="ml-0.5 text-[var(--color-danger)]" aria-hidden>*</span></legend>
        {RIOHS_CONSULTATION_RECIPIENTS.map((id) => (
          <Checkbox
            key={id}
            id={`riohs-recipient-${id}`}
            name="recipients"
            value={id}
            label={RIOHS_CONSULTATION_RECIPIENT_LABELS[id]}
            checked={recipients.includes(id)}
            onChange={(event) => setRecipients((current) => event.target.checked ? [...current, id] : current.filter((item) => item !== id))}
          />
        ))}
      </fieldset>
      {dates && (
        <div role="status" className="grid gap-1 rounded-[var(--radius-lg)] bg-[var(--color-surface-muted,var(--color-surface))] p-3 text-sm sm:grid-cols-2">
          <p>Observaciones hasta: <strong>{formatDate(dates.observationsDueOn)}</strong> ({RIOHS_OBSERVATIONS_DAYS} días corridos)</p>
          <p>Puede regir desde: <strong>{formatDate(dates.earliestEffectiveFrom)}</strong> ({RIOHS_REMISSION_LEAD_DAYS} días)</p>
        </div>
      )}
      <Field
        label="Rige desde"
        htmlFor="riohs-effective-from"
        helper="Opcional. Si es anterior a los 30 días de la remisión se guarda igual, con una advertencia."
        error={fieldError("effectiveFrom")}
      >
        <DatePicker id="riohs-effective-from" name="effectiveFrom" value={effectiveFrom} onChange={setEffectiveFrom} min={isIsoDate(sentOn) ? sentOn : undefined} />
      </Field>
      {early && <Callout tone="warning" role="alert">{RIOHS_THIRTY_DAYS_WARNING}.</Callout>}
      <SubmitRow pending={pending} state={state} label="Guardar remisión" />
    </form>
  )
}

/* ── Paso 2 ─────────────────────────────────────────────────────────────── */

function ObservationsStep({ documentId, filing, canEdit, locked }: { documentId: string; filing: RiohsFilingCardFiling | null; canEdit: boolean; locked: boolean }) {
  const [state, action, pending, fieldError] = useFormAction(saveRiohsObservationsAction, { keep: ["summary"] })
  const [resolution, setResolution] = React.useState(filing?.observationsResolution ?? "")

  if (!canEdit) {
    if (filing?.observationsResolution) {
      return (
        <>
          <p className="text-sm font-medium">{RIOHS_OBSERVATION_RESOLUTION_LABELS[filing.observationsResolution as RiohsObservationResolution] ?? filing.observationsResolution}</p>
          {filing.observationsSummary && <p className="mt-1 whitespace-pre-line text-sm text-[var(--color-text-muted)]">{filing.observationsSummary}</p>}
        </>
      )
    }
    return (
      <p className="text-sm text-[var(--color-text-muted)]">
        {locked ? "Registra primero la remisión." : "Todavía no se registra el resultado de las observaciones."}
      </p>
    )
  }

  const needsSummary = resolution === "incorporadas" || resolution === "rechazadas"
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="documentId" value={documentId} />
      {filing?.observationsDueOn && (
        <p className="text-sm text-[var(--color-text-muted)]">Plazo para observaciones: hasta el {formatDate(filing.observationsDueOn)}.</p>
      )}
      <Field label="Resultado" htmlFor="riohs-observations-resolution" required>
        <OptionSelect
          id="riohs-observations-resolution"
          name="resolution"
          value={resolution}
          onValueChange={setResolution}
          placeholder="Qué pasó con las observaciones"
          options={RIOHS_OBSERVATION_RESOLUTIONS.map((value) => ({ value, label: RIOHS_OBSERVATION_RESOLUTION_LABELS[value] }))}
        />
      </Field>
      {needsSummary && (
        <Field label="Resumen y fundamento" htmlFor="riohs-observations-summary" required error={fieldError("summary")} helper="Qué se observó y por qué se incorporó o se rechazó.">
          <Textarea id="riohs-observations-summary" name="summary" rows={3} maxLength={2000} defaultValue={keptValues(state)("summary") ?? filing?.observationsSummary ?? ""} />
        </Field>
      )}
      <SubmitRow pending={pending} state={state} label="Guardar observaciones" />
    </form>
  )
}

/* ── Paso 3 ─────────────────────────────────────────────────────────────── */

function DtFilingStep({ documentId, filing, today, canEdit }: { documentId: string; filing: RiohsFilingCardFiling | null; today: string; canEdit: boolean }) {
  const [state, action, pending] = useFormAction(saveRiohsDtFilingAction, { keep: ["dtFilingReference"] })
  const [filedOn, setFiledOn] = React.useState(filing?.dtFiledOn ?? "")
  const [evidencePath, setEvidencePath] = React.useState(filing?.dtEvidencePath ?? "")
  const href = evidenceHref(filing?.dtEvidencePath ?? null)

  const note = <p className="mt-2 text-xs text-[var(--color-text-muted)]">{RIOHS_DT_SEREMI_NOTE}</p>

  if (!canEdit) {
    return filing?.dtFiledOn ? (
      <>
        <Summary items={[
          ["Ingresado", formatDate(filing.dtFiledOn)],
          ["Folio", filing.dtFilingReference ?? "—"],
          ["Comprobante", href ? <a key="h" href={href} target="_blank" rel="noreferrer" className="text-[var(--color-primary-ink)] underline">Ver archivo</a> : "—"],
        ]} />
        {note}
      </>
    ) : (
      <>
        <p className="text-sm text-[var(--color-text-muted)]">Todavía no se registra el ingreso en la Dirección del Trabajo.</p>
        {note}
      </>
    )
  }

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="documentId" value={documentId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Fecha de ingreso" htmlFor="riohs-dt-filed-on" required>
          <DatePicker id="riohs-dt-filed-on" name="dtFiledOn" value={filedOn} onChange={setFiledOn} max={today} />
        </Field>
        <Field label="Folio o número de ingreso" htmlFor="riohs-dt-reference" required>
          <Input id="riohs-dt-reference" name="dtFilingReference" defaultValue={keptValues(state)("dtFilingReference") ?? filing?.dtFilingReference ?? ""} maxLength={120} autoComplete="off" />
        </Field>
      </div>
      <input type="hidden" name="evidencePath" value={evidencePath} />
      <EvidenceField
        label="Comprobante de ingreso"
        helper="PDF o imagen del comprobante que entrega la web de la Dirección del Trabajo."
        uploadUrl="/api/prevencion/riohs"
        value={evidencePath}
        onChange={setEvidencePath}
        disabled={pending}
      />
      {href && evidencePath === filing?.dtEvidencePath && (
        <p className="text-xs"><a href={href} target="_blank" rel="noreferrer" className="text-[var(--color-primary-ink)] underline">Ver el comprobante guardado</a></p>
      )}
      {note}
      <SubmitRow pending={pending} state={state} label="Guardar ingreso" />
    </form>
  )
}

/* ── Paso 4 ─────────────────────────────────────────────────────────────── */

function ReviewStep({ documentId, filing, today, canEdit }: { documentId: string; filing: RiohsFilingCardFiling | null; today: string; canEdit: boolean }) {
  const [state, action, pending] = useFormAction(saveRiohsReviewAction)
  const suggested = filing?.effectiveFrom ? suggestedNextReviewOn(filing.effectiveFrom) : ""
  const [dueOn, setDueOn] = React.useState(filing?.nextReviewDueOn ?? suggested)
  const alert = riohsReviewAlert(filing?.nextReviewDueOn, today)

  const alertBadge = alert && alert.status !== "al_dia" ? (
    <MetaBadge
      meta={alert.status === "vencida"
        ? { label: `Revisión vencida hace ${-alert.daysLeft} día(s)`, variant: "danger" }
        : { label: alert.daysLeft === 0 ? "La revisión vence hoy" : `La revisión vence en ${alert.daysLeft} día(s)`, variant: "warning" }}
    />
  ) : null

  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--color-text-muted)]">
        El reglamento se revisa una vez al año con el Departamento de Prevención, el Comité Paritario o Delegado y los sindicatos.
        Se avisa {RIOHS_REVIEW_ALERT_DAYS} días antes.
      </p>
      {filing?.nextReviewDueOn && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          Próxima revisión: <strong>{formatDate(filing.nextReviewDueOn)}</strong>
          {alertBadge}
        </p>
      )}
      {canEdit && (
        <form action={action} className="space-y-3">
          <input type="hidden" name="documentId" value={documentId} />
          <Field
            label="Fecha de la próxima revisión"
            htmlFor="riohs-next-review"
            required
            helper={suggested ? `Sugerida: un año después de que rige (${formatDate(suggested)}).` : "Un año después de que rige, o la fecha que fijen."}
          >
            <DatePicker id="riohs-next-review" name="nextReviewDueOn" value={dueOn} onChange={setDueOn} />
          </Field>
          <SubmitRow pending={pending} state={state} label="Guardar fecha" />
        </form>
      )}
    </div>
  )
}
