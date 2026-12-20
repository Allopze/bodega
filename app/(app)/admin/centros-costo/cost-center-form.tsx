"use client"

import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import React from "react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { createCostCenterAction, updateCostCenterAction } from "./actions"

export interface CostCenterRow {
  id: string
  code: string
  name: string
  worksiteId: string
  worksiteName: string
  description: string
  isActive: boolean
  updatedAt: string
}

export interface WorksiteOption {
  id: string
  name: string
  code: string
}

interface CostCenterFormProps {
  open: boolean
  onClose: () => void
  editCostCenter?: CostCenterRow | null
  worksites: WorksiteOption[]
}

// Radix Select prohíbe `value=""` en un SelectItem (la cadena vacía está
// reservada para limpiar la selección). Usarla lanza en cliente y tumba la
// pantalla. El centinela es sólo para Radix: el valor enviado sigue siendo "".
const NONE = "_none"

export function CostCenterForm({ open, onClose, editCostCenter, worksites }: CostCenterFormProps) {
  const isEdit = !!editCostCenter
  const [worksiteId, setWorksiteId] = React.useState(editCostCenter?.worksiteId ?? "")

  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isEdit}
      entityId={editCostCenter?.id}
      title={isEdit ? "Editar centro de costo" : "Nuevo centro de costo"}
      description={isEdit ? `${editCostCenter!.code} · ${editCostCenter!.name}` : "Completa los datos del nuevo centro de costo."}
      create={createCostCenterAction}
      update={updateCostCenterAction}
      highlightSaved
      submitLabel={isEdit ? "Guardar cambios" : "Crear centro de costo"}
      successMessage={isEdit ? "Centro actualizado" : "Centro creado"}
    >
      {(state) => (
            <FieldGroup className="gap-4">
              <Field label="Código" htmlFor="cc-code" required error={state.fieldErrors?.code?.[0]}>
                <Input
                  id="cc-code"
                  name="code"
                  defaultValue={editCostCenter?.code ?? ""}
                  error={!!state.fieldErrors?.code}
                  placeholder="CC-OPER-001"
                />
              </Field>
              <Field label="Nombre" htmlFor="cc-name" required error={state.fieldErrors?.name?.[0]}>
                <Input
                  id="cc-name"
                  name="name"
                  defaultValue={editCostCenter?.name ?? ""}
                  error={!!state.fieldErrors?.name}
                />
              </Field>
              <Field label="Faena (opcional)" htmlFor="cc-worksite" error={state.fieldErrors?.worksiteId?.[0]}>
                <Select value={worksiteId || NONE} onValueChange={(v) => setWorksiteId(v === NONE ? "" : v)}>
                  <SelectTrigger id="cc-worksite" className="h-9 w-full">
                    <SelectValue placeholder="Sin faena asociada" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Sin faena asociada</SelectItem>
                    {/* El código sólo se muestra cuando agrega algo: «Biodiversa (BIODIVERSA)» repetía el nombre. */}
                    {worksites.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.code.trim().toLowerCase() === w.name.trim().toLowerCase() ? w.name : `${w.name} (${w.code})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <input type="hidden" name="worksiteId" value={worksiteId} />
              </Field>
              <Field label="Descripción (opcional)" htmlFor="cc-desc" error={state.fieldErrors?.description?.[0]}>
                <Input
                  id="cc-desc"
                  name="description"
                  defaultValue={editCostCenter?.description ?? ""}
                  error={!!state.fieldErrors?.description}
                />
              </Field>
              <Checkbox
                id="cc-active"
                name="isActive"
                value="on"
                defaultChecked={editCostCenter?.isActive ?? true}
                label="Centro activo"
              />
            </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}
