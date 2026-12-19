import { HIGHLIGHT_MS } from "@/lib/motion"

/**
 * «Aquí quedó»: tras crear o editar algo, la acción lleva a la lista con `?resaltar=<id>` y la fila
 * (o la tarjeta móvil) de ese registro parpadea con el tinte de la marca durante `HIGHLIGHT_MS`
 * (DESIGN.md § Motion). `DataTable` lee el parámetro, marca la fila, la trae a la vista y limpia la URL.
 *
 * Sin `"use client"`: `withHighlight` lo llaman Server Actions y páginas de servidor. Lo que toca
 * `window` o el DOM sólo corre desde efectos del cliente.
 */
export const HIGHLIGHT_PARAM = "resaltar"

/** Atributo con el que `app/globals.css` dispara la animación `row-highlight`. */
export const HIGHLIGHT_ATTR = "data-highlight"

/** Separa `ruta?query#hash` sin parsear: así lo que no se toca queda byte a byte como llegó. */
function splitUrl(url: string): { path: string; query: string; hash: string } {
  const hashAt = url.indexOf("#")
  const hash = hashAt === -1 ? "" : url.slice(hashAt)
  const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt)
  const queryAt = beforeHash.indexOf("?")
  if (queryAt === -1) return { path: beforeHash, query: "", hash }
  return { path: beforeHash.slice(0, queryAt), query: beforeHash.slice(queryAt + 1), hash }
}

/** Los pares de la query sin el de `resaltar` (que se reemplaza o se quita). */
function pairsWithoutHighlight(query: string): string[] {
  return query.split("&").filter((pair) => {
    if (!pair) return false
    const name = pair.split("=", 1)[0] ?? ""
    try {
      return decodeURIComponent(name) !== HIGHLIGHT_PARAM
    } catch {
      return true
    }
  })
}

/**
 * `url` con `?resaltar=<id>`: agrega el parámetro o reemplaza el que ya traía, y conserva el resto
 * de la query (con su orden y codificación) y el hash.
 *
 * @example withHighlight("/solicitudes?estado=abierta#lista", "SOL-12") // "/solicitudes?estado=abierta&resaltar=SOL-12#lista"
 */
export function withHighlight(url: string, id: string): string {
  const { path, query, hash } = splitUrl(url)
  const pairs = [...pairsWithoutHighlight(query), `${HIGHLIGHT_PARAM}=${encodeURIComponent(id)}`]
  return `${path}?${pairs.join("&")}${hash}`
}

/**
 * La URL que se está viendo (ruta, query y hash) con `?resaltar=<id>`: para el diálogo o la hoja de
 * alta o edición que se cierra sobre la misma lista (`useHighlightSaved`). Conserva los filtros y la
 * página de la lista. Sólo en el cliente, desde un manejador de evento o un efecto.
 */
export function currentUrlWithHighlight(id: string): string {
  const { pathname, search, hash } = window.location
  return withHighlight(`${pathname}${search}${hash}`, id)
}

/** `url` sin el parámetro `resaltar`; si era lo único de la query, sin `?`. */
export function withoutHighlight(url: string): string {
  const { path, query, hash } = splitUrl(url)
  const pairs = pairsWithoutHighlight(query)
  return `${path}${pairs.length > 0 ? `?${pairs.join("&")}` : ""}${hash}`
}

/**
 * El id a resaltar que trae la URL, o `null`. Acepta lo que devuelve `useSearchParams()` (o `null`,
 * como en las pruebas que lo simulan sin parámetros) y un `URLSearchParams` cualquiera.
 */
export function readHighlightId(searchParams: { get(name: string): string | null } | null | undefined): string | null {
  const value = searchParams?.get?.(HIGHLIGHT_PARAM)
  return value ? value : null
}

/**
 * Quita `?resaltar=` de la barra de direcciones con `history.replaceState`: sin ida al servidor, sin
 * entrada nueva en el historial y sin `router.refresh` (en este Next, un `replaceState` seguido de
 * `revalidatePath` + `router.refresh` recarga el documento entero). Next sincroniza `replaceState` con
 * `useSearchParams`. Se pasa `window.history.state` para no borrar lo que el router guarda ahí.
 * Si la URL no trae el parámetro, no hace nada.
 */
export function clearHighlightParam(): void {
  if (typeof window === "undefined") return
  const { pathname, search, hash } = window.location
  const current = `${pathname}${search}${hash}`
  const next = withoutHighlight(current)
  if (next === current) return
  window.history.replaceState(window.history.state, "", next)
}

/**
 * Marca `element` con `data-highlight`, lo trae a la vista y quita la marca cuando termina la
 * animación. Devuelve la función que cancela y la quita antes de tiempo (desmontaje).
 *
 * `block: "nearest"`: si la fila ya se ve, no se mueve nada; si no, la página se desplaza lo justo.
 */
export function markHighlighted(element: Element): () => void {
  element.setAttribute(HIGHLIGHT_ATTR, "")
  if (typeof element.scrollIntoView === "function") element.scrollIntoView({ block: "nearest" })
  const timer = window.setTimeout(() => element.removeAttribute(HIGHLIGHT_ATTR), HIGHLIGHT_MS + 100)
  return () => {
    window.clearTimeout(timer)
    element.removeAttribute(HIGHLIGHT_ATTR)
  }
}
