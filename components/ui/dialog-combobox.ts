/**
 * Foco y Escape de un Dialog o Sheet de Radix. Un combobox del sistema
 * (`Combobox`, `ProductPicker`) dentro de ellos tiene una lista que no es una
 * capa de Radix, así que el diálogo no sabe que existe, y eso rompía dos cosas:
 *
 * - **Autofoco.** Al abrir, Radix enfoca el primer control. Si es un combobox,
 *   su lista se despliega sola (se abre al recibir el foco) y tapa los campos de
 *   abajo y el pie antes de que el usuario haga nada. Ahí el foco va al
 *   contenedor (Radix le pone tabIndex=-1), que además hace que el lector de
 *   pantalla anuncie el título y la descripción.
 * - **Escape.** Radix lo escucha en `document`, en captura, antes que el input:
 *   con la lista abierta, Escape cerraba el diálogo entero —y lo escrito— cuando
 *   sólo se quería cerrar la lista. Ahora la primera Escape cierra la lista y la
 *   segunda el diálogo.
 */

function isOpenCombobox(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && target.getAttribute("role") === "combobox"
    && target.getAttribute("aria-expanded") === "true"
}

/** Como Radix: un ancestro con `display: none` deja fuera al control. */
function isHidden(element: HTMLElement, container: HTMLElement): boolean {
  if (getComputedStyle(element).visibility === "hidden") return true
  for (let node: HTMLElement | null = element; node && node !== container; node = node.parentElement) {
    if (getComputedStyle(node).display === "none") return true
  }
  return false
}

/**
 * Entradas que no son de texto: enfocarlas no es "empezar a escribir", y un
 * formulario cuyo primer control es una casilla tiene su campo útil más abajo.
 */
const NON_TEXT_INPUT_TYPES = new Set(["hidden", "checkbox", "radio", "button", "submit", "reset", "image", "file", "range", "color"])

/** `true` si el control acepta que se escriba o se elija algo ahora mismo. */
function isEditableField(element: HTMLElement): boolean {
  const control = element as HTMLElement & { disabled?: boolean; readOnly?: boolean; type?: string }
  if (control.disabled || control.readOnly || element.hidden) return false
  if (element.getAttribute("aria-disabled") === "true" || element.getAttribute("aria-readonly") === "true") return false
  if (element.tagName === "INPUT" && NON_TEXT_INPUT_TYPES.has(control.type ?? "")) return false
  // `tabIndex=-1` a propósito: el control se declaró fuera del recorrido con Tab.
  return element.tabIndex >= 0
}

/** El primer campo editable y visible del contenido, en orden de documento. */
function firstEditableField(container: HTMLElement): HTMLElement | null {
  for (const element of container.querySelectorAll<HTMLElement>('input, textarea, select, [role="combobox"]')) {
    if (isEditableField(element) && !isHidden(element, container)) return element
  }
  return null
}

/**
 * ¿El puntero principal es preciso (ratón, trackpad)? En un teléfono o una
 * tablet no: ahí enfocar un campo abre el teclado y tapa la mitad del panel
 * antes de que la persona lo haya leído. Sin `matchMedia` (servidor, un jsdom
 * sin simular) se asume escritorio.
 */
function hasFinePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true
  return window.matchMedia("(pointer: fine)").matches
}

/**
 * `onOpenAutoFocus` de Dialog y Sheet. El foco inicial NUNCA cae en la X de
 * cerrar (el autofoco de Radix enfoca el primer control tabulable, y en un
 * panel con la X en el encabezado era ella):
 *
 * - con puntero fino, va al primer campo editable (`input`, `textarea`,
 *   `select`) que no esté deshabilitado ni sea de sólo lectura;
 * - sin campo, con puntero táctil, o si el primer campo es un combobox (su
 *   lista se abriría sola, ver arriba), va al contenedor del panel: no abre el
 *   teclado del teléfono y Tab entra al primer control.
 *
 * Un campo con `autoFocus` ya tiene el foco cuando esto corre y Radix ni lo
 * llama; un `onOpenAutoFocus` del llamador que hace `preventDefault` tampoco
 * llega aquí (lo filtran Dialog y Sheet).
 */
export function focusInitialTarget(event: Event) {
  const container = event.currentTarget
  if (!(container instanceof HTMLElement)) return
  event.preventDefault()
  const field = hasFinePointer() ? firstEditableField(container) : null
  if (field && field.getAttribute("role") !== "combobox") {
    field.focus({ preventScroll: true })
    // Como el autofoco de Radix: al entrar a un campo con valor, queda seleccionado.
    if (field instanceof HTMLInputElement) field.select()
    return
  }
  container.focus({ preventScroll: true })
}

/**
 * `onEscapeKeyDown`: con la lista de un combobox abierta, Escape es suya.
 * Devuelve `true` si la tomó (el diálogo no se cierra).
 */
export function escapeClosesComboboxFirst(event: KeyboardEvent): boolean {
  if (!isOpenCombobox(event.target)) return false
  event.preventDefault()
  return true
}
