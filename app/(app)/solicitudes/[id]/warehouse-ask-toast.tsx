"use client"

import * as React from "react"
import { toast } from "@/lib/toast"
import { WAREHOUSE_ASK_FLASH, type WarehouseAskFlash } from "../warehouse-ask-flash"

/**
 * Confirma al llegar a la ficha lo que la persona acababa de pedir con «Pedir entrega a bodega» (F110). Sólo avisa: no altera la URL
 * (un `replaceState` aquí hacía que dos refrescos seguidos, el de una acción y el de la pantalla, recargaran el documento entero).
 * Un aviso por solicitud y pestaña: recargar la ficha con la marca todavía en la URL no lo repite.
 */
export function WarehouseAskToast({ flash, requestId }: { flash: WarehouseAskFlash | null; requestId: string }) {
  React.useEffect(() => {
    if (!flash) return
    const key = `chome:bodega-ask:${requestId}:${flash}`
    try {
      if (window.sessionStorage.getItem(key)) return
      window.sessionStorage.setItem(key, "1")
    } catch { /* sin sessionStorage: se avisa igual */ }
    const { tone, message } = WAREHOUSE_ASK_FLASH[flash]
    if (tone === "success") toast.success(message)
    else toast.warning(message)
  }, [flash, requestId])
  return null
}
