"use client"

import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { countOf } from "@/lib/utils"
import { createWorkerCapabilityAction, updateWorkerCapabilityAction } from "./actions"
import type { WorkerCapabilityCatalogRow } from "./types"

export function CapabilityForm({
  open,
  onClose,
  editCapability,
}: {
  open: boolean
  onClose: () => void
  editCapability?: WorkerCapabilityCatalogRow | null
}) {
  const isEdit = Boolean(editCapability)
  const codeLockReason = editCapability?.codeLockReason ?? null
  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isEdit}
      entityId={editCapability?.id}
      title={isEdit ? "Editar capacidad" : "Nueva capacidad"}
      description={isEdit
        ? `${countOf(editCapability!.positionCount, "cargo")} y ${countOf(editCapability!.overrideCount, "excepción", "excepciones")} ${editCapability!.positionCount + editCapability!.overrideCount === 1 ? "usa" : "usan"} esta capacidad.`
        : "Define una capacidad operativa reutilizable por cargos y prevención."}
      create={createWorkerCapabilityAction}
      update={updateWorkerCapabilityAction}
      highlightSaved
      submitLabel={isEdit ? "Guardar cambios" : "Crear capacidad"}
      successMessage={isEdit ? "Capacidad actualizada" : "Capacidad creada"}
    >
      {(state) => (
        <FieldGroup>
          <Field label="Nombre" htmlFor="capability-name" required error={state.fieldErrors?.name?.[0]}>
            <Input id="capability-name" name="name" defaultValue={editCapability?.name ?? ""} placeholder="Opera motosierra" autoComplete="off" error={Boolean(state.fieldErrors?.name)} />
          </Field>
          <Field
            label="Código"
            htmlFor="capability-code"
            required
            error={state.fieldErrors?.code?.[0]}
            helper={codeLockReason ? `No se puede cambiar. ${codeLockReason}` : "En minúsculas y con guion bajo, por ejemplo opera_motosierra."}
          >
            <Input
              id="capability-code"
              name="code"
              defaultValue={editCapability?.code ?? ""}
              placeholder="opera_motosierra"
              autoComplete="off"
              error={Boolean(state.fieldErrors?.code)}
              // D4: una capacidad en uso conserva su código; el servidor lo hace cumplir.
              readOnly={Boolean(codeLockReason)}
              className="font-mono"
            />
          </Field>
          <Field label="Descripción" htmlFor="capability-description">
            <Textarea id="capability-description" name="description" defaultValue={editCapability?.description ?? ""} rows={3} placeholder="Cuándo corresponde asignar esta capacidad." />
          </Field>
          <Checkbox id="capability-active" name="isActive" value="on" defaultChecked={editCapability?.isActive ?? true} label="Capacidad activa" />
        </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}
