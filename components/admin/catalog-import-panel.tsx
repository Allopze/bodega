"use client"

import {useEffect} from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { UploadSimple } from "@phosphor-icons/react"
import {
  Sheet, SheetBody, SheetCloseButton, SheetContent,
  SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from "@/components/admin/sheet"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { EXPORT_ICON, ExportLink, useXlsxExport, type ExportActionResult } from "@/components/ui/export-button"
import { Field, FieldGroup } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { toast } from "@/lib/toast"

interface ImportResultData {
  created?: number
  updated?: number
  skipped?: number
  errors?: string[]
  totalErrors?: number
}

interface CatalogImportPanelProps {
  open: boolean
  onClose: () => void
  title: string
  description: string
  action: (_prev: ActionState, formData: FormData) => Promise<ActionState>
  /**
   * Genera la plantilla Excel con las columnas que lee el importador de esta
   * pantalla (`lib/services/catalog-import-template.ts`). Cada importador trae
   * la suya: una planilla armada a mano falla por un encabezado distinto.
   */
  templateAction: () => Promise<ExportActionResult>
  /**
   * Listado actual en Excel, con los ID: es de donde parte quien corrige lo que
   * ya existe. Sólo los importadores que actualizan por ID lo necesitan. Va como
   * enlace dentro del panel: el botón «Exportar Excel» de la página queda
   * tapado por esta hoja mientras está abierta.
   */
  currentListHref?: string
  helperText?: string
}

/**
 * Descarga la plantilla con el mismo hook que `ExportButton`. Se arma aparte
 * porque este botón vive dentro del formulario de importación: `ExportButton`
 * no fija `type`, y un botón sin tipo ahí enviaría el formulario.
 */
function TemplateDownloadButton({ action }: { action: () => Promise<ExportActionResult> }) {
  const { run, loading } = useXlsxExport(action)
  return (
    <Button type="button" variant="secondary" size="sm" loading={loading} onClick={run}>
      <EXPORT_ICON className="mr-1 h-4 w-4 shrink-0" />
      Descargar plantilla
    </Button>
  )
}

export function CatalogImportPanel({ open, onClose, title, description, action, templateAction, currentListHref, helperText }: CatalogImportPanelProps) {
  const [state, formAction, , , justSucceeded] = useFormAction(action, { initialState: INITIAL_STATE })
  const data = state.data as ImportResultData | undefined

  // Sólo el error va a toast: el resultado queda a la vista en el resumen de la hoja y en el check del botón.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <SheetContent className="sm:max-w-xl">
        <SheetHeader>
          <div>
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </div>
          <SheetCloseButton />
        </SheetHeader>
        <form action={formAction} className="flex min-h-0 flex-1 flex-col">
          <SheetBody>
            <FieldGroup>
              <div className="flex flex-wrap items-center gap-2">
                <TemplateDownloadButton action={templateAction} />
                {currentListHref && <ExportLink href={currentListHref} label="Descargar listado actual" />}
              </div>
              <Field label="Archivo Excel" htmlFor="catalog-import-file" required
                error={state.fieldErrors?.file?.[0]}
                helper={helperText}>
                <FileInput id="catalog-import-file" name="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  error={!!state.fieldErrors?.file} />
              </Field>
              {data && (
                <div className="rounded-[var(--radius-lg)] border border-[var(--color-success-line)] bg-[var(--color-success-tint)] p-3 text-sm">
                  <dl className="grid grid-cols-3 gap-2 text-xs text-[var(--color-text-muted)]">
                    <div><span className="block font-medium text-[var(--color-text)]">{data.created ?? 0}</span>Creados</div>
                    <div><span className="block font-medium text-[var(--color-text)]">{data.updated ?? 0}</span>Actualizados</div>
                    <div><span className="block font-medium text-[var(--color-text)]">{data.skipped ?? 0}</span>Omitidos</div>
                  </dl>
                </div>
              )}

              {data?.errors && data.errors.length > 0 && (
                <div className="rounded-[var(--radius-lg)] border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] p-3 text-sm">
                  <p className="font-medium text-[var(--color-warning-ink)]">
                    Filas omitidas{data.totalErrors ? ` (${data.totalErrors})` : ""}
                  </p>
                  <ul className="mt-2 space-y-1 text-xs text-[var(--color-text-muted)]">
                    {data.errors.map((error) => <li key={error}>{error}</li>)}
                  </ul>
                </div>
              )}
            </FieldGroup>
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <SubmitButton label="Importar Excel" loadingLabel="Importando..." done={justSucceeded} doneLabel="Importado">
              <UploadSimple size={16} />
            </SubmitButton>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
