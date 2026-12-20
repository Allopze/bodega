"use client"

import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { createEmergencyScenarioTypeAction, updateEmergencyScenarioTypeAction } from "./actions"

export interface EmergencyScenarioTypeRow {
  code: string
  label: string
  obligation: string
  isActive: boolean
  scenarioCount: number
  drillCount: number
}

/** La clasificación la fija la plataforma: los tipos que crea el admin son «Propio». */
export const OBLIGATION_LABELS: Record<string, string> = {
  mandatory: "Base obligatoria",
  senapred_detected: "Según exposición territorial",
  operational: "Operativo",
  optional: "Complementario",
  custom: "Propio",
}

export function EmergencyScenarioTypeForm({
  open,
  onClose,
  editRow,
}: {
  open: boolean
  onClose: () => void
  editRow: EmergencyScenarioTypeRow | null
}) {
  const isEdit = Boolean(editRow)
  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isEdit}
      entityId={editRow?.code}
      title={isEdit ? "Editar tipo de escenario" : "Nuevo tipo de escenario"}
      description={isEdit
        ? editRow?.label
        : "El tipo quedará disponible para declarar escenarios en los planes de emergencia."}
      create={createEmergencyScenarioTypeAction}
      update={updateEmergencyScenarioTypeAction}
      highlightSaved
      submitLabel={isEdit ? "Guardar cambios" : "Crear tipo de escenario"}
      successMessage={isEdit ? "Tipo actualizado" : "Tipo creado"}
    >
      {(state) => (
        <FieldGroup className="gap-4">
          <Field label="Nombre" htmlFor="emergency-scenario-type-label" required error={state.fieldErrors?.label?.[0]}>
            <Input
              id="emergency-scenario-type-label"
              name="label"
              defaultValue={editRow?.label ?? ""}
              placeholder="Ej.: Corte de camino"
              maxLength={120}
              error={Boolean(state.fieldErrors?.label)}
              aria-required
            />
          </Field>
          {isEdit && (
            // La clasificación no se edita aquí: la define la plataforma. Se dice, en vez de dejarla
            // visible en la tabla sin explicar por qué no hay dónde cambiarla.
            <p className="text-xs text-[var(--color-text-muted)]">
              Clasificación: <span className="font-medium text-[var(--color-text)]">{OBLIGATION_LABELS[editRow?.obligation ?? ""] ?? editRow?.obligation}</span>.
              La define la plataforma y no se puede cambiar; aquí sólo editas el nombre.
            </p>
          )}
        </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}
