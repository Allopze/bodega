"use client"

import * as React from "react"
import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { SubmitButton } from "@/components/ui/submit-button"
import { plural } from "@/lib/mantencion/format"
import type { MantUnit } from "@/lib/mantencion/types"
import { toast } from "@/lib/toast"
import type { ActionState } from "@/lib/validation/operations"
import { isValidReason, reasonRequiredMessage } from "@/lib/validation/reason-thresholds"
import { EquipmentPlanFields, type EquipmentPlanValues } from "./equipment-plan-fields"
import { EquipmentStatusFields } from "./equipment-status-fields"
import type { EquipmentFormCatalogs } from "./equipment-form-types"

/** ¿Hay al menos un error por campo? Un `{}` no cuenta: el mensaje general tiene que verse. */
const hasFieldErrors = (state: ActionState) => Object.keys(state.fieldErrors ?? {}).length > 0

type FormAction = (prev: ActionState, formData: FormData) => Promise<ActionState>

export interface EquipmentPlanFormValues extends EquipmentPlanValues {
  retired: boolean
  retiredReason: string
}

/**
 * «Editar plan de mantención» de la pestaña Mantención (crítica 2026-11-15, paso 4b): la pauta, la
 * lectura inicial y el estado (activo o dado de baja). La identidad del equipo —código, patente,
 * tipo, marca, modelo, año y faena— se edita en un solo lugar, «Editar vehículo», con las mismas
 * reglas de Mantención; antes este formulario la repetía y dos personas podían dejarla distinta.
 *
 * Dar de baja pide confirmación (saca al equipo de toda la plataforma) y descartar con cambios
 * también (UI-FIC-1, UI-PAU-6). El foco entra al formulario al abrirse (UI-FIC-5).
 */
export function EquipmentPlanForm({
  action,
  vehicleId,
  code,
  unit,
  schedules,
  initial,
  readingLocked,
  extra,
  expectedUpdatedAt,
  onCancel,
  onSaved,
}: {
  action: FormAction
  vehicleId: string
  /** Código del equipo: lo dice el diálogo de baja («¿Dar de baja KA-115?»). */
  code?: string
  unit: MantUnit
  schedules: EquipmentFormCatalogs["schedules"]
  initial: EquipmentPlanFormValues
  readingLocked: boolean
  /** Una sección más dentro del mismo `<form>` (la preventiva declarada), con los errores por campo y la pauta elegida. */
  extra?: (context: { error: (field: string) => string | undefined; scheduleId: string }) => React.ReactNode
  /** `updated_at` del plan al abrir el formulario; el servidor no guarda si cambió después. */
  expectedUpdatedAt?: string
  onCancel: () => void
  onSaved: () => void
}) {
  const [state, formAction] = useActionState(action, { ok: false } as ActionState)
  const [values, setValues] = React.useState(initial)
  const patch = (next: Partial<EquipmentPlanFormValues>) => setValues((current) => ({ ...current, ...next }))
  const error = (field: string) => state.fieldErrors?.[field]?.[0]
  const formRef = React.useRef<HTMLFormElement>(null)
  // Al abrirse, el foco va al formulario: quien usa teclado no se queda en la cabecera (UI-FIC-5).
  React.useEffect(() => { formRef.current?.focus() }, [])

  const reportedRef = React.useRef<ActionState | null>(null)
  React.useEffect(() => {
    if (!state.ok || reportedRef.current === state) return
    reportedRef.current = state
    toast.success(state.message ?? "Cambios guardados.")
    onSaved()
  }, [state, onSaved])

  // Confirmaciones: dar de baja (nuevo, no lo estaba) y descartar con cambios sin guardar.
  const [confirming, setConfirming] = React.useState<"baja" | "descartar" | null>(null)
  const confirmedRef = React.useRef(false)
  const bajaNueva = values.retired && !initial.retired
  const changedCount = (Object.keys(initial) as Array<keyof EquipmentPlanFormValues>).filter((key) => values[key] !== initial[key]).length

  // El motivo de una baja nueva es obligatorio, y el servidor lo exige igual. Sin motivo válido no se abre la
  // confirmación: el error va en el campo y el foco llega allí (UI-FIC-1). Se quita solo cuando el motivo ya vale.
  const [reasonAttempted, setReasonAttempted] = React.useState(false)
  const reasonError = reasonAttempted && bajaNueva && !isValidReason(values.retiredReason)
    ? reasonRequiredMessage("el motivo de la baja")
    : undefined

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (bajaNueva && !isValidReason(values.retiredReason)) {
      event.preventDefault()
      setReasonAttempted(true)
      formRef.current?.querySelector<HTMLTextAreaElement>('textarea[name="retiredReason"]')?.focus()
      return
    }
    if (bajaNueva && !confirmedRef.current) {
      event.preventDefault()
      setConfirming("baja")
      return
    }
    confirmedRef.current = false
  }

  function requestCancel() {
    if (changedCount > 0) setConfirming("descartar")
    else onCancel()
  }

  return (
    <>
      <form
        ref={formRef}
        tabIndex={-1}
        action={formAction}
        onSubmit={onSubmit}
        noValidate
        aria-label="Editar plan de mantención"
        className="rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 focus:outline-none md:p-6"
      >
        <input type="hidden" name="vehicleId" value={vehicleId} />
        {expectedUpdatedAt ? <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} /> : null}
        {!state.ok && state.message && !hasFieldErrors(state) && <Callout tone="danger" role="alert" className="mb-4">{state.message}</Callout>}
        <div className="grid gap-4 md:grid-cols-2">
          <EquipmentPlanFields unit={unit} schedules={schedules} values={values} readingLocked={readingLocked} error={error} onChange={patch} />
        </div>
        <EquipmentStatusFields retired={values.retired} reason={values.retiredReason} error={reasonError ?? error("retiredReason")} onChange={patch} />
        {extra?.({ error, scheduleId: values.scheduleId })}
        <div className="mt-6 flex flex-wrap gap-2">
          <SubmitButton label="Guardar cambios" loadingLabel="Guardando…" />
          <Button type="button" variant="secondary" onClick={requestCancel}>Cancelar</Button>
        </div>
      </form>
      <ConfirmDialog
        open={confirming === "baja"}
        onOpenChange={(open) => { if (!open) setConfirming(null) }}
        title={`¿Dar de baja ${code ?? "este equipo"}?`}
        description="El vehículo queda inactivo en toda la plataforma (Flota, Combustible, órdenes de trabajo y app del mecánico). Sus registros se conservan. Puedes reactivarlo desde esta misma pantalla."
        confirmLabel="Dar de baja"
        variant="destructive"
        onConfirm={() => {
          confirmedRef.current = true
          setConfirming(null)
          formRef.current?.requestSubmit()
        }}
      >
        <p className="px-1 pb-2 text-sm text-[var(--color-text)]">
          Motivo: <span className="font-medium">{values.retiredReason.trim() || "sin motivo escrito"}</span>
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming === "descartar"}
        onOpenChange={(open) => { if (!open) setConfirming(null) }}
        title="¿Descartar los cambios?"
        description={`Se pierden ${plural(changedCount, "cambio", "cambios")} sin guardar.`}
        confirmLabel="Descartar"
        variant="destructive"
        onConfirm={() => {
          setConfirming(null)
          onCancel()
        }}
      />
    </>
  )
}
