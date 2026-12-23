"use client"

import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { SubmitButton } from "@/components/ui/submit-button"
import { categories } from "@/lib/fleet/tolls/options"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { configureTolls } from "../actions"

/** Cobros leídos antes fuera de la plataforma. */
export function BatchUpload() {
  const [state, action, pending, , done] = useFormAction(configureTolls)
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="kind" value="batch" />
      <Field label="Archivos JSON" htmlFor="batch" helper="Puedes elegir varios a la vez. Repetir uno no duplica cobros." error={!state.ok ? state.message : undefined}>
        <FileInput id="batch" name="file" accept=".json" multiple required />
      </Field>
      <SubmitButton label="Importar cobros" variant="secondary" pending={pending} done={done} doneLabel="Importado" />
    </form>
  )
}

/** Dónde están los puntos de cobro y cuánto cuestan: con esto se estima por GPS. */
export function CatalogUpload({ catalog, version }: { catalog: string; version: string }) {
  const [state, action, pending, , done] = useFormAction(configureTolls)
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="kind" value="catalog" />
      <input type="hidden" name="version" value={version} />
      <details>
        <summary className="min-h-11 cursor-pointer py-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
          Ver el catálogo vigente
        </summary>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">Orden de los importes por categoría: {categories.join(", ")}.</p>
        <pre className="mt-2 max-h-80 overflow-auto rounded-[var(--radius-md)] bg-[var(--color-surface-2)] p-3 text-xs" tabIndex={0}>{catalog}</pre>
      </details>
      <Field
        label="Catálogo nuevo"
        htmlFor="catalog"
        helper="Reemplaza el catálogo completo y recalcula los cruces disponibles. Verifica ubicaciones y vigencias antes de publicar."
        error={!state.ok ? state.message : undefined}
      >
        <FileInput id="catalog" name="file" accept=".json" required />
      </Field>
      <SubmitButton label="Publicar catálogo" variant="secondary" pending={pending} done={done} doneLabel="Publicado" />
    </form>
  )
}
