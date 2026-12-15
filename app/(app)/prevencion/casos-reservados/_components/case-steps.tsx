"use client"

/**
 * Botones de etapa de un caso: derivación a la IT, inicio de la investigación
 * interna, medidas de resguardo, envío del informe a la DT y cierre. Cada uno
 * abre un diálogo que pide la fecha (≤ hoy). Qué botones se ofrecen lo decide la
 * página con lo ya registrado; el servidor vuelve a validar el orden.
 */
import * as React from "react"
import { useRouter } from "next/navigation"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { KARIN_DERIVATION_DAYS, KARIN_DERIVATION_VERIFY_NOTE, KARIN_STEP_LABELS, type KarinStep } from "@/lib/prevention/karin"
import { recordReservedCaseStepAction } from "../actions"

/** Etapas que exigen constancia escrita (GK-1); en las demás la nota es opcional. */
const NOTE_REQUIRED: ReadonlySet<KarinStep> = new Set(["medidas_resguardo", "informe_dt", "cierre"])
const NOTE_LABEL: Record<KarinStep, string> = {
  derivacion_it: "Observaciones",
  inicio_investigacion: "Observaciones",
  medidas_resguardo: "Medidas adoptadas",
  informe_dt: "Conclusión del informe",
  cierre: "Motivo del cierre",
}

const STEP_HELP: Partial<Record<KarinStep, string>> = {
  derivacion_it: `Si no se investiga internamente, se deriva a la Inspección del Trabajo en ${KARIN_DERIVATION_DAYS} días. ${KARIN_DERIVATION_VERIFY_NOTE}.`,
  inicio_investigacion: "La investigación interna debe constar por escrito, en reserva, y concluir en 30 días desde la recepción.",
  informe_dt: "El informe de la investigación se remite a la Dirección del Trabajo.",
}

export function CaseSteps({ caseId, steps, today, minDate }: {
  caseId: string
  /** Los pasos disponibles ahora, en el orden en que se muestran. */
  steps: KarinStep[]
  today: string
  /** Fecha de recepción (`YYYY-MM-DD`): ninguna etapa puede ser anterior. */
  minDate: string | null
}) {
  const [active, setActive] = React.useState<KarinStep | null>(null)
  if (steps.length === 0) return <p className="text-sm text-[var(--color-text-muted)]">No quedan etapas por registrar.</p>
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {steps.map((step, index) => (
          <Button
            key={step}
            type="button"
            size="sm"
            variant={index === 0 ? "primary" : "secondary"}
            className="min-h-11 sm:min-h-0"
            onClick={() => setActive(step)}
          >
            {KARIN_STEP_LABELS[step]}
          </Button>
        ))}
      </div>
      <Dialog open={active !== null} onOpenChange={(open) => { if (!open) setActive(null) }}>
        {/* Alto fijo (DESIGN.md § Modales multivista): cada etapa tiene su variante (con o sin n.º de ingreso, nota obligatoria u opcional), así que el diálogo no mide el contenido. 36rem cubre la más alta; si no cabe, el cuerpo scrollea. */}
        <DialogContent stableHeight className="h-[min(90dvh,36rem)]">
          {active && <StepDialogBody caseId={caseId} step={active} today={today} minDate={minDate} onDone={() => setActive(null)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function StepDialogBody({ caseId, step, today, minDate, onDone }: {
  caseId: string; step: KarinStep; today: string; minDate: string | null; onDone: () => void
}) {
  const router = useRouter()
  const [state, action, pending, fieldError] = useFormAction(recordReservedCaseStepAction)
  const [date, setDate] = React.useState(today)

  React.useEffect(() => {
    if (state.ok) {
      onDone()
      router.refresh()
    }
  }, [state, onDone, router])

  const help = STEP_HELP[step]
  return (
    <>
      <DialogHeader>
        <DialogTitle>{KARIN_STEP_LABELS[step]}</DialogTitle>
        <DialogDescription>{help ?? "Queda registrado con tu nombre y la fecha que indiques."}</DialogDescription>
      </DialogHeader>
      <form action={action} className="space-y-4">
        <input type="hidden" name="caseId" value={caseId} />
        <input type="hidden" name="step" value={step} />
        <Field label={step === "inicio_investigacion" ? "Fecha de inicio" : "Fecha"} htmlFor="step-date" required error={fieldError("date")}>
          <DatePicker id="step-date" name="date" value={date} onChange={setDate} min={minDate ?? undefined} max={today} />
        </Field>
        {(step === "derivacion_it" || step === "informe_dt") && (
          <Field label="N.º de ingreso en la Dirección del Trabajo" htmlFor="step-intake" helper="Si ya lo tienes: sólo el número del acuse, sin nombres ni datos del caso. Se le informa a quien denunció." error={fieldError("dtIntakeNumber")}>
            <Input id="step-intake" name="dtIntakeNumber" maxLength={60} pattern="(?=.*\d)[A-Za-z0-9./\-]{3,60}" title="Sólo el número del acuse: letras, dígitos, punto, guion o barra." />
          </Field>
        )}
        <Field
          label={NOTE_LABEL[step]}
          htmlFor="step-note"
          required={NOTE_REQUIRED.has(step)}
          helper="Queda cifrada con el caso: solo la ven quienes pueden abrir su contenido."
          error={fieldError("note")}
        >
          <Textarea id="step-note" name="note" rows={4} maxLength={4000} required={NOTE_REQUIRED.has(step)} />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" className="min-h-11 sm:min-h-0" disabled={pending || !date}>{pending ? "Guardando…" : "Registrar"}</Button>
          <OperationMessage operation={{ message: state.message, messageTone: state.ok ? "success" : "error" }} />
        </div>
      </form>
    </>
  )
}
