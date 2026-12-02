"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { MANT_EQUIPMENT_FEATURES, type MantEquipmentFeature } from "@/lib/mantencion/features"
import type { EditorItem } from "@/lib/services/mantencion/schedules"
import { toast } from "@/lib/toast"
import { setScheduleItemDetailAction, setScheduleItemRequiresAction } from "@/app/(app)/mantencion/pautas/[id]/actions"
import { EquipmentFeatureFields } from "../equipos/equipment-features-fields"
import { type EditOutcome, useScheduleEdit } from "./use-schedule-edit"

/** Largo máximo del detalle: el mismo que valida el servicio (`MAX_ITEM_DETAIL` de `schedule-editor.ts`, que no se importa aquí porque arrastra la base). */
const MAX_DETAIL = 300

/** Las características en el orden del catálogo: dos listas iguales dan la misma comparación. */
const inCatalogOrder = (features: readonly string[]) => MANT_EQUIPMENT_FEATURES.filter((feature) => features.includes(feature))

/** Marca o desmarca una característica de la condición, en el orden del catálogo. */
const toggled = (current: readonly string[], feature: MantEquipmentFeature, on: boolean) =>
  inCatalogOrder(on ? [...current, feature] : current.filter((value) => value !== feature))

/**
 * «Editar detalle y condición» de un punto de la pauta (matrices de pautas, 2026-12). El detalle es texto que el mecánico ve bajo el
 * nombre; la condición dice qué características debe tener el equipo para que el punto aplique (cualquiera de ellas; vacía = siempre).
 * Los dos cambios van al borrador: los publica jefatura con «Publicar versión». Sólo se envía lo que cambió.
 */
export function ScheduleItemDialog({ scheduleId, item, onClose }: { scheduleId: string; item: EditorItem; onClose: () => void }) {
  const { pending, edit } = useScheduleEdit()
  const [detail, setDetail] = React.useState(item.detail ?? "")
  const [requires, setRequires] = React.useState<MantEquipmentFeature[]>(() => inCatalogOrder(item.requires ?? []))
  const detailText = detail.trim()
  const detailChanged = detailText !== (item.detail ?? "")
  const requiresChanged = inCatalogOrder(requires).join() !== inCatalogOrder(item.requires ?? []).join()

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!detailChanged && !requiresChanged) {
      onClose()
      return
    }
    edit(
      async (): Promise<EditOutcome> => {
        if (detailChanged) {
          const outcome = await setScheduleItemDetailAction({ scheduleId, itemId: item.id, detail: detailText })
          if (!outcome.ok) return outcome
        }
        if (requiresChanged) return setScheduleItemRequiresAction({ scheduleId, itemId: item.id, requires: inCatalogOrder(requires) })
        return { ok: true, message: "Detalle guardado en el borrador." }
      },
      (outcome) => {
        toast.success(outcome.message ?? "Cambios guardados en el borrador.")
        onClose()
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <form onSubmit={save} noValidate aria-label={`Detalle y condición de ${item.name}`}>
          <DialogHeader>
            <DialogTitle>{`Editar «${item.name}»`}</DialogTitle>
            <DialogDescription>Los cambios quedan en el borrador. Jefatura los publica con la versión nueva de la pauta.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-5">
            <Field label="Detalle" htmlFor={`item-detail-${item.id}`} helper={`Lo ve el mecánico bajo el nombre del punto. ${detail.length} de ${MAX_DETAIL} caracteres.`}>
              <Textarea
                id={`item-detail-${item.id}`}
                value={detail}
                maxLength={MAX_DETAIL}
                rows={3}
                autoComplete="off"
                placeholder="Ej: Subchasis y bastidor del equipo"
                onChange={(event) => setDetail(event.target.value)}
              />
            </Field>
            {/* Misma presentación que las características de la ficha: casillas en dos columnas, agrupadas como el catálogo. */}
            <EquipmentFeatureFields
              legend="Aplica si el equipo tiene"
              help="Sin marcar, el punto aplica a todos los equipos de la pauta. Si marcas varias, basta con que el equipo tenga una."
              shown={MANT_EQUIPMENT_FEATURES}
              checked={requires}
              onToggle={(feature, on) => setRequires((current) => toggled(current, feature, on))}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={pending}>Guardar cambios</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
