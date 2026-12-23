/**
 * Enfoca un control y lo deja a la vista aunque esté dentro de un `<details>` plegado.
 *
 * `globals.css` anima la apertura: mientras el alto crece, el contenido sigue oculto o recortado y el
 * navegador ignora el foco y el desplazamiento. Por eso los `<details>` que lo contienen quedan sin
 * animación (`data-no-motion`) mientras se enfoca, y después la recuperan. También los que ya están
 * abiertos: la propia pantalla pudo abrirlos un instante antes y seguir a medio camino (`globals.css`
 * cancela esa apertura con `transition: none`).
 *
 * `scrollTarget` es lo que se lleva al centro cuando no es el control mismo (un grupo Sí/No completo).
 */
export function focusInDetails(target: HTMLElement, scrollTarget: HTMLElement = target): void {
  const paused: HTMLDetailsElement[] = []
  let details = target.closest("details")
  while (details) {
    if (!details.hasAttribute("data-no-motion")) {
      details.setAttribute("data-no-motion", "")
      paused.push(details)
    }
    if (!details.open) details.open = true
    details = details.parentElement?.closest("details") ?? null
  }
  target.focus({ preventScroll: true })
  // Al centro: un pie fijo taparía un campo que quede justo al borde.
  scrollTarget.scrollIntoView?.({ block: "center" })
  for (const block of paused) block.removeAttribute("data-no-motion")
}
