"use client"

import { useEffect, useState } from "react"
import { toast } from "@/lib/toast"
import { useOperation } from "@/lib/hooks/use-operation"
import { useFormAction, type FormActionState } from "@/lib/hooks/use-form-action"
import { SubmitButton } from "@/components/ui/submit-button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { INITIAL_STATE } from "@/lib/form-state"
import { keptValues } from "@/lib/validation/action-values"
import { buildTemplatePreviewDocument, replaceVariables } from "@/lib/services/email-template-render"
import { seedTemplatesAction, updateTemplateAction, resetTemplateAction } from "./actions"

interface TemplateItem {
  id: string
  key: string
  name: string
  subject:   string
  bodyHtml:  string
  isDefault: boolean
  updatedAt: string
}

interface TemplateListProps {
  templates: TemplateItem[]
  /** Plantillas base que aún no están guardadas. Su correo sale igual, con el texto original (`renderTemplate`). */
  missingNames: string[]
}

/**
 * CTA único de restauración: llama a `seedTemplatesAction`, que no tenía pantalla.
 * Es un handler imperativo (botón o confirmación), no un `<form>` que envíe
 * datos: va con `useOperation` (M25). Antes despachaba `useActionState` desde el
 * `onConfirm` del diálogo, fuera de un formulario y de una transición.
 */
function RestoreTemplatesButton({ withTemplates }: { withTemplates: boolean }) {
  // Un solo aviso: el toast con lo que contestó el servidor («Se crearon 2…»,
  // «No faltaba ninguna…» o el error).
  const operation = useOperation({ feedback: "toast" })
  const [confirmOpen, setConfirmOpen] = useState(false)
  const restore = () => operation.run(
    () => seedTemplatesAction(),
    () => setConfirmOpen(false),
    () => setConfirmOpen(false),
  )

  if (!withTemplates) {
    return (
      <Button type="button" variant="primary" onClick={restore} loading={operation.pending}>
        Restaurar plantillas base
      </Button>
    )
  }

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setConfirmOpen(true)}>
        Restaurar plantillas base
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Restaurar las plantillas base"
        description="Las plantillas que ya existen conservan su contenido personalizado; las que faltan se crean con el texto por defecto del sistema."
        confirmLabel="Restaurar"
        onConfirm={restore}
        loading={operation.pending}
      />
    </>
  )
}

export function TemplateList({ templates, missingNames }: TemplateListProps) {
  const [editingKey, setEditingKey] = useState<string | null>(null)
  if (templates.length === 0) {
    return (
      <EmptyState
        title="No hay plantillas de correo"
        description="Los correos salen con el texto original del sistema. Restaura las plantillas base para poder editarlos."
        className="rounded-[var(--radius-2xl)] border border-dashed border-[var(--color-border)] bg-[var(--color-surface)]"
        action={<RestoreTemplatesButton withTemplates={false} />}
      />
    )
  }
  return (
    <div className="space-y-4">
      {missingNames.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-xl)] border border-[var(--color-warning)] bg-[var(--color-surface-2)] p-4 text-sm">
          <p className="text-[var(--color-text)]">
            {missingNames.length === 1
              ? `Falta la plantilla «${missingNames[0]}». Ese correo sale con el texto original; restáurala para poder editarlo.`
              : `Faltan ${missingNames.length} plantillas: ${missingNames.join(", ")}. Esos correos salen con el texto original; restáuralas para poder editarlos.`}
          </p>
          <RestoreTemplatesButton withTemplates />
        </div>
      )}
      {templates.map((tmpl) => (
        <TemplateCard
          key={tmpl.key}
          template={tmpl}
          isEditing={editingKey === tmpl.key}
          onStartEdit={() => setEditingKey(tmpl.key)}
          onStopEdit={() => setEditingKey(null)}
        />
      ))}
    </div>
  )
}

function TemplateCard({
  template,
  isEditing,
  onStartEdit,
  onStopEdit,
}: {
  template: TemplateItem
  isEditing: boolean
  onStartEdit: () => void
  onStopEdit: () => void
}) {
  // `useFormAction` y no `useActionState` a secas: sin señal el `fetch` de la acción rechaza y el
  // error boundary desmontaba el `<form>` con el asunto y el HTML tecleados. `keep` los conserva
  // si el servidor rechaza o si falla la red. El error va inline (un solo aviso, sin toast doble).
  const [state, formAction, , fieldError] = useFormAction(
    async (prev: FormActionState, formData: FormData) => {
      const result = await updateTemplateAction(prev, formData)
      if (result.ok) {
        toast.success(result.message ?? "Plantilla actualizada")
        onStopEdit()
      }
      return result
    },
    { initialState: INITIAL_STATE, keep: ["subject", "bodyHtml"] },
  )
  const [resetState, resetFormAction, resetPending] = useFormAction(
    async (prev: FormActionState, formData: FormData) => {
      const result = await resetTemplateAction(prev, formData)
      if (result.ok) toast.success(result.message ?? "Plantilla restaurada")
      return result
    },
    { initialState: INITIAL_STATE },
  )
  // El botón de restaurar no tiene dónde pintar un error en línea: si el servidor rechaza o falla
  // la red, el aviso es un toast (el éxito ya lo avisó la acción).
  useEffect(() => {
    if (!resetState.ok && resetState.message) toast.error(resetState.message)
  }, [resetState])
  const kept = keptValues(state)

  if (isEditing) {
    return (
      <form
        action={formAction}
        noValidate
        className="overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]"
      >
        <input type="hidden" name="key" value={template.key} />

        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="min-w-0 truncate text-sm font-semibold text-[var(--color-text)]">{template.name}</h3>
            <div className="flex shrink-0 items-center gap-2">
              <Button type="button" variant="secondary" onClick={onStopEdit}>
                Cancelar
              </Button>
              <SubmitButton label="Guardar cambios" loadingLabel="Guardando..." variant="primary" />
            </div>
          </div>
        </div>

        <div className="space-y-4 p-4">
          {state.message && !state.ok && !state.fieldErrors && (
            <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{state.message}</p>
          )}

          <Field
            label="Asunto"
            htmlFor={`subject-${template.key}`}
            required
            helper="Usa {{variable}} para los datos que cambian en cada correo."
            error={fieldError("subject")}
          >
            <Input
              id={`subject-${template.key}`}
              name="subject"
              defaultValue={kept("subject") ?? template.subject}
              required
              aria-required="true"
              error={!!fieldError("subject")}
            />
          </Field>

          <Field
            label="Contenido del correo"
            htmlFor={`body-${template.key}`}
            required
            helper="Admite HTML. Usa {{variable}} para los datos que cambian y {{#variable}}…{{/variable}} para mostrar un bloque sólo si hay dato."
            error={fieldError("bodyHtml")}
          >
            <Textarea
              id={`body-${template.key}`}
              name="bodyHtml"
              defaultValue={kept("bodyHtml") ?? template.bodyHtml}
              rows={12}
              className="font-mono"
              spellCheck={false}
              required
              aria-required="true"
              error={!!fieldError("bodyHtml")}
            />
          </Field>

          <PreviewBlock template={template} />
        </div>
      </form>
    )
  }
  return (
    <div className="rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[var(--color-text)]">{template.name}</h3>
          <p className="text-xs text-[var(--color-text-muted)]">
            Asunto: {template.subject}
            {template.isDefault && (
              <span className="ml-2 text-[var(--color-success-ink)]">Texto original</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <form action={resetFormAction} className="inline">
            <input type="hidden" name="key" value={template.key} />
            <Button
              type="submit"
              variant="ghost"
              loading={resetPending}
              disabled={template.isDefault}
              title={template.isDefault ? "Ya tiene el texto original" : undefined}
            >
              Restaurar texto original
            </Button>
          </form>
          <Button type="button" variant="primary" onClick={onStartEdit}>
            Editar
          </Button>
        </div>
      </div>
    </div>
  )
}

const PREVIEW_VARS: Record<string, string> = {
  app_name:
  "Plataforma Chome",
  sender_name: "Administrador",
  client_name: "Forestal del Sur",
  user_name:   "Juan Pérez",
  title:
  "Solicitud de compra #001",
  body:
  "Se ha creado una nueva solicitud de compra que requiere tu aprobación.",
  href:
  "https://app.chome.cl/solicitudes/abc123",
  invite_url:  "https://app.chome.cl/invitar/abc123",
}

function PreviewBlock({ template }: { template: TemplateItem }) {
  const subjectPreview = replaceVariables(template.subject, PREVIEW_VARS)
  // HALLAZGO SEC-003 (S4/P2): antes había dos caminos y sólo uno era seguro.
  // El documento HTML completo iba al `iframe`; el fragmento —el caso habitual—
  // se inyectaba con `dangerouslySetInnerHTML` en el DOM de la página de
  // administración, sin sanear. Ahora ambos casos pasan por el mismo documento
  // aislado: el marcado de la plantilla nunca vuelve a tocar el DOM de la app.
  const bodyPreview = buildTemplatePreviewDocument(replaceVariables(template.bodyHtml, PREVIEW_VARS))
  return (
    <div className="space-y-3">
      <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
        <p className="mb-1 text-xs font-semibold text-[var(--color-text-subtle)]">Vista previa del asunto:</p>
        <p className="text-sm text-[var(--color-text)]">{subjectPreview}</p>
      </div>
      <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
        <p className="mb-2 text-xs font-semibold text-[var(--color-text-subtle)]">Vista previa del correo:</p>
        <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--color-border)] bg-white">
          {/* `sandbox=""` sin `allow-same-origin`: la vista previa no necesita
              el origen de la aplicación, y negarlo deja el marco sin acceso a
              cookies ni almacenamiento aunque alguien agregue permisos luego. */}
          <iframe
            title="Vista previa del correo"
            sandbox=""
            srcDoc={bodyPreview}
            className="h-[400px] w-full border-0"
          />
        </div>
      </div>
    </div>
  )
}
