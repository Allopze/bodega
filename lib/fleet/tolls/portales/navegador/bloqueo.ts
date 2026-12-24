import type { Page, Request } from "patchright"

/** Con lo que responden los portales, o Cloudflare delante de ellos, a una dirección que no quieren atender. */
const RECHAZOS = new Set([403, 429, 451])

/**
 * Vigila si el portal le abre a esta conexión. La función que devuelve dice `true` cuando la última página pedida quedó
 * sin respuesta o fue rechazada. Un firewall que descarta los paquetes se ve igual que un portal caído.
 *
 * Sólo cuentan las páginas que se piden, no los formularios que se envían: una clave rechazada con un 403 no se debe
 * repetir desde otra dirección, porque arriesga bloquear la cuenta.
 */
export function vigilarBloqueo(page: Page): () => boolean {
  let ultima: Request | null = null
  let cerrado = false
  page.on("request", (pedido) => {
    if (!pedido.isNavigationRequest() || pedido.frame() !== page.mainFrame()) return
    ultima = pedido
    cerrado = pedido.method() === "GET"
  })
  page.on("response", (respuesta) => {
    if (respuesta.request() === ultima) cerrado &&= RECHAZOS.has(respuesta.status())
  })
  page.on("requestfailed", (pedido) => {
    // La cancela el propio navegador al irse a otra página o al empezar una descarga.
    if (pedido === ultima && /ABORTED/.test(pedido.failure()?.errorText ?? "")) cerrado = false
  })
  return () => cerrado
}
