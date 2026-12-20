"use client"

import { CatalogFormSheet } from "@/components/admin/catalog-form-sheet"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { ActionState } from "@/lib/form-state"
import { runFormAction } from "@/lib/hooks/use-form-action"
import { savePdtpCatalogActivityAction } from "./actions"

export interface CatalogActivityRow {
  id: string
  code: string
  status: "draft" | "active" | "retired"
  currentRevision: number
  title: string
  description: string
  executionGuidance: string
  retiredReason: string | null
  updatedAt: string
  revisions: Array<{
    revision: number
    title: string
    description: string
    executionGuidance: string
    changeNote: string
    createdAt: string
  }>
}

// Una sola acción sirve al alta y a la revisión (la distingue el `id` oculto). Va envuelta
// para que un rechazo de la acción (sin señal) no desmonte el formulario con lo escrito.
const saveActivity = (previous: ActionState, formData: FormData) =>
  runFormAction(savePdtpCatalogActivityAction, previous, formData)

export function ActivityForm({
  open,
  onClose,
  activity,
}: {
  open: boolean
  onClose: () => void
  activity?: CatalogActivityRow | null
}) {
  const isRevision = Boolean(activity)
  return (
    <CatalogFormSheet
      open={open}
      onClose={onClose}
      isEdit={isRevision}
      entityId={activity?.id}
      title={isRevision ? "Nueva revisión" : "Nueva actividad"}
      description={isRevision
        ? `${activity?.title}. Los programas existentes conservan la revisión que ya adoptaron.`
        : "Se crea como borrador: publícala para poder usarla en un programa."}
      create={saveActivity}
      update={saveActivity}
      submitLabel={isRevision ? "Crear revisión" : "Crear actividad"}
      successMessage={isRevision ? "Nueva revisión creada" : "Actividad creada como borrador"}
    >
      {(state) => (
        <FieldGroup className="gap-4">
          <Field
            label="Código"
            htmlFor="activity-code"
            required={!isRevision}
            error={state.fieldErrors?.code?.[0]}
            helper={isRevision
              ? "El código no cambia entre revisiones."
              : "No se puede cambiar después. Formato PDT-ÁREA-ACCIÓN, sin espacios."}
          >
            <Input
              id="activity-code"
              name="code"
              defaultValue={activity?.code ?? "PDT-"}
              disabled={isRevision}
              error={!!state.fieldErrors?.code}
              aria-required={!isRevision}
            />
          </Field>
          <Field label="Título" htmlFor="activity-title" required error={state.fieldErrors?.title?.[0]} helper="Una frase corta que diga qué se hace, de hasta 80 caracteres.">
            <Input
              id="activity-title"
              name="title"
              defaultValue={activity?.title ?? ""}
              maxLength={80}
              error={!!state.fieldErrors?.title}
              aria-required
            />
          </Field>
          <Field label="Descripción de la actividad" htmlFor="activity-description" required error={state.fieldErrors?.description?.[0]}>
            <Textarea
              id="activity-description"
              name="description"
              defaultValue={activity?.description ?? ""}
              rows={5}
              error={!!state.fieldErrors?.description}
              aria-required
            />
          </Field>
          <Field label="Guía de ejecución" htmlFor="activity-guidance" required error={state.fieldErrors?.executionGuidance?.[0]}>
            <Textarea
              id="activity-guidance"
              name="executionGuidance"
              defaultValue={activity?.executionGuidance ?? ""}
              rows={7}
              error={!!state.fieldErrors?.executionGuidance}
              aria-required
            />
          </Field>
          {isRevision && (
            <Field label="Motivo del cambio" htmlFor="activity-change-note" required error={state.fieldErrors?.changeNote?.[0]} helper="Queda registrado en el historial de revisiones (mínimo 10 caracteres).">
              <Textarea
                id="activity-change-note"
                name="changeNote"
                rows={3}
                error={!!state.fieldErrors?.changeNote}
                aria-required
              />
            </Field>
          )}
        </FieldGroup>
      )}
    </CatalogFormSheet>
  )
}
