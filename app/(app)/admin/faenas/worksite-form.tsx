"use client"

import * as React from "react"
import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { suggestWorksiteCode } from "./catalog-contract"
import { ADMIN_CONTRATO_DEFAULT_LABEL, ADMIN_CONTRATO_LABEL_OPTIONS } from "@/lib/prevention/admin-contrato-label"
import { createWorksite, updateWorksite } from "./actions"

interface WorksiteForEdit {
  id:       string
  name:     string
  code:     string
  address:  string | null
  region:   string | null
  commune:  string | null
  adminContratoLabel: string | null
  isActive: boolean
}

interface WorksiteFormProps {
  open:          boolean
  onClose:       () => void
  editWorksite?: WorksiteForEdit | null
}

export function WorksiteForm({ open, onClose, editWorksite }: WorksiteFormProps) {
  const isEdit = !!editWorksite
  const [code, changeCode] = React.useReducer((_current: string, next: string) => next, editWorksite?.code ?? "")

  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isEdit}
      entityId={editWorksite?.id}
      title={isEdit ? "Editar faena" : "Nueva faena"}
      description={isEdit ? editWorksite.name : "Registra una nueva faena"}
      create={createWorksite}
      update={updateWorksite}
      highlightSaved
      submitLabel={isEdit ? "Guardar cambios" : "Crear faena"}
      successMessage={isEdit ? "Faena actualizada" : "Faena creada"}
    >
      {(state) => (
        <FieldGroup className="gap-4">
          <Field label="Nombre" htmlFor="ws-name" required error={state.fieldErrors?.name?.[0]}>
            <Input
              id="ws-name" name="name"
              defaultValue={editWorksite?.name ?? ""}
              placeholder="Faena Norte"
              aria-required="true"
              error={!!state.fieldErrors?.name}
              onChange={(e) => { if (!isEdit) changeCode(suggestWorksiteCode(e.target.value)) }}
            />
          </Field>

          {/* Sin asterisco al crear: se genera solo a partir del nombre y no hay que escribirlo (la acción también lo completa). */}
          <Field
            label="Código"
            htmlFor="ws-code"
            required={isEdit}
            helper={isEdit ? "Código único de la faena." : "Se genera solo a partir del nombre; puedes cambiarlo."}
            error={state.fieldErrors?.code?.[0]}
          >
            <Input
              id="ws-code" name="code"
              value={code}
              onChange={(e) => changeCode(e.target.value.toUpperCase())}
              placeholder="FAENA-NORTE"
              error={!!state.fieldErrors?.code}
              className="font-mono"
            />
          </Field>

          <Field label="Región" htmlFor="ws-region" error={state.fieldErrors?.region?.[0]}>
            <Input id="ws-region" name="region" defaultValue={editWorksite?.region ?? ""} placeholder="Antofagasta" error={!!state.fieldErrors?.region} />
          </Field>

          <Field label="Comuna" htmlFor="ws-commune" error={state.fieldErrors?.commune?.[0]}>
            <Input id="ws-commune" name="commune" defaultValue={editWorksite?.commune ?? ""} placeholder="Cabrero" error={!!state.fieldErrors?.commune} />
          </Field>

          <Field label="Dirección" htmlFor="ws-address" error={state.fieldErrors?.address?.[0]}>
            <Input id="ws-address" name="address" defaultValue={editWorksite?.address ?? ""} placeholder="Ruta B-35 km 42..." error={!!state.fieldErrors?.address} />
          </Field>

          <Field
            label="Título del administrador de contrato"
            htmlFor="ws-admin-contrato-label"
            error={state.fieldErrors?.adminContratoLabel?.[0]}
            helper="Cómo se llama ese cargo en los documentos de esta faena. Vacío: «Administrador de contrato»."
          >
            <Input
              id="ws-admin-contrato-label"
              name="adminContratoLabel"
              defaultValue={editWorksite?.adminContratoLabel ?? ""}
              list="ws-admin-contrato-label-options"
              placeholder={ADMIN_CONTRATO_DEFAULT_LABEL}
            />
            {/* ponytail: datalist nativo — sugiere los dos títulos en uso sin
                cerrar la puerta a un contrato que use otro nombre. */}
            <datalist id="ws-admin-contrato-label-options">
              {ADMIN_CONTRATO_LABEL_OPTIONS.map((option) => <option key={option} value={option} />)}
            </datalist>
          </Field>

          {!isEdit ? (
            <Checkbox id="ws-isActive" name="isActive" value="on" defaultChecked label="Faena activa" />
          ) : null}
        </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}
