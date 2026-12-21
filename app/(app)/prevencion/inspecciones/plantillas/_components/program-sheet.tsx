"use client"

import * as React from "react"
import { ProgramaPreventivoSection } from "@/components/prevention/pdtp-links/programa-preventivo-section"
import type { PdtpActivityPickerOption } from "@/components/prevention/pdtp-activity-picker"
import { Button } from "@/components/ui/button"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import type { TemplateItem } from "../../_components/catalog-types"
import { PdtpActivitiesDialog } from "./pdtp-activities-dialog"

type Axis = "execute" | "review"

const AXES: Array<{ key: Axis; label: string }> = [
  { key: "execute", label: "Al ejecutar" },
  { key: "review", label: "Al revisar" },
]

/**
 * «Programa preventivo» de una plantilla: a qué actividades del programa anual
 * cuenta cada inspección que se ejecuta con ella y cada revisión que la cierra.
 *
 * Una plantilla tiene dos hechos que acreditan, así que dos vistas con el mismo
 * panel (`stableHeight`: la caja no cambia de alto al alternarlas). El diálogo
 * «Acreditación PDTP» de siempre sigue siendo el editor del vínculo general de
 * catálogo —el que vale en todo programa que tenga la actividad—: se abre desde
 * aquí, con su permiso (`inspections:manage`) y su control de versión intactos.
 */
export function TemplateProgramSheet({ item, catalogActivities, open, onOpenChange }: {
  item: TemplateItem
  catalogActivities: PdtpActivityPickerOption[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [axis, setAxis] = React.useState<Axis>("execute")
  // Al guardar el diálogo general, el panel vuelve a leer: sus vínculos de catálogo pudieron cambiar.
  const [reloadKey, setReloadKey] = React.useState(0)
  const [catalogDialog, setCatalogDialog] = React.useState({ open: false, nonce: 0 })

  // Una plantilla retirada ya no acepta cambiar su acreditación general (el servidor lo rechaza).
  const canEditCatalog = item.status !== "superseded"
  const instrumentLabel = `${item.name} (${item.versionLabel})`

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent stableHeight className="sm:max-w-2xl" aria-describedby="template-program-description">
          <SheetHeader>
            <div className="min-w-0">
              <SheetTitle>{item.name}</SheetTitle>
              <SheetDescription id="template-program-description">
                {item.code} · {item.versionLabel}. Qué actividades del programa preventivo cuenta esta plantilla.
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
              key={`${axis}:${reloadKey}`}
              instrument={{ sourceType: "inspeccion", sourceId: item.id, eventType: axis }}
              instrumentLabel={instrumentLabel}
              kindLabel={axis === "execute" ? "Plantilla de inspección" : "Plantilla de inspección (revisión)"}
              catalogEditor={canEditCatalog ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setCatalogDialog((current) => ({ open: true, nonce: current.nonce + 1 }))}
                >
                  Editar acreditación general
                </Button>
              ) : undefined}
            />
          </SheetBody>
          <SheetFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>Cerrar</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      {canEditCatalog && catalogDialog.nonce > 0 && (
        <PdtpActivitiesDialog
          key={catalogDialog.nonce}
          item={item}
          options={catalogActivities}
          open={catalogDialog.open}
          onOpenChange={(next) => {
            setCatalogDialog((current) => ({ ...current, open: next }))
            if (!next) setReloadKey((value) => value + 1)
          }}
        />
      )}
    </>
  )
}
