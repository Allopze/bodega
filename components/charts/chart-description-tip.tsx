"use client"

import { Info } from "@phosphor-icons/react/dist/ssr"
import { Tooltip } from "@/components/ui/tooltip"

/**
 * La descripción de un `ChartFrame` en un tablero compacto (`COMPACT_BOARD`), desde `xl`: un ⓘ junto al título que
 * la muestra al apuntar o al enfocar. El texto sigue en el DOM como `sr-only` (lo lee el lector de pantalla junto al
 * título), así que el botón sólo duplica para la vista. Aislado en un client component por la hidratación de Radix
 * (ver `KpiCardGlossary`).
 */
export function ChartDescriptionTip({ description }: { description: string }) {
  return (
    <Tooltip content={description} side="top" delayDuration={150}>
      <button
        type="button"
        aria-label="Qué muestra este gráfico"
        className="hidden size-6 shrink-0 items-center justify-center rounded-md text-[var(--color-text-subtle)] hover:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-primary)] xl:board-compact:inline-flex"
      >
        <Info size={14} aria-hidden />
      </button>
    </Tooltip>
  )
}
