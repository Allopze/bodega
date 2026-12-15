"use client"

import { useEffect, useState } from "react"
import { NOTES_PARAM, validNotesParam } from "@/lib/mantencion/app-links"

/**
 * `/m/mantencion?notas=1` (el aviso de estado de una nota de pedido, F3): abre «Mis notas». Se lee de la URL en el cliente,
 * como `?ot=` y `?corregir=`, para que funcione también con el HTML guardado sin señal. Con `corregir` en la URL el enlace es de
 * la corrección, no de las notas: se devuelve false.
 */
export function readNotesLink(search: string): boolean {
  const params = new URLSearchParams(search)
  if (params.has("corregir")) return false
  return validNotesParam(params.get(NOTES_PARAM))
}

export function useNotesLink(): { linked: boolean; clear: () => void } {
  const [linked, setLinked] = useState(false)
  useEffect(() => { setLinked(readNotesLink(window.location.search)) }, [])
  const clear = () => {
    setLinked(false)
    try {
      const url = new URL(window.location.href)
      url.searchParams.delete(NOTES_PARAM) // sólo `notas`: lo demás de la URL no es de este enlace
      // Se conserva el `history.state` del router: sin `__NA` Next recarga la página al volver por el historial (UI-APP-2).
      window.history.replaceState(window.history.state, "", url.pathname + (url.search || "") + url.hash)
    } catch { /* sin historial */ }
  }
  return { linked, clear }
}
