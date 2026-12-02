"use client"

import * as React from "react"
import { reclassifyWorkOrderAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import {
  ACTION_TYPES, ACTION_TYPE_LABELS, SPECIALTIES, SPECIALTY_LABELS, type ActionType, type Specialty,
} from "@/lib/mantencion/action-type"
import { isValidReason, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { type DialogProps, useOtAction } from "./use-ot-action"
import { ErrorLine, Footer } from "./parts"
import { parseLaborHours, laborHoursInRange, laborHoursMessage } from "./ot-labor-hours"

// ── Corregir la clasificación ────────────────────────────────────────────────

/**
 * Lo guardado que el diálogo precarga: tipo de acción, especialidades, faena de ejecución y horas hombre; y, desde
 * Trinorma 2026-12, el diagnóstico y el trabajo realizado, que el cierre de una correctiva exige.
 */
export interface OtClassificationSnapshot {
  actionType: ActionType | null
  specialties: Specialty[]
  executionWorksiteId: string | null
  laborHours: number | null
  /** La OT ya pasó por la salida de taller: sólo entonces hay horas hombre que corregir. */
  hasExit: boolean
  diagnosis?: string | null
  workPerformed?: string | null
}

/**
 * «Corregir tipo de acción» (sólo jefatura): para una OT que ya no admite «Editar orden» (en taller, por
 * recibir, por conformidad o cerrada). Precarga lo guardado, pide un motivo y deja el cambio en los movimientos.
 * Envía la versión del momento de abrir: un conflicto («cambió en otra sesión») queda dentro del diálogo y no
 * pisa en silencio lo de la otra sesión.
 */
export function ReclassifyDialog({
  open, onOpenChange, base, folio, classification, executionWorksites, actionTypeRequired,
}: DialogProps & {
  classification: OtClassificationSnapshot
  /** Faenas elegibles como «Faena de ejecución» (ya sin la del equipo). */
  executionWorksites: Array<{ id: string; name: string }>
  actionTypeRequired: boolean
}) {
  const [actionType, setActionType] = React.useState<ActionType | "">(classification.actionType ?? "")
  const [specialties, setSpecialties] = React.useState<Specialty[]>(classification.specialties)
  const [executionWorksiteId, setExecutionWorksiteId] = React.useState(classification.executionWorksiteId ?? "")
  const [laborHours, setLaborHours] = React.useState(classification.laborHours != null ? String(classification.laborHours) : "")
  const [diagnosis, setDiagnosis] = React.useState(classification.diagnosis ?? "")
  const [workPerformed, setWorkPerformed] = React.useState(classification.workPerformed ?? "")
  const [reason, setReason] = React.useState("")
  const [hoursError, setHoursError] = React.useState<string | undefined>()
  const [expectedVersion] = React.useState(base.expectedVersion)
  const op = useOtAction(() => onOpenChange(false))

  const toggleSpecialty = (specialty: Specialty, checked: boolean) => setSpecialties((current) => SPECIALTIES.filter((value) => (value === specialty ? checked : current.includes(value))))
  // OT-8: mismo parser que el diálogo de salida («1.250» son 1250 horas, «1,5» son 1,5).
  const hours = parseLaborHours(laborHours)
  const changed = (actionType || null) !== classification.actionType
    || JSON.stringify(specialties) !== JSON.stringify(classification.specialties)
    || (executionWorksiteId || null) !== classification.executionWorksiteId
    || (classification.hasExit && hours !== classification.laborHours)
    || (diagnosis.trim() || null) !== (classification.diagnosis ?? null)
    || (workPerformed.trim() || null) !== (classification.workPerformed ?? null)

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (classification.hasExit && hours !== null && (hours === "invalid" || !laborHoursInRange(hours))) {
      setHoursError(laborHoursMessage(hours))
      return
    }
    setHoursError(undefined)
    op.run(() => reclassifyWorkOrderAction({
      workOrderId: base.workOrderId,
      expectedVersion,
      actionType: actionType || null,
      specialties,
      executionWorksiteId: executionWorksiteId || null,
      // «invalid» no llega aquí: lo corta la comprobación de arriba.
      ...(classification.hasExit ? { laborHours: hours === "invalid" ? null : hours } : {}),
      diagnosis: diagnosis.trim() || null,
      workPerformed: workPerformed.trim() || null,
      reason: reason.trim(),
    }), "Tipo de acción corregido")
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>Corregir el tipo de acción de {folio}</DialogTitle>
            <DialogDescription>
              Estos datos alimentan el Panel y el Excel; el cambio queda en los movimientos de la orden, con su motivo.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <Field label="Tipo de acción" htmlFor="ot-reclass-tipo" required={actionTypeRequired}>
              <OptionSelect
                id="ot-reclass-tipo"
                emptyLabel={actionTypeRequired ? undefined : "Sin clasificar"}
                placeholder="Elige el tipo de acción"
                options={ACTION_TYPES.map((type) => ({ value: type, label: ACTION_TYPE_LABELS[type] }))}
                value={actionType}
                onValueChange={(value) => setActionType((ACTION_TYPES as readonly string[]).includes(value) ? (value as ActionType) : "")}
              />
            </Field>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium text-[var(--color-text)]">Especialidades</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {SPECIALTIES.map((specialty) => (
                  <Checkbox
                    key={specialty}
                    id={`ot-reclass-esp-${specialty}`}
                    label={SPECIALTY_LABELS[specialty]}
                    checked={specialties.includes(specialty)}
                    onChange={(event) => toggleSpecialty(specialty, event.target.checked)}
                  />
                ))}
              </div>
            </fieldset>
            {(executionWorksites.length > 0 || executionWorksiteId) && (
              <Field label="Faena de ejecución (opcional)" htmlFor="ot-reclass-faena" helper="Sólo si el trabajo se hizo en el taller de otra faena. Vacío = la del equipo.">
                <OptionSelect
                  id="ot-reclass-faena"
                  emptyLabel="La misma del equipo"
                  options={executionWorksites.map((worksite) => ({ value: worksite.id, label: worksite.name }))}
                  value={executionWorksiteId}
                  onValueChange={setExecutionWorksiteId}
                />
              </Field>
            )}
            {classification.hasExit && (
              <Field label="Horas hombre" htmlFor="ot-reclass-hours" error={hoursError} helper="Total de horas de trabajo de las personas que intervinieron.">
                <Input id="ot-reclass-hours" type="text" inputMode="decimal" value={laborHours} onChange={(event) => setLaborHours(event.target.value)} />
              </Field>
            )}
            <Field label="Diagnóstico de la falla (opcional)" htmlFor="ot-reclass-diagnosis" helper="Una correctiva no cierra sin él.">
              <Textarea id="ot-reclass-diagnosis" value={diagnosis} rows={2} maxLength={4000} onChange={(event) => setDiagnosis(event.target.value)} />
            </Field>
            <Field label="Trabajo realizado (opcional)" htmlFor="ot-reclass-work" helper="Qué se hizo, en palabras de quien lo hizo.">
              <Textarea id="ot-reclass-work" value={workPerformed} rows={2} maxLength={4000} onChange={(event) => setWorkPerformed(event.target.value)} />
            </Field>
            <Field label="Motivo de la corrección" htmlFor="ot-reclass-reason" required helper={`Al menos ${REASON_MIN_LENGTH} caracteres.`}>
              <Textarea id="ot-reclass-reason" value={reason} rows={3} maxLength={1000} onChange={(event) => setReason(event.target.value)} placeholder="Ej. Se registró como correctiva, pero fue una mantención programada." />
            </Field>
          </div>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel="Guardar corrección" disabled={!changed || !isValidReason(reason)} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
