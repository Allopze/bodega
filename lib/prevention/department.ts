/**
 * lib/prevention/department.ts
 *
 * Reglas puras de la estructura preventiva de la empresa según su tamaño
 * (DS 44, Título III) y del experto en prevención. Sin base de datos: las usa
 * la pantalla «Departamento de Prevención», la ficha de faena y los tests.
 *
 * Respaldo normativo (skill de prevención, §6.1):
 *  - RIOHS desde 10 personas trabajadoras permanentes (art. 153 CT).
 *  - Régimen simplificado hasta 25 (art. 64 DS 44).
 *  - Delegado de SST de 10 a 25, sin CPHS (art. 66).
 *  - CPHS con más de 25 en la empresa, faena, sucursal o agencia (art. 23).
 *  - Encargado capacitado por el organismo administrador: representante legal
 *    de empresas de hasta 100 (art. 65).
 *  - Departamento de Prevención con más de 100, dirigido por un experto
 *    inscrito en la SEREMI (arts. 50 y 55).
 *  - Categoría del experto (art. 54), tabla en imagen: 101-150 y cotización
 *    0 a 0,85 % técnico o profesional; 151 o más y 0 a 0,85 % profesional;
 *    101 o más con 1,7 %, 2,55 % o 3,4 % profesional.
 *
 * NO está aquí la dedicación horaria del art. 55: la tabla oficial es una
 * imagen y la skill la rotula «Verificar». No se calcula.
 */

export const RIOHS_MIN_HEADCOUNT = 10
export const SIMPLIFIED_REGIME_MAX_HEADCOUNT = 25
export const CPHS_MIN_HEADCOUNT_EXCLUSIVE = 25
export const DEPARTMENT_MIN_HEADCOUNT_EXCLUSIVE = 100
export const EXPERT_TIER_UPPER_HEADCOUNT = 150
export const DELEGATE_MAX_TERM_YEARS = 2
/** Fecha desde la que rige el DS 44 para los expertos contratados antes (art. 1° transitorio). */
export const EXPERT_TRANSITORY_CUTOFF = "2024-07-27"

export const ART_55_VERIFY_NOTICE = "Verificar en la tabla oficial del art. 55 DS 44"
export const HEADCOUNT_NOT_LOADED_MESSAGE = "Dotación no cargada: la regla de CPHS no se puede evaluar"
export const DELEGATE_NO_IMMUNITY_NOTICE = "Sin fuero (Dictamen SUSESO O-01-S-03147-2026)"

/** Una dotación de 0 o ausente es «no cargada», no «cero personas». */
export function isHeadcountLoaded(headcount: number | null | undefined): headcount is number {
  return typeof headcount === "number" && Number.isFinite(headcount) && headcount > 0
}

export type HeadcountSource = "declarada" | "faenas"

/** La dotación para evaluar umbrales: la declarada por Prevención o, si no hay, la suma de las faenas. */
export function resolveCompanyHeadcount(input: {
  declared: number | null | undefined
  worksiteSum: number | null | undefined
}): { value: number; source: HeadcountSource } | null {
  if (isHeadcountLoaded(input.declared)) return { value: input.declared, source: "declarada" }
  if (isHeadcountLoaded(input.worksiteSum)) return { value: input.worksiteSum, source: "faenas" }
  return null
}

/**
 * «0,85», «0.85», «0,85 %» → 0.85. Vacío o ilegible → null (no se asume 0:
 * sin cotización la categoría queda por verificar).
 */
export function parseContributionRate(raw: string | null | undefined): number | null {
  const cleaned = (raw ?? "").trim().replace("%", "").replace(",", ".").trim()
  if (!cleaned || !/^\d+(\.\d+)?$/.test(cleaned)) return null
  const value = Number.parseFloat(cleaned)
  return Number.isFinite(value) ? value : null
}

export type ExpertCategory = "tecnico" | "profesional"
export type SuggestedExpertCategory = "tecnico_o_profesional" | "profesional"

export const SUGGESTED_CATEGORY_LABEL: Record<SuggestedExpertCategory, string> = {
  tecnico_o_profesional: "Técnico o profesional",
  profesional: "Profesional",
}

export type ExpertCategorySuggestion =
  | { status: "no_aplica"; reason: string }
  | { status: "verificar"; reason: string }
  | { status: "ok"; category: SuggestedExpertCategory; basis: string }

/**
 * La categoría que pide el art. 54 según dotación y cotización adicional.
 * Valores de la tabla: 0 a 0,85 % y 1,7 / 2,55 / 3,4 %. Una cotización
 * intermedia no figura en la tabla de la skill: queda por verificar.
 */
export function suggestExpertCategory(
  headcount: number | null | undefined,
  contributionRate: string | number | null | undefined,
): ExpertCategorySuggestion {
  if (!isHeadcountLoaded(headcount)) {
    return { status: "verificar", reason: "Verificar: falta la dotación de la empresa" }
  }
  if (headcount <= DEPARTMENT_MIN_HEADCOUNT_EXCLUSIVE) {
    return { status: "no_aplica", reason: "No corresponde Departamento de Prevención con 100 personas o menos" }
  }
  const rate = typeof contributionRate === "number" ? contributionRate : parseContributionRate(contributionRate)
  if (rate === null) return { status: "verificar", reason: "Verificar: falta la cotización adicional" }
  if (rate <= 0.85) {
    return headcount <= EXPERT_TIER_UPPER_HEADCOUNT
      ? { status: "ok", category: "tecnico_o_profesional", basis: "101 a 150 personas y cotización adicional de hasta 0,85 %" }
      : { status: "ok", category: "profesional", basis: "151 o más personas y cotización adicional de hasta 0,85 %" }
  }
  if (rate >= 1.7 && rate <= 3.4) {
    return { status: "ok", category: "profesional", basis: "Más de 100 personas y cotización adicional de 1,7 % o más" }
  }
  return { status: "verificar", reason: "Verificar: la cotización indicada no figura en la tabla del art. 54" }
}

/** ¿La categoría registrada cumple la sugerida? Sin sugerencia firme no hay reproche. */
export function expertCategoryMeets(
  registered: ExpertCategory,
  suggestion: ExpertCategorySuggestion,
): boolean {
  if (suggestion.status !== "ok") return true
  return suggestion.category === "tecnico_o_profesional" || registered === "profesional"
}

export type StructureOrganId = "riohs" | "cphs" | "department" | "simplified" | "encargado"

export interface StructureRow {
  id: StructureOrganId
  label: string
  /** true corresponde, false no corresponde, null no se puede evaluar. */
  applies: boolean | null
  detail: string
  basis: string
}

/**
 * Qué órganos exige la dotación. El CPHS se mide por faena (art. 23): acá sólo
 * se dice cuántas faenas lo superan, no se evalúa sobre el total de la empresa.
 */
export function buildStructure(input: {
  headcount: number | null | undefined
  worksitesOverCphs: number | null
  worksitesTotal: number
}): StructureRow[] {
  const loaded = isHeadcountLoaded(input.headcount)
  const headcount = loaded ? (input.headcount ?? 0) : 0
  const unknown = "Sin dotación cargada: no se puede evaluar"

  const cphsDetail = input.worksitesOverCphs === null
    ? HEADCOUNT_NOT_LOADED_MESSAGE
    : input.worksitesOverCphs > 0
      ? `${input.worksitesOverCphs} de ${input.worksitesTotal} faenas superan las ${CPHS_MIN_HEADCOUNT_EXCLUSIVE} personas: cada una debe tener su comité`
      : `Ninguna faena supera las ${CPHS_MIN_HEADCOUNT_EXCLUSIVE} personas`

  return [
    {
      id: "riohs",
      label: "Reglamento interno de orden, higiene y seguridad",
      applies: loaded ? headcount >= RIOHS_MIN_HEADCOUNT : null,
      detail: loaded
        ? headcount >= RIOHS_MIN_HEADCOUNT ? "Corresponde: 10 o más personas trabajadoras" : "Menos de 10 personas: no es exigible por el Código del Trabajo"
        : unknown,
      basis: "Art. 153 Código del Trabajo; art. 56 DS 44",
    },
    {
      id: "cphs",
      label: "Comité Paritario por faena",
      applies: input.worksitesOverCphs === null ? null : input.worksitesOverCphs > 0,
      detail: cphsDetail,
      basis: "Art. 23 DS 44",
    },
    {
      id: "department",
      label: "Departamento de Prevención",
      applies: loaded ? headcount > DEPARTMENT_MIN_HEADCOUNT_EXCLUSIVE : null,
      detail: loaded
        ? headcount > DEPARTMENT_MIN_HEADCOUNT_EXCLUSIVE
          ? "Corresponde Departamento de Prevención dirigido por un experto inscrito en la SEREMI (arts. 50 y 55 DS 44)"
          : "No corresponde: se exige con más de 100 personas"
        : unknown,
      basis: "Arts. 50 y 55 DS 44",
    },
    {
      id: "simplified",
      label: "Régimen simplificado",
      applies: loaded ? headcount <= SIMPLIFIED_REGIME_MAX_HEADCOUNT : null,
      detail: loaded
        ? headcount <= SIMPLIFIED_REGIME_MAX_HEADCOUNT
          ? "Corresponde (hasta 25 personas): política, autoevaluación del organismo administrador, matriz y programa con su pauta"
          : "No corresponde: se aplica hasta 25 personas"
        : unknown,
      basis: "Art. 64 DS 44",
    },
    {
      id: "encargado",
      label: "Encargado capacitado por el organismo administrador",
      applies: loaded ? headcount <= DEPARTMENT_MIN_HEADCOUNT_EXCLUSIVE : null,
      detail: loaded
        ? headcount <= DEPARTMENT_MIN_HEADCOUNT_EXCLUSIVE
          ? "El representante legal de una empresa de hasta 100 personas debe solicitarlo"
          : "No corresponde: lo cubre el Departamento de Prevención"
        : unknown,
      basis: "Art. 65 DS 44",
    },
  ]
}

/* ── Delegado de SST: mandato de hasta 2 años (art. 66) ──────────────────── */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Suma años a una fecha plana AAAA-MM-DD; el 29-02 cae al 28-02 si el año destino no es bisiesto. */
export function addYearsToPlainDate(date: string, years: number): string {
  const match = DATE_RE.exec(date)
  if (!match) throw new Error("Fecha inválida.")
  const year = Number(match[1]) + years
  const month = Number(match[2])
  const day = Number(match[3])
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${String(year).padStart(4, "0")}-${match[2]}-${String(Math.min(day, lastDay)).padStart(2, "0")}`
}

/** La fecha más tardía a la que puede terminar el mandato de un delegado designado en `designatedOn`. */
export function maxDelegateTermEnd(designatedOn: string): string {
  return addYearsToPlainDate(designatedOn, DELEGATE_MAX_TERM_YEARS)
}

/** Resta un día a una fecha plana (para cerrar la designación anterior). */
export function dayBefore(date: string): string {
  const match = DATE_RE.exec(date)
  if (!match) throw new Error("Fecha inválida.")
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
