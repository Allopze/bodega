"use client"

import * as React from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import type { MinutesForm } from "./committee-minutes-dialog"
import { isPostAccidentEnabled, MEETING_PART_MAX, PAM, postAccidentIssue, postAccidentPrefill } from "./committee-post-accident"

/**
 * «Registrar también como reunión post accidente» (IR-10, F53). Sólo se ofrece cuando la sesión nace de un incidente:
 * el acta ya dice lo que se habló, y la etapa 7 del expediente lo pide aparte. Al marcarla se precarga desde el acta y todo
 * se puede corregir. El estado vive en el borrador del acta (`extras`).
 */
export function PostAccidentMeetingFields({ form }: { form: MinutesForm }) {
  const { extras, setExtra } = form
  const enabled = isPostAccidentEnabled(extras)
  const issue = postAccidentIssue(extras)

  function toggle(checked: boolean) {
    if (!checked) {
      for (const key of Object.values(PAM)) setExtra(key, "")
      return
    }
    const prefill = postAccidentPrefill({
      heldAt: form.heldAt,
      minutes: form.minutes,
      agreementActions: form.agreements.map((agreement) => agreement.actionDescription),
    })
    for (const [key, value] of Object.entries(prefill)) setExtra(key, value)
  }

  return (
    <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
      <Checkbox
        checked={enabled}
        onChange={(event) => toggle(event.target.checked)}
        label="Registrar también como reunión post accidente"
      />
      <p className="text-xs text-[var(--color-text-subtle)]">
        La etapa 7 del expediente del incidente pide la reunión con la persona accidentada, el día en que vuelve. Así no se escribe dos veces.
      </p>
      {enabled && (
        <div className="space-y-3 pt-1">
          <Field label="Fecha de reintegro" required hint="El día en que la persona vuelve a sus actividades.">
            <DatePicker value={extras[PAM.date] ?? ""} onChange={(iso) => setExtra(PAM.date, iso)} />
          </Field>
          <Field label="Revisión de causas y medidas con la persona" required hint={`Hasta ${MEETING_PART_MAX} caracteres. Precargado desde el acta.`}>
            <Textarea rows={3} maxLength={MEETING_PART_MAX} value={extras[PAM.causes] ?? ""} onChange={(event) => setExtra(PAM.causes, event.target.value)} />
          </Field>
          <Field label="Nuevas medidas acordadas" required hint="Precargado desde los acuerdos del acta.">
            <Textarea rows={3} maxLength={MEETING_PART_MAX} value={extras[PAM.measures] ?? ""} onChange={(event) => setExtra(PAM.measures, event.target.value)} />
          </Field>
          <Field label="Reinstrucción de la persona" required hint="Qué se le reinstruyó, quién lo hizo y cuándo.">
            <Textarea rows={3} maxLength={MEETING_PART_MAX} value={extras[PAM.reinstruction] ?? ""} onChange={(event) => setExtra(PAM.reinstruction, event.target.value)} />
          </Field>
          {issue && <p className="text-xs text-[var(--color-warning-ink)]">{issue}</p>}
        </div>
      )}
    </div>
  )
}
