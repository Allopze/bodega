"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

interface SwitchProps {
  checked: boolean
  onCheckedChange?: (checked: boolean) => void
  disabled?: boolean
  id?: string
  /** Screen-reader label. */
  label: string
}

/**
 * Interruptor mínimo: una casilla estilizada, sin dependencias externas.
 *
 * UIUX-96: el control mide 36×20 dentro de una etiqueta de ≥44 px —el área
 * táctil no tiene por qué ser del tamaño de la pista—, se anuncia como
 * `role="switch"` con `aria-checked` y muestra el foco del teclado con un
 * anillo de la marca. Sin foco visible, quien navega con Tab no sabía dónde
 * estaba: el `input` es `sr-only` y el anillo tiene que ir en la etiqueta.
 */
export function Switch({ checked, onCheckedChange, disabled, id, label }: SwitchProps) {
  return (
    <label
      className={cn(
        "relative inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-[var(--duration-fast)] ease-out sm:min-h-0",
        "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--color-primary)]",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        className="sr-only"
        checked={checked}
        disabled={disabled}
        onChange={() => onCheckedChange?.(!checked)}
        id={id}
        aria-label={label}
      />
      {/* La pista y la perilla van dentro de un envoltorio fijo: la etiqueta
          crece a 44 px en móvil, la pista sigue midiendo 36×20. */}
      <span
        className={cn(
          "pointer-events-none relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-[var(--duration-fast)] ease-out",
          checked ? "bg-[var(--color-primary)]" : "bg-[var(--color-border-control)]",
          // Sin `opacity-50` propio: la etiqueta ya atenúa todo lo que envuelve
          // y las dos opacidades se multiplicaban (0,5 × 0,5 = 25 %).
        )}
        aria-hidden
      >
        <span
          className={cn(
            "inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform duration-[var(--duration-fast)] ease-out",
            checked ? "translate-x-[18px]" : "translate-x-[3px]",
          )}
        />
      </span>
    </label>
  )
}
