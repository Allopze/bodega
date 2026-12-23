"use client"

import * as React from "react"
import { Checkbox } from "@/components/ui/checkbox"

type TouchCheckboxProps = Omit<React.ComponentProps<typeof Checkbox>, "id"> & {
  /**
   * Por qué la casilla está deshabilitada, en texto. Se lee junto a la casilla (`aria-describedby`)
   * y no sólo en un `title`, que no existe en táctil ni para un lector de pantalla.
   */
  disabledReason?: string | null
}

/**
 * Una casilla con área de toque de 44 px en pantallas táctiles, sin cambiar la de escritorio.
 *
 * `Checkbox` mide 24 px desde `sm:` (una tablet entra ahí) y su etiqueta no se puede agrandar sin
 * tocar el primitivo, que usan cientos de pantallas. En su lugar se superpone una etiqueta
 * invisible que, sólo con puntero táctil (`pointer-coarse:`), ensancha el blanco: pulsarla marca la
 * casilla, igual que pulsar la propia.
 */
export function TouchCheckbox({ disabledReason, disabled, ...props }: TouchCheckboxProps) {
  const id = React.useId()
  const reasonId = `${id}-reason`
  return (
    <span className="relative inline-flex shrink-0">
      <Checkbox
        {...props}
        id={id}
        disabled={disabled}
        aria-describedby={disabled && disabledReason ? reasonId : props["aria-describedby"]}
      />
      {!disabled && (
        <label htmlFor={id} aria-hidden className="absolute -inset-x-2.5 -inset-y-3 hidden pointer-coarse:block" />
      )}
      {disabled && disabledReason && <span id={reasonId} className="sr-only">{disabledReason}</span>}
    </span>
  )
}
