"use client"

import { useActionState } from "react"
import * as React from "react"
import { toast } from "@/lib/toast"
import { Sheet, SheetContent, SheetHeader, SheetBody, SheetFooter, SheetTitle, SheetDescription, SheetCloseButton } from "@/components/admin/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { toCode } from "@/lib/utils"
import { Checkbox } from "@/components/ui/checkbox"
import { isSparePartsCategory } from "@/lib/products/spare-parts-category"
import { createCategory, updateCategory } from "./actions"

export interface CategoryForEdit {
  id: string; name: string; slug: string
  isEpp: boolean; requiresPrevencion: boolean; sortOrder: number
}

interface CategoryPanelProps {
  open:        boolean
  onClose:     () => void
  editCategory?: CategoryForEdit | null
}

export function CategoryPanel({ open, onClose, editCategory }: CategoryPanelProps) {
  const isEdit = !!editCategory
  // El catálogo de repuestos busca su categoría por este slug: no se edita.
  const slugLocked = isSparePartsCategory(editCategory)
  const action = isEdit ? updateCategory : createCategory
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await action(prev, formData)
      if (result.ok) {
        toast.success(result.message ?? (isEdit ? "Categoría actualizada" : "Categoría creada"))
        onClose()
      } else if (result.message && !result.fieldErrors) {
        toast.error(result.message)
      }
      return result
    },
    INITIAL_STATE,
  )
  // El identificador interno no se pide: sale del nombre al crear y se conserva al editar. Si el servidor lo rechaza por
  // repetido, el error se muestra en «Nombre», que es lo que la persona puede cambiar.
  const [slug, changeSlug] = React.useReducer((_current: string, next: string) => next, editCategory?.slug ?? "")
  const slugError = state.fieldErrors?.slug?.[0]
  const nameError = state.fieldErrors?.name?.[0]
    ?? (slugError
      ? slugError === "Este slug ya existe" ? "Ya existe una categoría con un nombre equivalente" : "El nombre debe tener letras o números"
      : undefined)

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <SheetContent>
        <form action={formAction} noValidate className="flex flex-col flex-1 min-h-0">
          {isEdit && <input type="hidden" name="id" value={editCategory.id} />}
          <input type="hidden" name="slug" value={slug} />
          <SheetHeader>
            <div>
              <SheetTitle>{isEdit ? "Editar categoría" : "Nueva categoría"}</SheetTitle>
              <SheetDescription>{isEdit ? editCategory.name : "Agrupa los productos del catálogo."}</SheetDescription>
            </div>
            <SheetCloseButton />
          </SheetHeader>
          <SheetBody>
            {state.message && !state.ok && !state.fieldErrors && (
              <p className="mb-4 text-sm text-[var(--color-danger)]">{state.message}</p>
            )}
            <FieldGroup className="gap-4">
              <Field label="Nombre" htmlFor="cat-name" required error={nameError}>
                <Input
                  id="cat-name" name="name"
                  defaultValue={editCategory?.name ?? ""}
                  placeholder="Herramientas manuales"
                  error={!!nameError}
                  onChange={(e) => { if (!isEdit) changeSlug(toCode(e.target.value).toLowerCase().replace(/-+/g, "-")) }}
                />
              </Field>
              <Field label="Orden" htmlFor="cat-sort" helper="Número de orden en la lista (menor = primero)">
                <Input id="cat-sort" name="sortOrder" type="number" defaultValue={editCategory?.sortOrder ?? 0} className="w-24" />
              </Field>
              <div className="space-y-2">
                {slugLocked ? (
                  // Bloqueadas como el slug: el servidor las rechaza si cambian. Una
                  // casilla deshabilitada no se envía, así que su valor viaja oculto.
                  <>
                    <Checkbox id="cat-epp" checked={editCategory?.isEpp ?? false} disabled readOnly label="Es EPP (equipo de protección personal)" aria-describedby="cat-flags-locked" />
                    <Checkbox id="cat-prev" checked={editCategory?.requiresPrevencion ?? false} disabled readOnly label="Requiere aprobación de Prevención" aria-describedby="cat-flags-locked" />
                    {editCategory?.isEpp && <input type="hidden" name="isEpp" value="on" />}
                    {editCategory?.requiresPrevencion && <input type="hidden" name="requiresPrevencion" value="on" />}
                    <p id="cat-flags-locked" className="text-xs text-[var(--color-text-muted)]">
                      Lo usa el catálogo de repuestos: no se puede cambiar su nombre interno, y un repuesto no es EPP ni pasa por Prevención.
                    </p>
                  </>
                ) : (
                  <>
                    <Checkbox id="cat-epp" name="isEpp" value="on" defaultChecked={editCategory?.isEpp ?? false} label="Es EPP (equipo de protección personal)" />
                    <Checkbox id="cat-prev" name="requiresPrevencion" value="on" defaultChecked={editCategory?.requiresPrevencion ?? false} label="Requiere aprobación de Prevención" />
                  </>
                )}
              </div>
            </FieldGroup>
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <SubmitButton label={isEdit ? "Guardar cambios" : "Crear categoría"} loadingLabel="Guardando..." />
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
