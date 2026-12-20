"use client"

import type { ReactNode } from "react"
import { useActionState, useTransition } from "react"
import { toast } from "@/lib/toast"
import {
  Sheet, SheetContent, SheetHeader, SheetBody, SheetFooter,
  SheetTitle, SheetDescription, SheetCloseButton,
} from "@/components/admin/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { useHighlightSaved } from "@/lib/hooks/use-highlight-saved"

type CatalogAction = (prev: ActionState, formData: FormData) => Promise<ActionState>
type ExternalActionState = {
  state: ActionState
  formAction: (formData: FormData) => void
}

interface CatalogFormSheetProps {
  open: boolean
  onClose: () => void
  isEdit: boolean
  /** Entity id — sent as a hidden "id" field when isEdit is true. */
  entityId?: string
  title: string
  description?: string
  create: CatalogAction
  update: CatalogAction
  submitLabel: string
  submittingLabel?: string
  successMessage: string
  variant?: "sheet" | "embedded"
  embeddedCloseLabel?: string
  bodyClassName?: string
  footerClassName?: string
  /** Alto fijo del sheet: la caja no cambia al alternar pestañas o pasos. */
  stableHeight?: boolean
  /** Ancho u otras clases del contenedor (por defecto el sheet es `sm:max-w-lg`). */
  contentClassName?: string
  hiddenFields?: ReactNode
  /**
   * «Aquí quedó»: al guardar, la lista que abrió el sheet resalta la fila creada o editada
   * (`useHighlightSaved`). Sólo si esa lista es un `DataTable` con clave de fila = id de la
   * entidad. El alta necesita que la acción devuelva `data: { id }`; la edición usa `entityId`.
   */
  highlightSaved?: boolean
  externalActionState?: ExternalActionState
  /** Only the field group — the Sheet/form/footer scaffolding lives here. */
  children: (state: ActionState) => ReactNode
}

/**
 * The Sheet + useActionState + toast + footer scaffolding shared by every
 * catalog form (worksite-form.tsx, worker-form.tsx, ...). Callers keep only
 * their fields and field-specific logic.
 */
export function CatalogFormSheet({
  open, onClose, isEdit, entityId, title, description,
  create, update, submitLabel, submittingLabel = "Guardando...",
  successMessage, variant = "sheet", embeddedCloseLabel = "Volver al catálogo",
  bodyClassName, footerClassName, stableHeight, contentClassName, hiddenFields, highlightSaved = false, externalActionState, children,
}: CatalogFormSheetProps) {
  const action = isEdit ? update : create
  const highlight = useHighlightSaved()
  const [internalState, internalFormAction, internalPending] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await action(prev, formData)
      if (result.ok) {
        toast.success(result.message ?? successMessage)
        onClose()
        if (highlightSaved) highlight(result.data?.id ?? (isEdit ? entityId : undefined))
      } else if (result.message && !result.fieldErrors) {
        toast.error(result.message)
      }
      return result
    },
    INITIAL_STATE,
  )
  const state = externalActionState?.state ?? internalState
  const formAction = externalActionState?.formAction ?? internalFormAction
  const [submitting, startSubmit] = useTransition()
  const pending = submitting || (!externalActionState && internalPending)

  const form = (
    <form
      // `onSubmit` y no `action={formAction}`: React 19 vuelve los campos no controlados de un
      // `<form action>` a su valor inicial al terminar la acción, también cuando el servidor la
      // rechaza, y el error quedaba sobre lo que la persona ya había escrito, vaciado. Lo vio la
      // crítica de Control operacional (2026-11-15, paso 4b): «Editar vehículo» pedía los productos
      // compatibles y, al elegirlos, el modelo nuevo ya había vuelto al anterior y se guardaba
      // sin él. Al cerrar, el contenido del sheet se desmonta: el alta siguiente parte en blanco.
      // `noValidate` (D2, revisión de admin 2026-12-19): los errores son los de la acción, bajo
      // cada campo y todos a la vez, no el globo del navegador de a un campo.
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        const formData = new FormData(event.currentTarget)
        startSubmit(() => formAction(formData))
      }}
      className="flex flex-col flex-1 min-h-0"
    >
      {isEdit && entityId && <input type="hidden" name="id" value={entityId} />}
      {hiddenFields}

      {variant === "embedded" ? (
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface-2)] px-5 py-4 md:flex-row md:items-start md:justify-between md:px-6">
          <div>
            <h2 className="text-h2 text-[var(--color-text)]">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">{description}</p>}
          </div>
          <Button type="button" variant="secondary" onClick={onClose}>{embeddedCloseLabel}</Button>
        </div>
      ) : (
        <SheetHeader>
          <div>
            <SheetTitle>{title}</SheetTitle>
            {description && <SheetDescription>{description}</SheetDescription>}
          </div>
          <SheetCloseButton />
        </SheetHeader>
      )}

      <SheetBody className={bodyClassName}>
        {state.message && !state.ok && !state.fieldErrors && (
          <p className="mb-4 text-[var(--color-danger)]">{state.message}</p>
        )}
        {children(state)}
      </SheetBody>

      <SheetFooter className={footerClassName}>
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <SubmitButton label={submitLabel} loadingLabel={submittingLabel} pending={pending} />
      </SheetFooter>
    </form>
  )

  if (variant === "embedded") return form

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <SheetContent stableHeight={stableHeight} className={contentClassName}>{form}</SheetContent>
    </Sheet>
  )
}
