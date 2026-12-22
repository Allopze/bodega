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
  // `globals.css` anima la apertura: en el primer cuadro el contenido sigue oculto y el navegador ignora el
  // foco y el desplazamiento. Lo que se abre aquí se abre de una; al final recupera su animación.
  const opened: HTMLDetailsElement[] = []
  let details = invalid.closest("details")
  while (details) {
    if (!details.open) {
      if (!details.hasAttribute("data-no-motion")) {
        details.setAttribute("data-no-motion", "")
        opened.push(details)
      }
      details.open = true
    }
    details = details.parentElement?.closest("details") ?? null
  }
  // Un grupo (chips, tarjetas) no se enfoca: el foco va a su primer control, o al que ya está en el orden de tabulación.
  const target = invalid.matches(FOCUSABLE)
    ? invalid
    : invalid.querySelector<HTMLElement>('[tabindex="0"]') ?? invalid.querySelector<HTMLElement>(FOCUSABLE)
  // Al centro: el pie fijo del diálogo taparía un campo que quede justo al borde.
  target?.focus({ preventScroll: true })
  target?.scrollIntoView?.({ block: "center" })
  for (const block of opened) block.removeAttribute("data-no-motion")
  return target
}
