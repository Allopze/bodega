/**
 * `true` si el enlace sólo cambia la query o el hash de la página en que ya se
 * está: es un cambio de vista (período, pestaña, filtro), no una navegación. Sin
 * pathname conocido (fuera de la app, en pruebas) no se supone nada.
 *
 * Lo usan `SegmentedControl` (para no llenar el historial ni volver al inicio) y
 * la barra de navegación (que no arranca por un cambio de filtro).
 */
export function staysOnPage(href: string, pathname: string | null): boolean {
  if (!pathname) return false
  try {
    const current = new URL(pathname, "http://localhost")
    const target = new URL(href, `http://localhost${pathname}`)
    return target.origin === current.origin && target.pathname === current.pathname
  } catch {
    return false
  }
}
