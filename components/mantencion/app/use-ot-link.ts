"use client"

import { useEffect, useState } from "react"
import { validOtParam } from "@/lib/mantencion/app-links"

/**
 * `/m/mantencion?ot=<uuid>` (el aviso de «te asignaron una OT»): abre esa OT. Se lee de la URL en el cliente, como
 * `?corregir=`, para que funcione también con el HTML guardado sin señal. Con `corregir` en la URL el `ot=` es de la
 * corrección (ver `use-correction-link.ts`), no una apertura de OT: se devuelve null.
 */
export function readOtLink(search: string): string | null {
  const params = new URLSearchParams(search)
  if (params.has("corregir")) return null
  return validOtParam(params.get("ot"))
}

export function useOtLink(): { otId: string | null; clear: () => void } {
  const [otId, setOtId] = useState<string | null>(null)
  useEffect(() => { setOtId(readOtLink(window.location.search)) }, [])
  const clear = () => {
    setOtId(null)
    try {
      const url = new URL(window.location.href)
      url.searchParams.delete("ot") // sólo `ot`: lo demás de la URL no es de este enlace
      // Se conserva el `history.state` del router: sin `__NA` Next recarga la página al volver por el historial (UI-APP-2).
      window.history.replaceState(window.history.state, "", url.pathname + (url.search || "") + url.hash)
    } catch { /* sin historial */ }
  }
  return { otId, clear }
}
