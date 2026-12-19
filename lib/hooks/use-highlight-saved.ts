"use client"

import { useCallback } from "react"
import { useRouter } from "next/navigation"
import { currentUrlWithHighlight } from "@/lib/navigation/highlight-param"

/**
 * «Aquí quedó» para el diálogo o la hoja de alta/edición que se cierra sobre la lista que la abrió:
 * `highlightSaved(id)` navega a la misma URL (con sus filtros) más `?resaltar=<id>` y `DataTable`
 * marca esa fila, la trae a la vista y limpia el parámetro (DESIGN.md § Motion › Piezas).
 *
 * Llámalo DESPUÉS de cerrar y de avisar con `toast.success`, y sin `router.refresh()` a continuación:
 * si la acción ya hizo `revalidatePath`, la navegación trae los datos nuevos, y en este Next un
 * `history.replaceState` (lo que hace `DataTable` al limpiar el parámetro) seguido de un refresco
 * doble recarga el documento entero. Sin `id` (una acción que no lo devolvió) no hace nada.
 *
 * Sólo donde la lista de destino es un `DataTable` cuya clave de fila (`getRowKey` o `row.id`) es
 * ese mismo id: en otra tabla, o en una ficha, el parámetro no lo lee nadie y queda en la barra.
 * Si el flujo termina en la ficha del registro, no aplica.
 */
export function useHighlightSaved(): (id: unknown) => void {
  const router = useRouter()
  return useCallback(
    (id: unknown) => {
      if (typeof id !== "string" || !id) return
      // `scroll: false`: la fila se trae a la vista sola (`markHighlighted`), y sólo si no se ve.
      router.replace(currentUrlWithHighlight(id), { scroll: false })
    },
    [router],
  )
}
