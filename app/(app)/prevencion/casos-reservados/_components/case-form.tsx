"use client"

/**
 * Formulario de denuncia de acoso o violencia en el trabajo (Ley 21.643).
 *
 * Dos usos con los mismos campos:
 * - `report`: la persona denuncia; la faena puede ser cualquiera de las activas.
 * - `manual`: quien investiga registra una denuncia recibida por otro canal, con
 *   la fecha en que llegó (≤ hoy).
 *
 * Todo lo escrito viaja cifrado al servidor. Si el envío falla, el relato, el
 * denunciado y los testigos se conservan (`keep`): reescribirlos sería otra carga
 * sobre quien ya está denunciando.
 */
import * as React from "react"
import Link from "next/link"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import {
  KARIN_CHANNEL_LABELS,
  KARIN_MANUAL_CHANNELS,
  KARIN_NO_RECIPIENTS_MESSAGE,
  KARIN_REPORT_KINDS,
  KARIN_REPORT_KIND_LABELS,
} from "@/lib/prevention/karin"
import { registerReceivedReservedCaseAction, reportReservedCaseAction } from "../actions"

type Worksite = { id: string; name: string }

export function CaseForm({
  mode,
  worksites,
  today,
  onDone,
}: {
  mode: "report" | "manual"
  worksites: Worksite[]
  /** `todayInChile()` calculado en el servidor: tope de la fecha de recepción. */
  today: string
  /** Se llama cuando el servidor aceptó (el diálogo se cierra y la lista se refresca). */
  onDone?: () => void
}) {
  const [state, action, pending, fieldError] = useFormAction(
    mode === "report" ? reportReservedCaseAction : registerReceivedReservedCaseAction,
    { keep: ["narrative", "reportedPerson", "witnesses"] },
  )
  const [worksiteId, setWorksiteId] = React.useState(worksites.length === 1 ? worksites[0]!.id : "")
  const [kind, setKind] = React.useState("")
  const [channel, setChannel] = React.useState("")
  const [receivedOn, setReceivedOn] = React.useState("")
  const kept = keptValues(state)

  React.useEffect(() => {
    if (state.ok && mode === "manual") onDone?.()
  }, [state, mode, onDone])

  if (state.ok && mode === "report") {
    const code = typeof state.data?.code === "string" ? state.data.code : null
    return (
      <div className="space-y-3">
        <Callout tone="success" title="Tu denuncia quedó registrada">
          {code && <p>El N° de tu denuncia es <strong className="font-mono">{code}</strong>. Anótalo: con él puedes seguir la etapa en «Mis denuncias».</p>}
          <p className="mt-1">Sólo las personas designadas para investigar pueden leer el relato. No se envía a tu jefatura ni a la faena.</p>
        </Callout>
        {state.data?.noRecipients === true && <Callout tone="warning" role="alert">{KARIN_NO_RECIPIENTS_MESSAGE}</Callout>}
        <Button asChild variant="secondary" className="min-h-11 sm:min-h-0">
          <Link href="/prevencion/casos-reservados">Ver mis denuncias</Link>
        </Button>
      </div>
    )
  }

  return (
    <form action={action} className="space-y-4">
      {mode === "report" && (
        <Callout tone="info">
          Lo que escribas queda cifrado y reservado. Quienes investigan lo abren con un propósito registrado; nadie más lo ve,
          tampoco quien te supervisa.
        </Callout>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Faena" htmlFor="case-worksite" required error={fieldError("worksiteId")}
          helper={mode === "report" ? "La faena donde ocurrió, aunque no sea la tuya." : undefined}>
          <OptionSelect
            id="case-worksite"
            name="worksiteId"
            value={worksiteId}
            onValueChange={setWorksiteId}
            placeholder="Elige la faena"
            options={worksites.map((site) => ({ value: site.id, label: site.name }))}
          />
        </Field>
        <Field label="Tipo de denuncia" htmlFor="case-kind" required error={fieldError("kind")}>
          <OptionSelect
            id="case-kind"
            name="kind"
            value={kind}
            onValueChange={setKind}
            placeholder="Elige el tipo"
            options={KARIN_REPORT_KINDS.map((value) => ({ value, label: KARIN_REPORT_KIND_LABELS[value] }))}
          />
        </Field>
      </div>
      {mode === "manual" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Medio por el que llegó" htmlFor="case-channel" required error={fieldError("channel")}>
            <OptionSelect
              id="case-channel"
              name="channel"
              value={channel}
              onValueChange={setChannel}
              placeholder="Elige el medio"
              options={KARIN_MANUAL_CHANNELS.map((value) => ({ value, label: KARIN_CHANNEL_LABELS[value] }))}
            />
          </Field>
          <Field label="Fecha de recepción" htmlFor="case-received-on" required error={fieldError("receivedOn")}
            helper="Desde esta fecha corren los 30 días de la investigación.">
            <DatePicker id="case-received-on" name="receivedOn" value={receivedOn} onChange={setReceivedOn} max={today} />
          </Field>
        </div>
      )}
      <Field label="Qué ocurrió" htmlFor="case-narrative" required error={fieldError("narrative")}
        helper="Cuenta los hechos, cuándo y dónde ocurrieron.">
        <Textarea id="case-narrative" name="narrative" rows={6} maxLength={8000} defaultValue={kept("narrative") ?? ""} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="A quién se denuncia" htmlFor="case-reported" error={fieldError("reportedPerson")} helper="Opcional.">
          <Input id="case-reported" name="reportedPerson" maxLength={300} autoComplete="off" defaultValue={kept("reportedPerson") ?? ""} />
        </Field>
        <Field label="Testigos" htmlFor="case-witnesses" error={fieldError("witnesses")} helper="Opcional.">
          <Textarea id="case-witnesses" name="witnesses" rows={2} maxLength={1000} defaultValue={kept("witnesses") ?? ""} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="min-h-11 sm:min-h-0" disabled={pending}>
          {pending ? "Enviando…" : mode === "report" ? "Enviar denuncia" : "Registrar denuncia"}
        </Button>
        <OperationMessage operation={{ message: state.message, messageTone: state.ok ? "success" : "error" }} />
      </div>
    </form>
  )
}
