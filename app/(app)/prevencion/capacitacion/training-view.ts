import type { TrainingOccurrenceStatusFilter } from "@/lib/services/prevention-training-occurrences"

/**
 * El contrato de URL de la pestaña de estado de `/prevencion/capacitacion`.
 *
 * Es un módulo propio, sin React ni base de datos, porque lo leen DOS lados que
 * deben coincidir letra por letra: la página (servidor) traduce `?estado=` al
 * filtro de la consulta y la lista (cliente) arma las pestañas con los mismos
 * valores. Si cada uno llevara su propia tabla, una pestaña podría escribir un
 * valor que la página no entiende, y la lista caería en silencio a «Pendientes».
 *
 * «Pendientes» es la vista por omisión y por eso su valor es vacío: la pestaña
 * activa sin `estado` en la URL es la primera. `StageTabs` borra el parámetro
 * al elegirla.
 */
export const TRAINING_STATUS_TABS = [
  { value: "", status: "pending", label: "Pendientes" },
  { value: "hecha", status: "completed", label: "Hechas" },
  { value: "no_hecha", status: "not_completed", label: "No hechas" },
  { value: "no_aplica", status: "not_applicable", label: "No aplican" },
  { value: "todas", status: "all", label: "Todas" },
] as const satisfies ReadonlyArray<{ value: string; status: TrainingOccurrenceStatusFilter; label: string }>

/** Valor de `?estado=` que muestra todo el año: lo que escribe una celda del calendario. */
export const TRAINING_ALL_STATUS_PARAM = "todas"

export type TrainingStatusParam = (typeof TRAINING_STATUS_TABS)[number]["value"]

/**
 * `?estado=` → filtro de la consulta. Ausente o vacío es «Pendientes»; un valor
 * que no es ninguna pestaña (`pendiente`, texto a mano) también, y `known` lo
 * dice para que la página lo normalice en vez de dejar la URL sin pestaña activa.
 */
export function parseTrainingStatusParam(raw: string | string[] | undefined): {
  status: TrainingOccurrenceStatusFilter
  known: boolean
} {
  // Sin `trim`: la pestaña compara el valor literal de la URL, así que un valor
  // con espacios no puede contar como conocido y dejar la pantalla sin pestaña activa.
  const value = (Array.isArray(raw) ? raw[0] : raw) ?? ""
  const tab = TRAINING_STATUS_TABS.find((candidate) => candidate.value === value)
  return tab ? { status: tab.status, known: true } : { status: "pending", known: false }
}

/**
 * «Programa anual 2026 · versión 1»: lo que dice el rótulo del catálogo en
 * pantalla. El identificador (`programa-capacitacion-2026-v1`) es un slug de
 * base de datos y no se le muestra a nadie. Recibe la versión en vez de
 * consultarla para que la lista de cliente no arrastre el catálogo entero
 * (cientos de filas de datos) sólo por un número de versión.
 */
export function programVersionLabel(year: number, catalogVersion: string): string {
  const version = /-v(\d+)$/.exec(catalogVersion)?.[1]
  return version ? `Programa anual ${year} · versión ${version}` : `Programa anual ${year}`
}

/**
 * PER-17: el filtro «Tipo» de la lista. `?tipo=` vacío o desconocido no filtra.
 * Es el mismo contrato en servidor (página) y cliente (el `Select`).
 */
export const TRAINING_TYPE_OPTIONS = [
  { value: "curso", itemType: "course", label: "Capacitaciones" },
  { value: "campana", itemType: "campaign", label: "Campañas" },
] as const

export function parseTrainingTypeParam(raw: string | string[] | undefined): "course" | "campaign" | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw
  return TRAINING_TYPE_OPTIONS.find((option) => option.value === value)?.itemType
}

/** «charla 2 de 5» → 2; el resto del catálogo no es una charla. */
const CHARLA_PATTERN = /\(charla (\d+) de (\d+)\)\s*$/i

export interface CatalogGroup<T> {
  code: string
  /** «Charla 2 de 5» para las charlas de seguridad (N°38); el código para el resto. */
  label: string
  rows: T[]
}

/**
 * PER-17: las cinco charlas semanales (CAP-22 a CAP-26) llenaban la lista con
 * cientos de tarjetas casi idénticas. Se separan en un bloque por charla del
 * catálogo; todo lo demás queda en su orden, sin agrupar. Conserva el orden del
 * servidor dentro de cada bloque.
 */
export function splitCharlasByCatalog<T extends { code: string; title: string; pdtpActivityNumbers: number[] }>(rows: readonly T[]): {
  others: T[]
  charlas: CatalogGroup<T>[]
} {
  const others: T[] = []
  const groups = new Map<string, CatalogGroup<T>>()
  for (const row of rows) {
    const match = row.pdtpActivityNumbers.includes(38) ? CHARLA_PATTERN.exec(row.title) : null
    if (!match) {
      others.push(row)
      continue
    }
    const group = groups.get(row.code) ?? { code: row.code, label: `Charla ${match[1]} de ${match[2]}`, rows: [] }
    group.rows.push(row)
    groups.set(row.code, group)
  }
  return { others, charlas: [...groups.values()].sort((a, b) => a.code.localeCompare(b.code)) }
}

/* ── Vistas de la página: «Control anual» y «Cursos» ──────────────────────── */

const BASE_PATH = "/prevencion/capacitacion"

/**
 * `?vista=`: la página tiene dos lecturas del mismo módulo. «Control anual» es
 * la de siempre (calendario, actividades por faena y personas sin curso) y es la
 * que abre sin parámetro; «Cursos» es el catálogo de cursos del año, donde se
 * crean y se vinculan al programa preventivo.
 */
export const TRAINING_VIEWS = [
  { value: "control", label: "Control anual" },
  { value: "cursos", label: "Cursos" },
] as const

export type TrainingView = (typeof TRAINING_VIEWS)[number]["value"]

export function parseTrainingViewParam(raw: string | string[] | undefined): TrainingView {
  const value = Array.isArray(raw) ? raw[0] : raw
  return value === "cursos" ? "cursos" : "control"
}

/** Enlace de una pestaña de vista: conserva el año y suelta el resto (filtros de la otra vista). */
export function trainingViewHref(view: TrainingView, year: number): string {
  const query = new URLSearchParams()
  if (view === "cursos") query.set("vista", "cursos")
  query.set("year", String(year))
  return `${BASE_PATH}?${query.toString()}`
}

/**
 * `?curso=` abre la ficha de un curso. En «Control anual», `?curso=vencen` ya
 * significa otra cosa (incluir a quienes vencen en 60 días): ese valor nunca es
 * un id de curso y no abre nada.
 */
export function parseCourseParam(raw: string | string[] | undefined | null): string | null {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim()
  if (!value || value === "vencen" || value.length > 200) return null
  return value
}

/**
 * `?volver=`: a dónde ofrecer «Volver al programa preventivo» cuando quien creó
 * el curso venía de armar una actividad del programa. Sólo rutas internas de la
 * propia plataforma: un enlace externo o con esquema se descarta, así que la
 * URL no sirve para sacar a nadie del sitio.
 */
export function safeReturnHref(raw: string | string[] | undefined | null): string | null {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim()
  if (!value || value.length > 600) return null
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return null
  if (value.startsWith("/api/")) return null
  return value
}

/**
 * La URL actual con unos parámetros cambiados: `null` borra, un texto fija.
 * La página de la lista de cursos se suelta siempre que cambia lo que se mira.
 */
export function withTrainingParams(
  current: string | URLSearchParams,
  patch: Record<string, string | null>,
  { keepPage = false }: { keepPage?: boolean } = {},
): string {
  const params = new URLSearchParams(typeof current === "string" ? current : current.toString())
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) params.delete(key)
    else params.set(key, value)
  }
  if (!keepPage) params.delete("page")
  const query = params.toString()
  return query ? `${BASE_PATH}?${query}` : BASE_PATH
}

/* ── Cursos ───────────────────────────────────────────────────────────────── */

/** Lo que dice la lista de cursos de dónde vino cada uno. */
export const COURSE_ORIGIN_LABELS = {
  catalog: "Del programa anual",
  user: "Creado en la plataforma",
} as const

export function courseOriginLabel(origin: string): string {
  return origin === "user" ? COURSE_ORIGIN_LABELS.user : COURSE_ORIGIN_LABELS.catalog
}

/** «3 actividades vinculadas» / «1 actividad vinculada» / «Sin vincular». */
export function courseLinkSummary(linkCount: number): string {
  if (linkCount <= 0) return "Sin vincular"
  return `${linkCount} ${linkCount === 1 ? "actividad vinculada" : "actividades vinculadas"}`
}

/** Una fila de «Cursos», tal como la entrega `listTrainingCoursesAction`. */
export interface CourseListItem {
  id: string
  code: string
  title: string
  itemType: string
  audience: string
  origin: string
  isActive: boolean
  sessionCount: number
  linkCount: number
}
