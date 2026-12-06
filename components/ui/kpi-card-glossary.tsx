"use client"

import * as React from "react"
import { Info } from "@phosphor-icons/react/dist/ssr"
import { Tooltip } from "@/components/ui/tooltip"

/**
 * Botón de glosario de un KPI. Separado del `KpiCard` principal porque Radix
 * `Tooltip` monta estado (open/close) y, cuando se renderiza desde un Server
 * Component, dispara un `Hydration failed because the server rendered HTML
 * didn't match the client`: el span con `onPointerMove` y `onPointerLeave`
 * sólo existe en el árbol del cliente, y React 19 lo compara byte a byte con
 * lo que produjo el server.
 *
 *   - Server output: `<span class="cursor-help">…</span>`
 *   - Client output: `<span … onPointerMove={…} onPointerLeave={…} …>`
 *
 * Al aislar el Tooltip en un Client Component, el límite cliente/servidor cae
 * justo en este span. El server emite el placeholder con `suppressHydrationWarning`
 * (los handlers los añade React al hidratar) y el cliente los monta después.
 *
 * UIUX-51: el disparador era un `<span>` sin `tabindex` ni nombre, y la
 * definición sólo existía en el DOM al abrir el tooltip —fuera del alcance del
 * teclado, del tacto y del lector de pantalla—. Ahora recibe foco, se nombra
 * («Qué mide «Gasto»») y la definición vive siempre en el árbol de
 * accesibilidad por `aria-describedby`, además de en el tooltip.
 *
 * No se usa un `<button>` porque el tile puede venir envuelto en el enlace
 * principal del `KpiCard` y un control interactivo dentro de `<a>` es HTML
 * inválido (el mismo motivo de la regla de `secondaryAction` superpuesta).
 */
export function KpiCardGlossary({ content, label }: { content: string; label?: string }) {
  const descriptionId = React.useId()

  return (
    <>
      <Tooltip content={content} side="top">
        <span
          tabIndex={0}
          role="note"
          aria-label={label ? `Qué mide «${label}»` : "Qué mide esta cifra"}
          aria-describedby={descriptionId}
          className="inline-flex cursor-help items-center rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] focus-visible:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          suppressHydrationWarning
        >
          <Info size={14} aria-hidden />
        </span>
      </Tooltip>
      <span id={descriptionId} className="sr-only">{content}</span>
    </>
  )
}
