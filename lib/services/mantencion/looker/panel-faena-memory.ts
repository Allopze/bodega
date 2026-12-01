/**
 * La faena que la persona eligió en el Panel de mantención, recordada entre visitas (crítica 2026-12-01, cuarta tanda,
 * punto 8). Sin `faena` en la URL, el Panel abre con la última que eligió. Es una cookie propia del Panel, como la del
 * período de Combustible (`lib/combustibles/period/cookie.ts`): sólo una preferencia de la vista, nunca autorización.
 *
 * Quien escribe la cookie es el navegador (`rememberPanelFaena`, al cambiar el filtro); quien la lee es el servidor, que
 * vuelve a validar cada faena contra el alcance de quien mira (`loadPanelWorksites`). Una faena fuera de ese alcance se
 * ignora. Elegir «Todas» borra la cookie: sin ella, la URL sin faena abre todas.
 *
 * Este módulo no importa nada de servidor ni de base de datos: lo usan la página (server) y la barra de filtros (client).
 */

export const PANEL_FAENA_COOKIE = "chome_mant_panel_faena"
export const PANEL_FAENA_COOKIE_PATH = "/mantencion/panel"
/** Un mes: es una preferencia de la vista, no una sesión. */
export const PANEL_FAENA_COOKIE_MAX_AGE = 30 * 24 * 60 * 60

/** Cuántas faenas se recuerdan como máximo: el filtro es múltiple, pero una cookie no necesita más. */
const MAX_REMEMBERED = 20
/** Un id de faena es un uuid o un código corto; cualquier otra cosa en la cookie se descarta sin mirarla más. */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** Las faenas de la cookie, limpias: sin repetidos, sin vacíos ni caracteres raros, y con tope. */
export function parsePanelFaenaCookie(raw: string | null | undefined): string[] {
  if (!raw) return []
  let text: string
  try {
    text = decodeURIComponent(raw)
  } catch {
    return []
  }
  const seen = new Set<string>()
  for (const part of text.split(",")) {
    const id = part.trim()
    if (ID_PATTERN.test(id)) seen.add(id)
    if (seen.size >= MAX_REMEMBERED) break
  }
  return [...seen]
}

/** Escribe (o borra, con `[]`) la cookie desde el navegador. Sin `document` (servidor, pruebas) no hace nada. */
export function rememberPanelFaena(faenas: readonly string[]): void {
  if (typeof document === "undefined") return
  const ids = faenas.filter((id) => ID_PATTERN.test(id)).slice(0, MAX_REMEMBERED)
  const attrs = `Path=${PANEL_FAENA_COOKIE_PATH}; SameSite=Lax`
  if (ids.length === 0) {
    document.cookie = `${PANEL_FAENA_COOKIE}=; ${attrs}; Max-Age=0`
    return
  }
  document.cookie = `${PANEL_FAENA_COOKIE}=${encodeURIComponent(ids.join(","))}; ${attrs}; Max-Age=${PANEL_FAENA_COOKIE_MAX_AGE}`
}

/** La URL del Panel con `faena` puesta y el resto de los parámetros intactos (lo usa la página al abrir sin faena). */
export function withRememberedFaenaHref(pathname: string, raw: Record<string, string | string[] | undefined>, faenas: readonly string[]): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(raw)) {
    if (key === "faena") continue
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, item)
  }
  params.set("faena", faenas.join(","))
  return `${pathname}?${params.toString()}`
}
