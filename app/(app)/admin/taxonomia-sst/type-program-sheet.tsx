"use client"

import * as React from "react"
import { ProgramaPreventivoSection } from "@/components/prevention/pdtp-links/programa-preventivo-section"
import { Button } from "@/components/ui/button"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import type { TypeRow } from "./taxonomy-list"

type Axis = "publish" | "acknowledge"

const AXES: Array<{ key: Axis; label: string }> = [
  { key: "publish", label: "Al publicar" },
  { key: "acknowledge", label: "Por acuse de recibo" },
]

/**
 * «Programa preventivo» de un tipo de documento: a qué actividades del programa
 * anual cuenta publicar una versión vigente de este tipo y cada acuse de recibo
 * de sus destinatarios. Son dos hechos distintos, así que dos vistas del mismo
 * panel (`stableHeight`: la caja no cambia de alto al alternarlas).
 *
 * Los selectores del formulario del tipo siguen siendo el editor del vínculo
 * general de catálogo (el que vale en todo programa que tenga la actividad):
 * `onEditGeneral` lleva a ese formulario.
 */
export function TypeProgramSheet({ type, open, onOpenChange, onEditGeneral }: {
  type: TypeRow
  open: boolean
  onOpenChange: (open: boolean) => void
  onEditGeneral: () => void
}) {
  const [axis, setAxis] = React.useState<Axis>("publish")
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent stableHeight className="sm:max-w-2xl" aria-describedby="type-program-description">
        <SheetHeader>
          <div className="min-w-0">
            <SheetTitle>{type.name}</SheetTitle>
            <SheetDescription id="type-program-description">
              {type.code}. Qué actividades del programa preventivo cuenta este tipo de documento.
            </SheetDescription>
          </div>
          <SheetCloseButton />
        </SheetHeader>
        <div className="shrink-0 border-b border-[var(--color-border)] px-6 py-3">
          <SegmentedControl
            variant="segmented"
            ariaLabel="Hecho que cuenta en el programa preventivo"
            items={AXES.map((entry) => ({ key: entry.key, label: entry.label, active: axis === entry.key, onClick: () => setAxis(entry.key) }))}
          />
        </div>
        <SheetBody>
          <ProgramaPreventivoSection
            key={axis}
            instrument={{ sourceType: "documento", sourceId: type.id, eventType: axis }}
            instrumentLabel={`${type.code} · ${type.name}`}
            kindLabel={axis === "publish" ? "Tipo de documento" : "Tipo de documento (acuse)"}
            catalogEditor={(
              <Button type="button" variant="secondary" size="sm" onClick={onEditGeneral}>
                Editar acreditación general
              </Button>
            )}
          />
        </SheetBody>
        <SheetFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>Cerrar</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
