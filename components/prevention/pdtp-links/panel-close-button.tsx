"use client"

import { X } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { SheetClose } from "@/components/ui/sheet"

/**
 * La «X» de cerrar de los paneles de vinculación, con blanco táctil de 44 px.
 *
 * `SheetCloseButton` mide 28 px desde `sm:` y una tablet entra ahí. Esta usa el `Button` compartido
 * (`icon-sm`: 44 px con puntero táctil, 30 px con ratón) sobre el `SheetClose` del primitivo: el
 * mismo cierre, foco y teclado, con el tamaño correcto.
 */
export function PanelCloseButton() {
  return (
    <SheetClose asChild>
      <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 text-[var(--color-text-subtle)]" aria-label="Cerrar">
        <X size={16} weight="bold" aria-hidden />
      </Button>
    </SheetClose>
  )
}
