"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useHighlightSaved } from "@/lib/hooks/use-highlight-saved"
import { useOperation } from "@/lib/hooks/use-operation"
import { CATALOG_LABELS, CATALOG_NAME_MAX } from "@/lib/mantencion/catalog-labels"
import type { MantCatalogKey } from "@/lib/services/mantencion/catalogs"
import { toast } from "@/lib/toast"
import { createCatalogEntryAction, renameCatalogEntryAction } from "@/app/(app)/mantencion/catalogos/actions"
import { WorkshopEntryForm, type EditableWorkshop, type WorksiteChoice } from "./workshop-entry-form"

export type CatalogEntryDialogState =
  | { mode: "create" }
  | { mode: "rename"; id: string; name: string }
  /** Sólo talleres: nombre, tipo y faena en un solo diálogo. */
  | ({ mode: "edit" } & EditableWorkshop)

/**
 * Qué cambia al renombrar, según cómo guarda cada catálogo (UI-CAT-1). Los aceites guardan el nombre como texto en
 * cada correctiva: el cambio vale desde ahora. El resto está enlazado a la entrada y cambia en las listas.
 */
function renameNote(catalog: MantCatalogKey): string {
  return catalog === "oils"
    ? "Sólo cambia lo que se elija de ahora en adelante; los registros ya hechos conservan el nombre anterior."
    : "Cambia en las listas y en lo que enlaza a esta entrada; los documentos ya firmados conservan el nombre con que se firmaron."
}

/**
 * Alta o renombre de una entrada: un solo campo, con el error del servidor (duplicado, largo) bajo él. Los talleres llevan
 * además tipo y faena (`WorkshopEntryForm`): se dan de alta y se editan con tres campos.
 */
export function CatalogEntryDialog({ catalog, state, onClose, worksites = [] }: {
  catalog: MantCatalogKey
  state: CatalogEntryDialogState | null
  onClose: () => void
  /** Faenas activas, para el taller propio. */
  worksites?: WorksiteChoice[]
}) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      {state && (catalog === "workshops" && state.mode !== "rename"
        ? <WorkshopEntryForm key={state.mode === "edit" ? state.id : "create"} workshop={state.mode === "edit" ? state : undefined} worksites={worksites} onClose={onClose} />
        : state.mode !== "edit" && <EntryForm key={state.mode === "rename" ? state.id : "create"} catalog={catalog} state={state} onClose={onClose} />)}
    </Dialog>
  )
}

function EntryForm({ catalog, state, onClose }: { catalog: MantCatalogKey; state: Exclude<CatalogEntryDialogState, { mode: "edit" }>; onClose: () => void }) {
  const labels = CATALOG_LABELS[catalog]
  const [name, setName] = React.useState(state.mode === "rename" ? state.name : "")
  const op = useOperation()
  const highlight = useHighlightSaved()
  const renaming = state.mode === "rename"

  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(
      () => (state.mode === "rename"
        ? renameCatalogEntryAction({ catalog, id: state.id, name })
        : createCatalogEntryAction({ catalog, name })),
      (result) => {
        toast.success(result.message ?? "Cambio registrado")
        onClose()
        // «Aquí quedó»: la entrada creada (o reactivada) o renombrada, en la tabla del catálogo.
        highlight(state.mode === "rename" ? state.id : result.data?.id)
      },
    )
  }

  const title = renaming ? `Renombrar ${labels.singular}` : labels.create
  return (
    <DialogContent>
      <form onSubmit={submit} noValidate>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {renaming
              ? `${renameNote(catalog)} Si el nombre ya existe en el catálogo, no se guarda.`
              : "Si existe una inactiva con ese nombre, se reactiva."}
          </DialogDescription>
        </DialogHeader>
        <Field label={labels.nameLabel} required htmlFor="catalog-entry-name" error={op.message || undefined}>
          <Input
            id="catalog-entry-name"
            value={name}
            onChange={(event) => { setName(event.target.value); if (op.message) op.setMessage("") }}
            autoComplete="off"
            maxLength={CATALOG_NAME_MAX + 20}
            placeholder={labels.namePlaceholder}
            error={!!op.message}
          />
        </Field>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={op.pending || name.trim() === ""}>{op.pending ? "Guardando…" : renaming ? "Guardar nombre" : "Agregar"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
