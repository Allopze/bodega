/**
 * PRG-03: contenido mínimo que el programa preventivo debe traer (art. 8 inc. 2,
 * art. 13 y art. 16 DS 44). Es una ADVERTENCIA previa al envío: no bloquea.
 *
 * La detección es por el número de la actividad del catálogo 2026
 * (`pdtp_activities.n`). Los respaldos normativos salen de la sección 7.4 de la
 * guía de prevención; lo que la guía no confirma se rotula «Verificar».
 */
export type MinimumContentKey = "alcohol_drogas" | "vida_saludable" | "conduccion" | "curso_art16" | "epp_art13"

export type MinimumContentItem = {
  key: MinimumContentKey
  label: string
  /** Base normativa en lenguaje de la pantalla. */
  basis: string
  /** N° de actividad del catálogo 2026 que lo cubre. */
  activityNumbers: readonly number[]
  /** Lo que la guía no confirma: se muestra incluido con la nota «Verificar». */
  verifyNote?: string
}

export const MINIMUM_CONTENT_ITEMS: readonly MinimumContentItem[] = [
  {
    key: "alcohol_drogas",
    label: "Prevención del consumo de alcohol y drogas",
    basis: "Art. 8 inc. 2 del DS 44",
    activityNumbers: [87],
  },
  {
    key: "vida_saludable",
    label: "Estilo de vida y alimentación saludables",
    basis: "Art. 8 inc. 2 del DS 44",
    activityNumbers: [85],
  },
  {
    key: "conduccion",
    label: "Prevención en la conducción de vehículos motorizados",
    basis: "Art. 8 inc. 2 del DS 44; en Chome siempre corresponde",
    activityNumbers: [56, 88, 89],
  },
  {
    key: "curso_art16",
    label: "Curso de capacitación en prevención (8 horas, al menos cada 2 años)",
    basis: "Art. 16 del DS 44",
    activityNumbers: [15, 51],
    verifyNote: "Verificar: confirmar que la actividad define la oportunidad y la periodicidad del curso de 8 horas (no basta una inducción).",
  },
  {
    key: "epp_art13",
    label: "Capacitación en elementos de protección personal (1 hora, con refuerzo anual)",
    basis: "Art. 13 del DS 44",
    activityNumbers: [63],
  },
]

export type MinimumContentRow = {
  key: MinimumContentKey
  label: string
  basis: string
  status: "included" | "missing"
  /** N° de las actividades activas que lo cubren. */
  foundNumbers: readonly number[]
  verifyNote: string | null
}

export type MinimumContentActivity = { n: number; status: string }

export function reviewMinimumContent(activities: readonly MinimumContentActivity[]): MinimumContentRow[] {
  const active = new Set(activities.filter((activity) => activity.status === "active").map((activity) => activity.n))
  return MINIMUM_CONTENT_ITEMS.map((item) => {
    const foundNumbers = item.activityNumbers.filter((n) => active.has(n))
    const included = foundNumbers.length > 0
    return {
      key: item.key,
      label: item.label,
      basis: item.basis,
      status: included ? "included" : "missing",
      foundNumbers,
      verifyNote: included ? item.verifyNote ?? null : null,
    }
  })
}

export function minimumContentLabel(key: string): string {
  return MINIMUM_CONTENT_ITEMS.find((item) => item.key === key)?.label ?? key
}

/** Motivos «No aplica» por elemento faltante, ya recortados; los vacíos se descartan. */
export function normalizeMinimumContentReasons(input: Record<string, string> | null | undefined): Partial<Record<MinimumContentKey, string>> {
  const out: Partial<Record<MinimumContentKey, string>> = {}
  if (!input) return out
  for (const item of MINIMUM_CONTENT_ITEMS) {
    const reason = input[item.key]?.trim()
    if (reason && reason.length >= 10) out[item.key] = reason.slice(0, 1000)
  }
  return out
}

export function minimumContentWarnings(rows: readonly MinimumContentRow[]): string[] {
  const missing = rows.filter((row) => row.status === "missing")
  if (missing.length === 0) return []
  return [`Falta en el programa: ${missing.map((row) => row.label.toLowerCase()).join("; ")}.`]
}
