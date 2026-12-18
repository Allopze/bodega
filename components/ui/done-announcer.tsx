"use client"

import * as React from "react"
import { announce } from "@/lib/a11y/announce"

/**
 * Anuncia `label` al lector de pantalla cuando `active` pasa a `true` (el «✓ Guardado» de `Button`).
 * No pinta nada: vive aparte para que `Button` siga siendo importable desde Server Components, y
 * anuncia por la región global de `lib/a11y/announce.ts` porque una región dentro del `<button>` no
 * se anuncia de forma fiable.
 */
export function DoneAnnouncer({ active, label }: { active: boolean; label: string }) {
  React.useEffect(() => {
    if (active) announce(label)
  }, [active, label])
  return null
}
