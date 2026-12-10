import { MetaBadge } from "@/components/states/state-badge"

/**
 * La referencia a SIDREP (declaración de residuos peligrosos) no tiene una cita
 * normativa verificada en la plataforma: igual que los artículos del DS 148/2003 y
 * del DS 298/1994 de esta pantalla, se rotula «Verificar» hasta contrastarla con
 * la fuente. Es un módulo sin «use client» para que la página (servidor) y el
 * diálogo (cliente) compartan el mismo texto.
 */
export const SIDREP_VERIFY_TEXT = "La referencia a SIDREP no tiene una cita normativa verificada en la plataforma: contrástala con la fuente antes de exigir el N° de declaración."

/** Rótulo «Verificar» junto a la referencia SIDREP, una sola vez en la vista de residuos. */
export function SidrepVerifyNote() {
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-subtle)]">
      <MetaBadge meta={{ label: "Verificar", variant: "outline" }} />
      <span>{SIDREP_VERIFY_TEXT}</span>
    </p>
  )
}
