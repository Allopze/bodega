"use client"

import * as React from "react"
import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { ActionState } from "@/lib/form-state"
import { PDTP_RESPONSIBLE_KIND_LABELS, pdtpResponsibleKindLabel, type PdtpResponsibleKind } from "@/lib/prevention/pdtp"
import { savePdtpResponsibleAction } from "./actions"
import { roleLabel, type RoleLabels } from "./role-labels"
import { runFormAction } from "@/lib/hooks/use-form-action"

export interface ResponsibleRow {
  slug: string
  displayName: string
  roleName: string
  kind: string
  notes: string
  isActive: boolean
}

interface ResponsibleFormProps {
  open: boolean
  onClose: () => void
  editResponsible?: ResponsibleRow | null
  /** Slugs de rol reales, derivados del registry de módulos (ver `SheetForm`,
  *  que usa la misma prop para su checklist de roles con acceso). */
  roleOptions: string[]
  /** Etiqueta de cada rol por su identificador (ver `roleLabel`). */
  roleLabels?: RoleLabels
}

const KIND_OPTIONS = Object.keys(PDTP_RESPONSIBLE_KIND_LABELS) as PdtpResponsibleKind[]

// Radix Select prohíbe `value=""` en un SelectItem (la cadena vacía está
// reservada para limpiar la selección). Usarla lanza en cliente y tumba la
// pantalla. El centinela es sólo para Radix: el valor enviado sigue siendo "".
const NONE = "_none"

export function ResponsibleForm({ open, onClose, editResponsible, roleOptions, roleLabels }: ResponsibleFormProps) {
  const isEdit = !!editResponsible
  const [kind, setKind] = React.useState(editResponsible?.kind ?? "rol_rbac")
  const [roleName, setRoleName] = React.useState(editResponsible?.roleName ?? "")
  // Un responsable ya creado puede apuntar a un rol que dejó de ser un
  // default-grant vigente del registry (roleOptions cambia con los módulos
  // habilitados). Si el Select sólo mostrara roleOptions, guardar de nuevo
  // borraría en silencio ese vínculo histórico — se inyecta la opción,
  // rotulada como heredada, igual que se hizo con las plantillas retiradas
  // en el precedente de Inspecciones.
  const roleSelectOptions = roleName && !roleOptions.includes(roleName)
    ? [roleName, ...roleOptions]
    : roleOptions
  // La columna `kind` no tiene una constraint en la base de datos: la lista de
  // 4 valores es sólo una convención de esta pantalla. Si algún responsable
  // existente quedó con un valor fuera de esa convención, mostrarlo igual
  // (marcado) en vez de que el Select se vea vacío sin explicación.
  const kindSelectOptions: string[] = KIND_OPTIONS.includes(kind as PdtpResponsibleKind)
    ? KIND_OPTIONS
    : [kind, ...KIND_OPTIONS]
  // Una sola acción sirve al alta y a la edición (la distingue el `id` oculto).
  const save = React.useCallback(async (previous: ActionState, formData: FormData) => {
    const result = await runFormAction(savePdtpResponsibleAction, previous, formData)
    // La instancia de alta sigue montada (su key es fija): se vacía para el próximo «Nuevo».
    if (result.ok && !isEdit) { setKind("rol_rbac"); setRoleName("") }
    return result
  }, [isEdit])

  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isEdit}
      entityId={editResponsible?.slug}
      title={isEdit ? "Editar responsable" : "Nuevo responsable"}
      description={isEdit ? editResponsible?.displayName : "Persona, rol o grupo a quien se asignan actividades del programa."}
      create={save}
      update={save}
      submitLabel={isEdit ? "Guardar cambios" : "Crear responsable"}
      successMessage={isEdit ? "Responsable actualizado" : "Responsable creado"}
      hiddenFields={
        <>
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="roleName" value={roleName} />
        </>
      }
    >
      {(state) => (
        <FieldGroup className="gap-4">
          <Field label="Nombre visible" htmlFor="resp-name" required error={state.fieldErrors?.displayName?.[0]}>
            <Input
              id="resp-name"
              name="displayName"
              defaultValue={editResponsible?.displayName ?? ""}
              error={!!state.fieldErrors?.displayName}
              aria-required
            />
          </Field>
          <Field
            label="Identificador interno"
            htmlFor="resp-slug"
            error={state.fieldErrors?.slug?.[0]}
            helper={isEdit
              ? "No se puede cambiar: los programas existentes ya lo usan."
              : "Opcional. Sin espacios ni tildes (ej.: jefe_terreno); si lo dejas vacío se genera solo. No se puede cambiar después."}
          >
            <Input
              id="resp-slug"
              // Deshabilitado no se envía: al editar el identificador viaja en el `id` oculto.
              name="slug"
              defaultValue={editResponsible?.slug ?? ""}
              disabled={isEdit}
              error={!!state.fieldErrors?.slug}
            />
          </Field>
          <Field label="Tipo" htmlFor="resp-kind" required error={state.fieldErrors?.kind?.[0]}>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger id="resp-kind" aria-label="Tipo" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {kindSelectOptions.map((value) => (
                  <SelectItem key={value} value={value}>
                    {/* Un valor sin rótulo conocido se muestra marcado, para que se note. */}
                    {pdtpResponsibleKindLabel(value) === value ? `${value} (heredado)` : pdtpResponsibleKindLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Rol del sistema relacionado (opcional)" htmlFor="resp-role" error={state.fieldErrors?.roleName?.[0]}>
            <Select value={roleName || NONE} onValueChange={(value) => setRoleName(value === NONE ? "" : value)}>
              <SelectTrigger id="resp-role" aria-label="Rol del sistema relacionado" className="w-full"><SelectValue placeholder="Sin rol asociado" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Sin rol asociado</SelectItem>
                {roleSelectOptions.map((value) => (
                  <SelectItem key={value} value={value}>
                    {roleLabel(roleLabels, value)}{!roleOptions.includes(value) ? " (heredado)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Notas" htmlFor="resp-notes" error={state.fieldErrors?.notes?.[0]}>
            <Input
              id="resp-notes"
              name="notes"
              defaultValue={editResponsible?.notes ?? ""}
              error={!!state.fieldErrors?.notes}
            />
          </Field>
        </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}
