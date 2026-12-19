"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect, type OptionSelectOption } from "@/components/ui/option-select"
import { useHighlightSaved } from "@/lib/hooks/use-highlight-saved"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import { CATALOG_LABELS, CATALOG_NAME_MAX } from "@/lib/mantencion/catalog-labels"
import type { OtWorkshopKind } from "@/lib/mantencion/work-order-states"
import { WORKSHOP_KIND_LABELS } from "@/lib/mantencion/workshops"
import { toast } from "@/lib/toast"
import { createCatalogEntryAction, updateWorkshopAction } from "@/app/(app)/mantencion/catalogos/actions"

/** Una faena activa, para elegirla como la del taller propio. */
export interface WorksiteChoice { id: string; name: string }

/** Lo que el diálogo necesita de un taller que se edita. */
export interface EditableWorkshop {
  id: string
  name: string
  kind: OtWorkshopKind
  worksiteId: string | null
  worksiteName: string | null
  /** OT y registros que lo usan: con uso el tipo ya no cambia. */
  usage: number
}

type FieldName = "kind" | "worksiteId" | "name"
type Failure = { field?: string; message: string }

/** Valor de la opción «Sin faena (taller suelto)»: una elección, distinta de «todavía no elegí» (cadena vacía). */
const LOOSE = "__loose__"
const LOOSE_LABEL = "Sin faena (taller suelto)"
const KIND_OPTIONS: OptionSelectOption[] = [
  { value: "interno", label: WORKSHOP_KIND_LABELS.interno },
  { value: "externo", label: WORKSHOP_KIND_LABELS.externo },
]
const KIND_REQUIRED = "Elige si el taller es propio o externo."
const WORKSITE_REQUIRED = `Elige la faena del taller o «${LOOSE_LABEL}».`
const KIND_LOCKED_HELPER = "El tipo no cambia: el taller ya tiene uso."

/**
 * Alta y edición de un taller. «Tipo» y «Faena» no traen valor por defecto: la jefatura tiene que elegirlos (un taller propio
 * sin faena es un taller suelto, y eso es una decisión, no un olvido). Un externo no lleva faena, así que «Faena» sólo se
 * pide si el tipo es Propio. El servidor valida todo de nuevo y contesta con el campo que falló.
 */
export function WorkshopEntryForm({ workshop, worksites, onClose }: {
  /** El taller que se edita; sin él, es el alta. */
  workshop?: EditableWorkshop
  worksites: WorksiteChoice[]
  onClose: () => void
}) {
  const labels = CATALOG_LABELS.workshops
  const editing = workshop !== undefined
  const kindLocked = workshop !== undefined && workshop.usage > 0
  const [kind, setKind] = React.useState<"" | OtWorkshopKind>(workshop?.kind ?? "")
  const [worksite, setWorksite] = React.useState(workshop?.kind === "interno" ? workshop.worksiteId ?? LOOSE : "")
  const [name, setName] = React.useState(workshop?.name ?? "")
  const [local, setLocal] = React.useState<Partial<Record<FieldName, string>>>({})
  const [failure, setFailure] = React.useState<Failure | null>(null)
  const op = useOperation()
  const highlight = useHighlightSaved()

  // Una faena que cerró después de asignarla sigue siendo la del taller: se ofrece, marcada, para no perder lo elegido.
  const worksiteOptions: OptionSelectOption[] = [{ value: LOOSE, label: LOOSE_LABEL }, ...worksites.map((site) => ({ value: site.id, label: site.name }))]
  if (workshop?.worksiteId && !worksites.some((site) => site.id === workshop.worksiteId)) {
    worksiteOptions.push({ value: workshop.worksiteId, label: `${workshop.worksiteName ?? "Faena"} (inactiva)` })
  }

  /** El error de un campo: el que falló al validar aquí o el que contestó el servidor. Lo que no trae campo va bajo el nombre. */
  const known = failure?.field === "kind" || failure?.field === "worksiteId" || failure?.field === "name"
  const errorFor = (field: FieldName) => local[field] ?? (failure && (failure.field === field || (field === "name" && !known)) ? failure.message : undefined)
  const touch = (field: FieldName) => {
    setLocal((current) => ({ ...current, [field]: undefined }))
    setFailure(null)
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const missing: Partial<Record<FieldName, string>> = {}
    if (kind === "") missing.kind = KIND_REQUIRED
    else if (kind === "interno" && worksite === "") missing.worksiteId = WORKSITE_REQUIRED
    if (missing.kind || missing.worksiteId) {
      setLocal(missing)
      return
    }
    if (kind === "") return
    const worksiteId = kind === "interno" && worksite !== LOOSE ? worksite : null
    op.run(
      () => (workshop
        ? updateWorkshopAction({ id: workshop.id, name, kind, worksiteId })
        : createCatalogEntryAction({ catalog: "workshops", name, kind, worksiteId })),
      (result) => {
        toast.success(result.message ?? "Cambio registrado")
        onClose()
        // «Aquí quedó»: el taller creado o editado, en la tabla del catálogo.
        highlight(workshop ? workshop.id : result.data?.id)
      },
      (result: OperationResult) => setFailure({ field: (result as { field?: string }).field, message: result.message ?? "No se pudo completar la acción." }),
    )
  }

  const kindField = (
    <Field
      label="Tipo"
      htmlFor="workshop-kind"
      required
      error={errorFor("kind")}
      helper={kindLocked ? KIND_LOCKED_HELPER : undefined}
    >
      <OptionSelect
        id="workshop-kind"
        options={KIND_OPTIONS}
        value={kind}
        onValueChange={(value) => { setKind(value as "" | OtWorkshopKind); touch("kind") }}
        placeholder="Elige el tipo"
        disabled={kindLocked}
        error={!!errorFor("kind")}
      />
    </Field>
  )
  const worksiteField = kind === "interno" && (
    <Field label="Faena" htmlFor="workshop-worksite" required error={errorFor("worksiteId")}>
      <OptionSelect
        id="workshop-worksite"
        options={worksiteOptions}
        value={worksite}
        onValueChange={(value) => { setWorksite(value); touch("worksiteId") }}
        placeholder="Elige la faena"
        error={!!errorFor("worksiteId")}
      />
    </Field>
  )
  const nameField = (
    <Field label={labels.nameLabel} required htmlFor="catalog-entry-name" error={errorFor("name")}>
      <Input
        id="catalog-entry-name"
        value={name}
        onChange={(event) => { setName(event.target.value); touch("name") }}
        autoComplete="off"
        maxLength={CATALOG_NAME_MAX + 20}
        placeholder={labels.namePlaceholder}
        error={!!errorFor("name")}
      />
    </Field>
  )

  return (
    <DialogContent>
      <form onSubmit={submit} noValidate>
        <DialogHeader>
          <DialogTitle>{editing ? "Editar taller" : labels.create}</DialogTitle>
          <DialogDescription>
            {editing
              ? "El nombre cambia en las listas y en lo que enlaza a este taller; los documentos ya firmados conservan el nombre con que se firmaron. Si el nombre ya existe en el catálogo, no se guarda."
              : "Un taller propio es de Chome (de una faena o suelto); uno externo es de un tercero y no lleva faena. Si existe uno desactivado con ese nombre y del mismo tipo, se reactiva."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {editing ? <>{nameField}{kindField}{worksiteField}</> : <>{kindField}{worksiteField}{nameField}</>}
        </div>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={op.pending || name.trim() === ""}>{op.pending ? "Guardando…" : editing ? "Guardar cambios" : "Agregar"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
