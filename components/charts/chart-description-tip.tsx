"use client"

import { Info } from "@phosphor-icons/react/dist/ssr"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

/**
 * La descripción de un `ChartFrame` en un tablero compacto (`COMPACT_BOARD`), desde `xl`: un ⓘ junto al título que
 * la muestra al pulsar o al enfocar. El texto sigue en el DOM como `sr-only` (lo lee el lector de pantalla junto al
 * título), así que el botón sólo lo duplica para la vista. Aislado en un client component por la hidratación de Radix
 * (ver `KpiCardGlossary`).
 *
 * Es un `Popover` y no un `Tooltip`: el tooltip de Radix no se abre con un toque, así que en una tableta —o con un
 * teléfono de ratón virtual— la salvedad del gráfico («el mes en curso está incompleto», «los 8 equipos con más
 * horas») quedaba inalcanzable (UIUX-161). Y el nombre lleva el título del gráfico: ocho ⓘ iguales en una pantalla
 * no dicen cuál es cuál.
 */
export function ChartDescriptionTip({ description, title }: { description: string; title: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Qué muestra «${title}»`}
          className="hidden size-6 shrink-0 items-center justify-center rounded-md text-[var(--color-text-subtle)] hover:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-primary)] xl:board-compact:inline-flex"
        >
          <Info size={14} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" className="max-w-[18rem] px-3 py-2 text-xs leading-5 text-[var(--color-text)]">
        {description}
      </PopoverContent>
    </Popover>
  )
}
