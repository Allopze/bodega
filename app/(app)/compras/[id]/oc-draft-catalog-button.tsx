"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { BookBookmark } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import type { UnitLabels } from "@/lib/products/unit-label"
import { toast } from "@/lib/toast"
import { OcCatalogSheet } from "../oc-catalog-sheet"
import type { PendingItemOption } from "../oc-form.types"
import type { OcDetailItem } from "./oc-detail.types"

/**
 * «Catalogar» en una línea de una OC en borrador que salió sin repuesto de catálogo (F59/F17): sin él la orden no se puede emitir
 * («Cataloga el repuesto antes de emitir la OC»). Abre la misma hoja de Nueva OC, pero el vínculo se escribe en la línea de la OC
 * y en su ítem de solicitud (`linkSparePartToDraftOrderAction`); al terminar, la ficha se refresca.
 */
export function OcDraftCatalogButton({ item, canCreate, unitLabels }: { item: OcDetailItem; canCreate: boolean; unitLabels?: UnitLabels }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const line = item.catalogLine
  if (!line || !item.requestItemId) return null
  // La hoja sólo lee estos campos; el resto de `PendingItemOption` es del selector de Nueva OC.
  const sheetItem = {
    id: item.requestItemId,
    orderItemId: item.id,
    requestId: line.requestId,
    requestCode: line.requestCode,
    vehicleId: line.vehicleId,
    requestedPartNumber: line.requestedPartNumber,
    productName: item.productNameFree ?? "",
    productNameFree: item.productNameFree,
    productId: null,
    quantity: item.quantity,
    unitOfMeasure: item.unitOfMeasure,
    requestType: "repuestos",
  } as PendingItemOption
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <BookBookmark size={14} weight="bold" className="mr-1.5" aria-hidden="true" />
        Catalogar
      </Button>
      <span className="text-xs text-[var(--color-warning-ink)]">Sin catálogo no se puede emitir la orden.</span>
      <OcCatalogSheet
        item={open ? sheetItem : null}
        canCreate={canCreate}
        unitLabels={unitLabels}
        onOpenChange={setOpen}
        onLink={() => { toast.success("Repuesto catalogado"); router.refresh() }}
      />
    </div>
  )
}
