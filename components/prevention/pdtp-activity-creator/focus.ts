/**
 * Lleva el foco al primer control con error del formulario, en el orden de la
 * pantalla. Un control con error se marca con `aria-invalid="true"` (lo hace
 * `Field` con su mensaje enlazado por `aria-describedby`) o, si su rol no admite
 * ese atributo, con `data-invalid="true"` (el grupo de `ChoiceChips`).
 *
 * Si el control está dentro de un «Más opciones» plegado, lo abre antes: un
 * control oculto no recibe foco y la persona se quedaba sin saber dónde corregir.
 */

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

export function focusFirstInvalid(root: HTMLElement | null): HTMLElement | null {
  const invalid = root?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')
  if (!invalid) return null
  let details = invalid.closest("details")
  while (details) {
    details.open = true
    details = details.parentElement?.closest("details") ?? null
  }
  // Un grupo (chips, tarjetas) no se enfoca: el foco va a su primer control, o al que ya está en el orden de tabulación.
  const target = invalid.matches(FOCUSABLE)
    ? invalid
    : invalid.querySelector<HTMLElement>('[tabindex="0"]') ?? invalid.querySelector<HTMLElement>(FOCUSABLE)
  // Al centro: el pie fijo del diálogo taparía un campo que quede justo al borde.
  target?.focus({ preventScroll: true })
  target?.scrollIntoView?.({ block: "center" })
  return target
}
