"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { toast } from "@/lib/toast"
import { detectDuplicatesAction } from "./actions"

/**
 * «Buscar posibles duplicados» (UIUX-195).
 *
 * Vivía dentro de `DuplicateReview`, junto a la lista, así que la acción de la
 * página quedaba escondida en el cuerpo y parecía parte de la tabla. Es la
 * acción principal de la pantalla: sube a `PageHeader.actions`, con el estado
 * pendiente de `Button` y el resultado anunciado — antes recargaba sin decir
 * qué había pasado.
 */
export function DetectDuplicatesButton() {
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()

  function run() {
    startTransition(async () => {
      const result = await detectDuplicatesAction()
      if (result.ok) toast.success(result.message ?? "Revisión terminada.")
      else toast.error(result.message ?? "No se pudo revisar. Inténtalo de nuevo.")
      router.refresh()
    })
  }

  return (
    <Button type="button" variant="secondary" loading={pending} onClick={run}>
      Buscar posibles duplicados
    </Button>
  )
}
