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
  /**
   * Lo que la guía no confirma: sin evidencia explícita (`explicitEvidence` en
   * la actividad) se muestra «Verificar» y no «Incluido», con esta nota.
   */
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
    // N°15 (inducción IRL) y N°51 (plan general de capacitación) NO son el curso
    // de 8 horas: no se dan por incluidos por su número.
    activityNumbers: [],
    verifyNote: "Verificar: ninguna actividad declara el curso de 8 horas con su oportunidad y periodicidad (no basta una inducción ni el plan general de capacitación).",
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
  status: "included" | "missing" | "verify"
  /** N° de las actividades activas que lo cubren. */
  foundNumbers: readonly number[]
  /** N° del programa base por los que se reconoce; vacío si ningún número basta. */
  expectedNumbers: readonly number[]
  verifyNote: string | null
}

/** `explicitEvidence`: la actividad declara expresamente el elemento (no se deduce del número). */
export type MinimumContentActivity = { n: number; status: string; explicitEvidence?: readonly MinimumContentKey[] }

export function reviewMinimumContent(activities: readonly MinimumContentActivity[]): MinimumContentRow[] {
  const live = activities.filter((activity) => activity.status === "active")
  const active = new Set(live.map((activity) => activity.n))
  return MINIMUM_CONTENT_ITEMS.map((item) => {
    const foundNumbers = item.activityNumbers.filter((n) => active.has(n))
    const explicit = live.filter((activity) => activity.explicitEvidence?.includes(item.key)).map((activity) => activity.n)
    const included = foundNumbers.length > 0 || explicit.length > 0
    // Un elemento que la guía no confirma y sin evidencia explícita no es
    // «Incluido» ni «Falta»: se muestra «Verificar».
    const status: MinimumContentRow["status"] = included ? "included" : item.verifyNote ? "verify" : "missing"
    return {
      key: item.key,
      label: item.label,
      basis: item.basis,
      status,
      foundNumbers: foundNumbers.length > 0 ? foundNumbers : explicit,
      expectedNumbers: item.activityNumbers,
      verifyNote: status === "verify" ? item.verifyNote ?? null : null,
    }
  })
}

export function minimumContentLabel(key: string): string {
  return MINIMUM_CONTENT_ITEMS.find((item) => item.key === key)?.label ?? key
}

/** Una actividad vigente del programa, para elegir cuál cubre un elemento. */
export type MinimumContentCandidate = { id: string; n: number; title: string }

/**
 * F126: qué actividad cubre cada elemento cuando el número no lo dice (una
 * creada para el programa, con N° propio). Lo declara la persona: el título no
 * se interpreta. Id de actividad por elemento; lo vacío y lo desconocido se
 * descartan, y que la actividad siga vigente lo comprueba quien la usa.
 */
export function normalizeMinimumContentCoverage(input: Record<string, string> | null | undefined): Partial<Record<MinimumContentKey, string>> {
  const out: Partial<Record<MinimumContentKey, string>> = {}
  if (!input) return out
  for (const item of MINIMUM_CONTENT_ITEMS) {
    const activityId = input[item.key]
    if (typeof activityId === "string" && activityId.trim()) out[item.key] = activityId.trim()
  }
  return out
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
