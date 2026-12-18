/**
 * Aviso para lectores de pantalla desde cualquier componente («Guardado», «Copiado»).
 *
 * Una sola región `aria-live` en `document.body`, fuera de todo botón: ARIA trata el contenido de un
 * `<button>` como presentacional, así que una región `role="status"` DENTRO del botón no se anuncia
 * de forma fiable, y además su texto se sumaba al nombre del botón («Guardar Guardado»).
 *
 * El texto se vacía y se vuelve a poner en el siguiente cuadro: así un segundo «Guardado» igual al
 * anterior también se anuncia. Fuera del navegador no hace nada.
 */
const REGION_ID = "chome-live-announcer"

function region(): HTMLElement | null {
  if (typeof document === "undefined") return null
  let el = document.getElementById(REGION_ID)
  if (!el) {
    el = document.createElement("div")
    el.id = REGION_ID
    el.setAttribute("role", "status")
    el.setAttribute("aria-live", "polite")
    el.setAttribute("aria-atomic", "true")
    // Equivalente a `sr-only` sin depender de que Tailwind haya generado la clase.
    Object.assign(el.style, {
      position: "absolute",
      width: "1px",
      height: "1px",
      padding: "0",
      margin: "-1px",
      overflow: "hidden",
      clip: "rect(0, 0, 0, 0)",
      whiteSpace: "nowrap",
      border: "0",
    })
    document.body.appendChild(el)
  }
  return el
}

export function announce(message: string): void {
  const el = region()
  if (!el) return
  el.textContent = ""
  const set = () => { el.textContent = message }
  if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(set)
  else set()
}

/** Para pruebas: el texto que la región tiene ahora. */
export function currentAnnouncement(): string {
  return (typeof document !== "undefined" && document.getElementById(REGION_ID)?.textContent) || ""
}
