"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/lib/toast"
import { setScheduleBrandRuleNoteAction } from "@/app/(app)/mantencion/pautas/[id]/actions"
import { type EditOutcome, useScheduleEdit } from "./use-schedule-edit"

/** Largo máximo de la nota: el mismo que valida el servicio (`MAX_BRAND_NOTE` de `schedule-editor.ts`, que no se importa aquí porque arrastra la base). */
const MAX_NOTE = 300

/**
 * Notas por marca de un punto (norma de aceite, scanner…): un campo por marca de la pauta. Cada marca ve su nota bajo el punto
 * en la app del mecánico. Se guardan sólo las que cambiaron, en el borrador; vacía = se quita la nota de esa marca.
 */
export function ScheduleBrandNotesDialog({ scheduleId, item, brands, notes, onClose }: {
  scheduleId: string
  item: { id: string; name: string }
  brands: Array<{ id: string; name: string }>
  /** Notas guardadas por id de marca (las de la versión del borrador, tal como las lee el editor). */
  notes: Record<string, string>
  onClose: () => void
}) {
  const { pending, edit } = useScheduleEdit()
  const [values, setValues] = React.useState<Record<string, string>>(() => Object.fromEntries(brands.map((brand) => [brand.id, notes[brand.id] ?? ""])))
  const changed = brands.filter((brand) => (values[brand.id] ?? "").trim() !== (notes[brand.id] ?? ""))

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (changed.length === 0) {
      onClose()
      return
    }
    edit(
      async (): Promise<EditOutcome> => {
        for (const brand of changed) {
          const outcome = await setScheduleBrandRuleNoteAction({ scheduleId, itemId: item.id, brandId: brand.id, note: (values[brand.id] ?? "").trim() })
          if (!outcome.ok) return outcome
        }
        return { ok: true, message: changed.length === 1 ? "Nota guardada en el borrador." : "Notas guardadas en el borrador." }
      },
      (outcome) => {
        toast.success(outcome.message ?? "Notas guardadas en el borrador.")
        onClose()
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <form onSubmit={save} noValidate aria-label={`Notas por marca de ${item.name}`}>
          <DialogHeader>
            <DialogTitle>{`Notas por marca · «${item.name}»`}</DialogTitle>
            <DialogDescription>Cada marca ve su nota bajo el punto. Quedan en el borrador hasta que jefatura publique la versión.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            {brands.map((brand) => (
              <Field key={brand.id} label={brand.name} htmlFor={`brand-note-${item.id}-${brand.id}`}>
                <Textarea
                  id={`brand-note-${item.id}-${brand.id}`}
                  value={values[brand.id] ?? ""}
                  maxLength={MAX_NOTE}
                  rows={2}
                  autoComplete="off"
                  placeholder="Ej: Aceite 15W-40, norma API CI-4. Dejar vacío si no hay nota."
                  onChange={(event) => setValues((current) => ({ ...current, [brand.id]: event.target.value }))}
                />
              </Field>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={pending}>Guardar notas</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
