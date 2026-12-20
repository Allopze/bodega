"use client"

import * as React from "react"
import { useActionState } from "react"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetFooter,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from "@/components/admin/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { toast } from "@/lib/toast"
import { saveDocumentCategoryAction } from "./actions"
import { runFormAction } from "@/lib/hooks/use-form-action"
import { suggestCategoryCode } from "./labels"
import type { CategoryRow } from "./taxonomy-list"

interface CategoryFormProps {
  open: boolean
  onClose: () => void
  editCategory?: CategoryRow | null
}

export function CategoryForm({ open, onClose, editCategory }: CategoryFormProps) {
  const isEdit = !!editCategory
  // El código se sugiere desde el nombre mientras la persona no lo toque: pide
  // el nombre primero y el identificador interno queda como consecuencia.
  const [name, setName] = React.useState(editCategory?.name ?? "")
  const [code, setCode] = React.useState(editCategory?.slug ?? "")
  const [codeTouched, setCodeTouched] = React.useState(false)
  const [state, formAction, actionPending] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(saveDocumentCategoryAction, prev, formData)
      if (result.ok) {
        toast.success(result.message ?? "Categoría guardada")
        // La instancia de alta sigue montada (su key es fija): se vacía para el próximo «Nueva».
        if (!isEdit) { setName(""); setCode(""); setCodeTouched(false) }
        onClose()
      } else if (result.message && !result.fieldErrors) {
        toast.error(result.message)
      }
      return result
    },
    INITIAL_STATE,
  )
  const [submitting, startSubmit] = React.useTransition()
  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <SheetContent>
        <form
          noValidate
          // `onSubmit` y no `action={formAction}`: React 19 vacía los campos no controlados de un
          // `<form action>` al terminar la acción, también cuando el servidor la rechaza, y los
          // errores quedaban sobre lo que la persona ya había escrito, borrado.
          onSubmit={(event) => {
            event.preventDefault()
            const formData = new FormData(event.currentTarget)
            startSubmit(() => formAction(formData))
          }}
          className="flex flex-col flex-1 min-h-0"
        >
          {isEdit ? (
            <input type="hidden" name="slug" value={editCategory!.slug} />
          ) : (
            <input type="hidden" name="isNew" value="true" />
          )}
          <SheetHeader>
            <div>
              <SheetTitle>{isEdit ? "Editar categoría" : "Nueva categoría"}</SheetTitle>
              <SheetDescription>
                {isEdit
                  ? editCategory!.name
                  : "Agrupa los tipos de documento del registro documental: define su nombre y el orden en que aparece."}
              </SheetDescription>
            </div>
            <SheetCloseButton />
          </SheetHeader>

          <SheetBody>
            <FieldGroup className="gap-4">
              <Field label="Nombre" htmlFor="cat-name" required error={state.fieldErrors?.name?.[0]}>
                <Input
                  id="cat-name"
                  name="name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value)
                    if (!isEdit && !codeTouched) setCode(suggestCategoryCode(event.target.value))
                  }}
                  error={!!state.fieldErrors?.name}
                  aria-required
                />
              </Field>
              <Field
                label="Código"
                htmlFor="cat-code"
                required={!isEdit}
                error={state.fieldErrors?.slug?.[0]}
                helper={isEdit
                  ? "No se puede cambiar: los tipos de documento y los documentos de esta categoría lo usan."
                  : "Identificador corto de la categoría. Se sugiere desde el nombre y no se puede cambiar después."}
              >
                <Input
                  id="cat-code"
                  // Deshabilitado no se envía: al editar el código viaja en el campo oculto.
                  name={isEdit ? undefined : "slug"}
                  value={code}
                  onChange={(event) => { setCode(event.target.value); setCodeTouched(true) }}
                  error={!!state.fieldErrors?.slug}
                  disabled={isEdit}
                  aria-required={!isEdit}
                  className="font-mono"
                />
              </Field>
              <Field label="Descripción" htmlFor="cat-desc" error={state.fieldErrors?.description?.[0]}>
                <Input
                  id="cat-desc"
                  name="description"
                  defaultValue={editCategory?.description ?? ""}
                  error={!!state.fieldErrors?.description}
                />
              </Field>
              <Field label="Orden" htmlFor="cat-order" error={state.fieldErrors?.sortOrder?.[0]} helper="Número entero: las categorías se ordenan de menor a mayor.">
                <Input
                  id="cat-order"
                  name="sortOrder"
                  type="number"
                  defaultValue={String(editCategory?.sortOrder ?? 0)}
                  error={!!state.fieldErrors?.sortOrder}
                  className="w-24"
                />
              </Field>
              <Checkbox
                id="cat-active"
                name="isActive"
                value="on"
                defaultChecked={editCategory?.isActive ?? true}
                label="Categoría activa"
              />
            </FieldGroup>
          </SheetBody>

          <SheetFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <SubmitButton label={isEdit ? "Guardar cambios" : "Crear categoría"} loadingLabel="Guardando..." pending={submitting || actionPending} />
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
