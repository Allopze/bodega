import * as React from "react"

/**
 * Retorno de foco al cerrar un Dialog o Sheet (WCAG 2.4.3).
 *
 * Radix, al cerrar un diálogo modal, hace `preventDefault` y enfoca
 * `context.triggerRef`. Ese ref sólo existe si el diálogo se abrió con un
 * `DialogTrigger`/`SheetTrigger`; la mayoría de las pantallas lo abren con un
 * botón propio y el estado `open` controlado, así que `triggerRef` es null y el
 * foco caía en `<body>` (medido en TIUX-24: tras Esc, `activeElement` era
 * BODY). Aquí se recuerda dónde estaba el foco antes de entrar al diálogo y se
 * le devuelve al cerrar.
 *
 * "Dónde estaba" se fija cuando el foco entra al contenido, no al cerrar: al
 * cerrar, el `autoFocus` del propio diálogo (un campo de motivo) ya no existe, y
 * Radix desmonta el contenido de forma diferida, cuando el foco pudo haber
 * cambiado de sitio. Al entrar, el emisor del foco (`relatedTarget`) es el
 * disparador; si no lo hay (un clic en Safari no enfoca el botón), se usa el
 * último control fuera de los diálogos que recibió un puntero o el foco.
 *
 * Respeta al llamador: si su `onCloseAutoFocus` ya hizo `preventDefault`
 * (p. ej. `ConfirmDialog.returnFocusRef`) no se toca nada. Si el elemento ya
 * no está en el DOM o no se puede enfocar, queda el comportamiento de Radix.
 */
export function useReturnFocus(
  onOpenAutoFocus?: (event: Event) => void,
  onCloseAutoFocus?: (event: Event) => void,
) {
  const previous = React.useRef<HTMLElement | null>(null)

  const handleOpen = React.useCallback((event: Event) => {
    // Radix sólo llama a esto cuando el foco no está ya dentro del contenido.
    previous.current = outsideTriggerOf(document.activeElement) ?? lastOutsideControl()
    onOpenAutoFocus?.(event)
  }, [onOpenAutoFocus])

  const handleFocusCapture = React.useCallback((event: React.FocusEvent<Element>) => {
    if (previous.current) return
    previous.current = outsideTriggerOf(event.relatedTarget) ?? lastOutsideControl()
  }, [])

  const handleClose = React.useCallback((event: Event) => {
    onCloseAutoFocus?.(event)
    const target = previous.current
    previous.current = null
    if (event.defaultPrevented || !target || !target.isConnected) return
    event.preventDefault()
    target.focus()
  }, [onCloseAutoFocus])

  return { onOpenAutoFocus: handleOpen, onFocusCapture: handleFocusCapture, onCloseAutoFocus: handleClose }
}

const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]'

/** El control fuera de los diálogos al que volvería el foco; null si no hay uno válido. */
function outsideTriggerOf(candidate: EventTarget | Element | null | undefined): HTMLElement | null {
  if (!(candidate instanceof HTMLElement) || candidate === document.body) return null
  if (!candidate.isConnected || candidate.closest(DIALOG_SELECTOR)) return null
  return menuTriggerOf(candidate) ?? candidate
}

/** Último control fuera de los diálogos que recibió el foco o un puntero. */
let lastOutside: HTMLElement | null = null

function lastOutsideControl(): HTMLElement | null {
  return lastOutside?.isConnected ? lastOutside : null
}

/** Lo que un clic deja enfocado. Sin `[tabindex]`: un contenedor con tabindex=-1 no es un disparador. */
const CONTROL_SELECTOR = [
  "button", "a[href]", "input", "select", "textarea", "summary",
  '[role="button"]', '[role="menuitem"]', '[role="tab"]', '[role="checkbox"]', '[role="switch"]', '[role="option"]',
].join(", ")

function remember(control: Element | null) {
  // Los guardas de foco de Radix (spans con tabindex) no son destino.
  if (control instanceof HTMLElement && control.hasAttribute("data-radix-focus-guard")) return
  const target = outsideTriggerOf(control)
  if (target) lastOutside = target
}

if (typeof document !== "undefined") {
  document.addEventListener("focusin", (event) => remember(event.target instanceof Element ? event.target : null), true)
  document.addEventListener("pointerdown", (event) => {
    remember(event.target instanceof Element ? event.target.closest(CONTROL_SELECTOR) : null)
  }, true)
}

/**
 * Si el diálogo se abrió desde un ítem de menú ("Más acciones → Corregir
 * estado…"), el ítem desaparece al cerrarse el menú y al cerrar el diálogo ya
 * no hay a quién volver: el foco caía en `<body>`. El menú de Radix rotula su
 * contenido con `aria-labelledby` = id del botón que lo abrió; ése es el
 * destino que el usuario reconoce.
 */
function menuTriggerOf(element: HTMLElement): HTMLElement | null {
  const menu = element.closest<HTMLElement>('[role="menu"]')
  const triggerId = menu?.getAttribute("aria-labelledby")
  const trigger = triggerId ? document.getElementById(triggerId) : null
  return trigger instanceof HTMLElement ? trigger : null
}
