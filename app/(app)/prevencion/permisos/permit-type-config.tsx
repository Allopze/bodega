"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Field } from "@/components/ui/field"
import { PERMIT_CATEGORIES, PERMIT_CATEGORY_LABELS, isPermitCategory, type PermitCategory } from "@/lib/prevention/permits"
import { linesToArray } from "@/lib/utils"
import { useOperation } from "@/lib/hooks/use-operation"
import { updatePermitTypeCategoryAction } from "./actions"

export interface PermitTypeConfigItem {
  id: string
  code: string
  name: string
  category: string
  minimumControls: string[]
}

/**
 * Configuración de tipos: avisa de los tipos activos que siguen en «Otro» (sin las
 * compuertas de MIPER, plan de izaje y licencia) y deja corregirlos.
 */
export function PermitTypeCategoryNotice({ types }: { types: PermitTypeConfigItem[] }) {
  const [editing, setEditing] = React.useState<PermitTypeConfigItem | null>(null)
  const pending = types.filter((item) => item.category === "otro")
  if (pending.length === 0) return null
  return (
    <>
      <Callout tone="warning" role="status" title="Hay tipos de permiso sin categoría">
        <p>
          Estos tipos siguen en «Otro»: sus permisos no exigen peligro de la MIPER, plan de izaje ni licencia del operador.
          Elige la categoría que corresponda a cada uno.
        </p>
        <ul className="mt-2 space-y-1">
          {pending.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{item.name}</span>
              <span className="font-mono text-xs">{item.code}</span>
              <Button type="button" size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={() => setEditing(item)}>
                Elegir categoría
              </Button>
            </li>
          ))}
        </ul>
      </Callout>
      {editing && <EditPermitTypeDialog key={editing.id} item={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function EditPermitTypeDialog({ item, onClose }: { item: PermitTypeConfigItem; onClose: () => void }) {
  const [category, setCategory] = React.useState<PermitCategory>(isPermitCategory(item.category) ? item.category : "otro")
  const [controls, setControls] = React.useState(item.minimumControls.join("\n"))
  const operation = useOperation()

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    operation.run(
      () => updatePermitTypeCategoryAction({ permitTypeId: item.id, category, minimumControls: linesToArray(controls) }),
      () => onClose(),
    )
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Categoría de «{item.name}»</DialogTitle>
            <DialogDescription>
              La categoría activa las compuertas del permiso: peligro de la MIPER, plan de izaje y licencia del operador.
            </DialogDescription>
          </DialogHeader>
          <Field label="Categoría" error={operation.fieldError("category")}>
            <Select value={category} onValueChange={(value) => setCategory(value as PermitCategory)}>
              <SelectTrigger aria-label="Categoría del tipo de permiso"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PERMIT_CATEGORIES.map((value) => <SelectItem key={value} value={value}>{PERMIT_CATEGORY_LABELS[value]}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Controles mínimos" hint="Uno por línea. Cada permiso nuevo de este tipo los hereda como obligatorios." error={operation.fieldError("minimumControls")}>
            <Textarea value={controls} onChange={(event) => setControls(event.target.value)} rows={4} maxLength={6000} />
          </Field>
          {operation.message && <p role="status" className="text-sm">{operation.message}</p>}
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending}>Guardar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
