"use client"

import * as React from "react"
import type { ReactNode } from "react"
import { CaretDown } from "@phosphor-icons/react"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

/**
 * La tarjeta de sección de la ficha (`SectionCard`: mismo marco y título) que en el teléfono se puede plegar.
 * `startFolded` la abre plegada bajo `md`; en escritorio siempre se ve entera y no hay botón. Sin JavaScript de
 * medición: mientras nadie la toca, el estado lo decide el CSS (`hidden md:block`), así que el servidor y el cliente
 * dibujan lo mismo y no salta al hidratar. Tocar «Ver» / «Ocultar» fija el estado.
 */
export function PhoneFoldCard({ title, startFolded, children }: { title: string; startFolded: boolean; children: ReactNode }) {
  const [open, setOpen] = React.useState<boolean | null>(null)
  const expanded = open ?? !startFolded
  const contentId = React.useId()
  return (
    <Card className="p-5 shadow-xs">
      <div className={cn("flex items-center justify-between gap-3", expanded ? "mb-3" : "md:mb-3")}>
        <h2 className="text-h3 text-[var(--color-text)]">{title}</h2>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={contentId}
          // El nombre empieza con el texto visible («Ver» / «Ocultar») y dice qué se abre.
          aria-label={`${expanded ? "Ocultar" : "Ver"} ${title.toLowerCase()}`}
          onClick={() => setOpen(!expanded)}
          className="-my-2.5 -mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-[var(--color-primary-ink)] md:hidden"
        >
          {expanded ? "Ocultar" : "Ver"}
          <CaretDown size={14} aria-hidden className={cn("transition-transform", expanded && "rotate-180")} />
        </button>
      </div>
      <div id={contentId} className={expanded ? undefined : "hidden md:block"}>{children}</div>
    </Card>
  )
}
