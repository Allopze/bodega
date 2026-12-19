"use client"

import { useEffect } from "react"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { SubmitButton } from "@/components/ui/submit-button"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select"
import { toast } from "@/lib/toast"
import { updateReportStatusAction } from "@/app/(app)/soporte/actions"
import { FEEDBACK_ESTADOS, FEEDBACK_ESTADO_LABELS, type FeedbackEstado } from "@/lib/validation/feedback"
import { INITIAL_STATE } from "@/lib/form-state"
import { useFormAction } from "@/lib/hooks/use-form-action"

const ESTADO_OPTIONS: { value: FeedbackEstado; label: string }[] = FEEDBACK_ESTADOS.map((estado) => ({
  value: estado,
  label: FEEDBACK_ESTADO_LABELS[estado],
}))

interface Props {
  reportId:         string
  currentEstado:    FeedbackEstado
}

export function StatusPanel({ reportId, currentEstado }: Props) {
  const [state, formAction, , , justSucceeded] = useFormAction(updateReportStatusAction, { initialState: INITIAL_STATE })

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en el reporte.
  useEffect(() => {
    if (!state.ok && state.message) toast.error(state.message)
  }, [state])

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="id" value={reportId} />

      <Field
        label="Estado"
        htmlFor="estado"
        error={state.fieldErrors?.estado?.[0]}
      >
        <Select name="estado" defaultValue={currentEstado}>
          <SelectTrigger id="estado" error={!!state.fieldErrors?.estado}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ESTADO_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field
        label="Añadir nota interna"
        htmlFor="notaInterna"
        helper="Solo visible para gestores; se agrega al historial y no reemplaza notas anteriores."
        error={state.fieldErrors?.notaInterna?.[0]}
      >
        <Textarea
          id="notaInterna"
          name="notaInterna"
          placeholder="Contexto interno, decisión tomada, enlace a PR, etc."
          rows={4}
          error={!!state.fieldErrors?.notaInterna}
        />
      </Field>

      <SubmitButton label="Guardar cambios" loadingLabel="Guardando…" done={justSucceeded} />
    </form>
  )
}
