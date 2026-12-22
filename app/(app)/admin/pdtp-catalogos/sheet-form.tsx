"use client"

import * as React from "react"
import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import type { ActionState } from "@/lib/form-state"
import { pdtpProgramStatusLabel } from "@/lib/prevention/pdtp"
import { savePdtpSheetAction } from "./actions"
import { roleLabel, type RoleLabels } from "./role-labels"
import { runFormAction } from "@/lib/hooks/use-form-action"

export interface SheetRow {
  id: string
  code: string
  programId: string
  label: string
  area: string
  defaultScopeRoles: string[]
  isActive: boolean
}
export interface ProgramOption {
  id: string
  year: number
  version: number
  status: string
  title: string
  /** Falso cuando el programa ya no admite cambios: no se ofrece como destino. */
  editable?: boolean
}

interface SheetFormProps {
  open: boolean
  onClose: () => void
  editSheet?: SheetRow | null
  programs: ProgramOption[]
  roleOptions: string[]
  /** Etiqueta de cada rol por su identificador (ver `roleLabel`). */
  roleLabels?: RoleLabels
}

// Radix Select prohíbe `value=""` en un SelectItem (la cadena vacía está
// reservada para limpiar la selección). Usarla lanza en cliente y tumba la
// pantalla. El centinela es sólo para Radix: el valor enviado sigue siendo "".
const NONE = "_none"

export function SheetForm({ open, onClose, editSheet, programs, roleOptions, roleLabels }: SheetFormProps) {
  const isEdit = !!editSheet
  const [selected, setSelected] = React.useState<Set<string>>(
    () => new Set(editSheet?.defaultScopeRoles ?? []),
  )
  const [programId, setProgramId] = React.useState(editSheet?.programId ?? "")
  // Una sola acción sirve al alta y a la edición (la distingue el `id` oculto).
  const save = React.useCallback(async (previous: ActionState, formData: FormData) => {
    const result = await runFormAction(savePdtpSheetAction, previous, formData)
    // La instancia de alta sigue montada (su key es fija): se vacía para el próximo «Nueva».
    if (result.ok && !isEdit) { setSelected(new Set()); setProgramId("") }
    return result
  }, [isEdit])

  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isEdit}
      entityId={editSheet?.id}
      title={isEdit ? "Editar hoja" : "Nueva hoja"}
      description={isEdit ? `${editSheet?.label} · ${editSheet?.code}` : "Agrupa actividades por área dentro de un programa anual."}
      create={save}
      update={save}
      submitLabel={isEdit ? "Guardar cambios" : "Crear hoja"}
      successMessage={isEdit ? "Hoja actualizada" : "Hoja creada"}
      hiddenFields={
        <>
          <input type="hidden" name="programId" value={programId} />
          {/* Lista separada por comas para que la acción reciba los roles elegidos. */}
          <input
            type="hidden"
            name="defaultScopeRoles"
            value={roleOptions.filter((r) => selected.has(r)).join(",")}
          />
        </>
      }
    >
      {(state) => (
        <FieldGroup className="gap-4">
          <Field label="Etiqueta" htmlFor="sht-label" required error={state.fieldErrors?.label?.[0]} helper="Nombre con que se ve la hoja.">
            <Input
              id="sht-label"
              name="label"
              defaultValue={editSheet?.label ?? ""}
              error={!!state.fieldErrors?.label}
              aria-required
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Código" htmlFor="sht-code" required error={state.fieldErrors?.code?.[0]}>
              <Input
                id="sht-code"
                name="code"
                defaultValue={editSheet?.code ?? ""}
                error={!!state.fieldErrors?.code}
                aria-required
              />
            </Field>
            <Field label="Área" htmlFor="sht-area" required error={state.fieldErrors?.area?.[0]}>
              <Input
                id="sht-area"
                name="area"
                defaultValue={editSheet?.area ?? ""}
                error={!!state.fieldErrors?.area}
                aria-required
              />
            </Field>
          </div>
          <Field label="Programa (opcional)" htmlFor="sht-prog" error={state.fieldErrors?.programId?.[0]} helper="Vacío para una hoja plantilla global.">
            <Select value={programId || NONE} onValueChange={(v) => setProgramId(v === NONE ? "" : v)}>
              <SelectTrigger id="sht-prog" className="h-9 w-full">
                <SelectValue placeholder="Hoja plantilla global" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Hoja plantilla global</SelectItem>
                {programs.filter((p) => p.editable !== false).map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.title} · v{p.version} ({pdtpProgramStatusLabel(p.status).toLowerCase()})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div>
            <p className="text-eyebrow mb-2">Roles con acceso predeterminado</p>
            <div className="space-y-1 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
              {roleOptions.map((r) => (
                <div key={r} className="rounded px-1 py-0.5 hover:bg-[var(--color-surface)]">
                  <Checkbox
                    checked={selected.has(r)}
                    onChange={() => {
                      setSelected((prev) => {
                        const next = new Set(prev)
                        if (next.has(r)) next.delete(r)
                        else next.add(r)
                        return next
                      })
                    }}
                    label={roleLabel(roleLabels, r)}
                  />
                </div>
              ))}
            </div>
          </div>
        </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}
