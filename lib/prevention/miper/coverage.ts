/**
 * Cobertura de la MIPER respecto de la faena (RIE-01, RIE-02): reglas puras.
 *
 * «Datos completos» dice que cada fila trae sus campos; no dice que la MIPER
 * cubra la faena. Art. 7 DS 44: considerar todos los procesos, tareas y puestos
 * y todos los agentes y factores de riesgo. Aquí se responden cuatro preguntas
 * verificables, con lo que ya está cargado:
 *
 * - (a) ¿Hay cargos con personas activas en la nómina de la faena que no
 *   aparezcan en ninguna fila?
 * - (b) ¿Hay factores del art. 7 (ergonómico, psicosocial, violencia y acoso,
 *   calor, UV) sin ninguna fila?
 * - (c) ¿Hay actividades de Chome de la tabla [BP] de la sección 5 sin tarea
 *   equivalente? Es una REFERENCIA: si la faena no la realiza, no aplica.
 * - (d) ¿Hay accidentes o enfermedades profesionales del período con
 *   «actualizar la MIPER» pendiente?
 *
 * La carga de datos vive en `lib/services/miper/coverage.ts`; esto no toca la base.
 */
import { CHOME_BASELINE, templateForFactor, suggestTemplateForPositionName, type ChomeBaselineTemplate } from "./chome-baseline"
import { chileDateParts } from "@/lib/utils"

/** Factores que el art. 7 DS 44 obliga a considerar y que el catálogo distingue (código → rótulo y referencia). */
export const ART7_FACTORS: ReadonlyArray<{ code: string; label: string; reference: string; conditional?: string }> = [
  { code: "ergonomico", label: "Ergonómico", reference: "Art. 7 DS 44" },
  { code: "psicosocial", label: "Psicosocial", reference: "Art. 7 DS 44; Res. Ex. 1.448/2022 MINSAL" },
  { code: "violencia_acoso", label: "Violencia y acoso", reference: "Art. 7 DS 44; arts. 211-F y ss. CT" },
  { code: "fisico_calor", label: "Calor", reference: "Art. 7 DS 44; art. 98 bis DS 594", conditional: "si hay trabajo al aire libre" },
  { code: "fisico_uv", label: "Radiación UV", reference: "Art. 7 DS 44; protocolo MINSAL de radiación UV", conditional: "si hay trabajo al aire libre" },
]

/** Referencia al art. 7 por código de factor, para el catálogo de factores. Los demás factores no llevan referencia propia. */
export const FACTOR_ART7_REFERENCE: Readonly<Record<string, string>> = {
  ...Object.fromEntries(ART7_FACTORS.map((factor) => [factor.code, factor.reference])),
  emergencias: "Art. 7 y art. 19 DS 44",
}

export const COVERAGE_KEYS = ["positions", "factors", "baseline", "incidents"] as const
export type CoverageKey = typeof COVERAGE_KEYS[number]

export const COVERAGE_LABEL: Record<CoverageKey, string> = {
  positions: "Puestos de la nómina sin riesgos",
  factors: "Factores del art. 7 sin ninguna fila",
  baseline: "Actividades de Chome sin tarea (referencia)",
  incidents: "Accidentes y enfermedades del período sin reflejar",
}

/** Qué hacer para resolver un faltante. La pantalla lo traduce a un botón o un enlace. */
export type CoverageAction =
  | { kind: "new-task"; templateCode: string | null; position?: string }
  | { kind: "incident"; incidentId: string }
  | { kind: "none" }

export type CoverageItem = { id: string; label: string; detail?: string; action: CoverageAction }
export type CoverageRowResult = { key: CoverageKey; label: string; missing: number; items: CoverageItem[] }
export type MiperCoverage = { rows: CoverageRowResult[]; totalMissing: number; allCovered: boolean }

/** Clave de comparación de nombres: igual que la del diccionario de la MIPER. */
export function normalizeCoverageName(value: string | null | undefined): string {
  return (value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-CL").replace(/\s+/g, " ").trim()
}

export type RosterPosition = { workerPositionId: string; name: string; headcount: number }

/**
 * (a) Cargos con personas activas que ningún puesto de la MIPER representa.
 * `coveredPositionIds`: cargos alcanzados por algún puesto que tiene al menos una fila.
 */
export function positionsWithoutRisks(roster: readonly RosterPosition[], coveredPositionIds: ReadonlySet<string>): RosterPosition[] {
  return roster.filter((position) => position.headcount > 0 && !coveredPositionIds.has(position.workerPositionId))
}

export type CatalogFactor = { id: string; code: string; isActive: boolean }

/** (b) Factores del art. 7 activos en el catálogo y sin ninguna fila. */
export function factorsWithoutRows(catalog: readonly CatalogFactor[], factorIdsWithRows: ReadonlySet<string>) {
  const missing: Array<{ factor: CatalogFactor; requirement: typeof ART7_FACTORS[number] }> = []
  for (const requirement of ART7_FACTORS) {
    const factor = catalog.find((item) => item.code === requirement.code)
    if (factor && factor.isActive && !factorIdsWithRows.has(factor.id)) missing.push({ factor, requirement })
  }
  return missing
}

export type CoverageEntry = { activity: string | null; task: string | null; position: string | null }

/**
 * ¿La MIPER ya trae algo equivalente a esta plantilla? La MIPER no guarda de
 * dónde salió una fila, así que se compara por nombre: la actividad o la tarea
 * igual a la de la plantilla, o alguna de sus palabras clave en la actividad,
 * la tarea o el puesto.
 */
export function templateIsCovered(template: ChomeBaselineTemplate, entries: readonly CoverageEntry[]): boolean {
  const activity = normalizeCoverageName(template.activity)
  const task = normalizeCoverageName(template.task)
  return entries.some((entry) => {
    const entryActivity = normalizeCoverageName(entry.activity)
    const entryTask = normalizeCoverageName(entry.task)
    if ((entryActivity && entryActivity === activity) || (entryTask && entryTask === task)) return true
    const haystack = [entryActivity, entryTask, normalizeCoverageName(entry.position)].join(" | ")
    return template.keywords.some((keyword) => haystack.includes(keyword))
  })
}

/** (c) Plantillas de puesto de Chome sin tarea equivalente. */
export function baselineWithoutTasks(entries: readonly CoverageEntry[]): ChomeBaselineTemplate[] {
  return CHOME_BASELINE.filter((template) => template.scope === "puesto" && !templateIsCovered(template, entries))
}

export type OpenIncident = { id: string; code: string; eventType: string; occurredAt: string }

/**
 * Año calendario (como texto) de un instante, en hora de Chile: un evento del
 * 31-12 a las 21:00 chilenas es del año que termina, aunque en UTC ya sea el siguiente.
 */
function yearOf(value: string): string {
  // Node lee tal cual el formato de Postgres («2026-01-01 02:00:00+00») y el ISO; no así «T…+00».
  const instant = new Date(value)
  return Number.isNaN(instant.getTime()) ? value.slice(0, 4) : String(chileDateParts(instant).year)
}

/**
 * (d) Incidentes con «actualizar la MIPER» pendiente cuyo período es el de la MIPER.
 * Sin período en la MIPER, todos los de la faena cuentan.
 */
export function incidentsWithoutUpdate(incidents: readonly OpenIncident[], period: number | null): OpenIncident[] {
  return incidents.filter((incident) => period === null || yearOf(incident.occurredAt) === String(period))
}

export function computeMiperCoverage(input: {
  roster: readonly RosterPosition[]
  coveredPositionIds: ReadonlySet<string>
  catalog: readonly CatalogFactor[]
  factorIdsWithRows: ReadonlySet<string>
  entries: readonly CoverageEntry[]
  incidents: readonly OpenIncident[]
  period: number | null
  eventLabel?: (eventType: string) => string
}): MiperCoverage {
  const positions = positionsWithoutRisks(input.roster, input.coveredPositionIds)
  const factors = factorsWithoutRows(input.catalog, input.factorIdsWithRows)
  const baseline = baselineWithoutTasks(input.entries)
  const incidents = incidentsWithoutUpdate(input.incidents, input.period)
  const eventLabel = input.eventLabel ?? ((eventType: string) => eventType)
  const rows: CoverageRowResult[] = [
    {
      key: "positions", label: COVERAGE_LABEL.positions, missing: positions.length,
      items: positions.map((position) => ({
        id: position.workerPositionId, label: position.name,
        detail: `${position.headcount === 1 ? "1 persona activa" : `${position.headcount} personas activas`}`,
        action: { kind: "new-task" as const, templateCode: suggestTemplateForPositionName(position.name)?.code ?? null, position: position.name },
      })),
    },
    {
      key: "factors", label: COVERAGE_LABEL.factors, missing: factors.length,
      items: factors.map(({ factor, requirement }) => ({
        id: factor.id, label: requirement.label,
        detail: [requirement.reference, requirement.conditional].filter(Boolean).join(" · "),
        action: templateForFactor(factor.code) ? { kind: "new-task" as const, templateCode: templateForFactor(factor.code)!.code } : { kind: "none" as const },
      })),
    },
    {
      key: "baseline", label: COVERAGE_LABEL.baseline, missing: baseline.length,
      items: baseline.map((template) => ({
        id: template.code, label: template.position, detail: `${template.activity}. Referencia: si la faena no lo realiza, no aplica.`,
        action: { kind: "new-task" as const, templateCode: template.code },
      })),
    },
    {
      key: "incidents", label: COVERAGE_LABEL.incidents, missing: incidents.length,
      items: incidents.map((incident) => ({
        id: incident.id, label: incident.code, detail: eventLabel(incident.eventType),
        action: { kind: "incident" as const, incidentId: incident.id },
      })),
    },
  ]
  const totalMissing = rows.reduce((sum, row) => sum + row.missing, 0)
  return { rows, totalMissing, allCovered: totalMissing === 0 }
}

/**
 * Los días que faltan para una fecha `YYYY-MM-DD` contados desde `today` (negativo
 * si ya pasó). Ambas son fechas civiles: se comparan como días UTC para no
 * depender de la zona del proceso.
 */
export function daysUntil(dueOn: string, today: string): number {
  return Math.round((Date.parse(`${dueOn.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
}

export type MiperClocks = {
  /** Fin de la vigencia (`review_due_at`), «YYYY-MM-DD». */
  reviewDueAt: string | null
  /** La obligación del programa (art. 8: 30 días) más próxima aún pendiente. */
  programDueAt: string | null
  /** Disparadores de revisión abiertos. */
  triggers: Array<{ id: string; type: string; description: string; dueAt: string; status: string }>
}

/** Texto de la descripción del encabezado (RIE-09), o null si no hay nada que decir. */
export function clocksDescription(clocks: Pick<MiperClocks, "reviewDueAt" | "programDueAt">, today: string, formatDate: (value: string) => string): string | null {
  const parts: string[] = []
  if (clocks.reviewDueAt) parts.push(`Vigente hasta ${formatDate(clocks.reviewDueAt)}`)
  if (clocks.programDueAt) {
    const days = daysUntil(clocks.programDueAt, today)
    parts.push(days >= 0
      ? `Programa por actualizar antes del ${formatDate(clocks.programDueAt)} (${days === 1 ? "queda 1 día" : `quedan ${days} días`})`
      : `Programa por actualizar: venció el ${formatDate(clocks.programDueAt)} (${days === -1 ? "hace 1 día" : `hace ${-days} días`})`)
  }
  return parts.length > 0 ? parts.join(" · ") : null
}

/** Rótulo del disparador de revisión (nunca el código crudo). */
export const REVIEW_TRIGGER_LABEL: Record<string, string> = {
  annual: "Revisión anual",
  work_change: "Cambio en el trabajo",
  work_accident: "Accidente del trabajo",
  occupational_disease: "Enfermedad profesional",
  grave_imminent: "Riesgo grave e inminente",
  new_material_process: "Material o proceso nuevo",
  audit_finding: "Hallazgo de una auditoría",
  critical_control_failure: "Falla de un control crítico",
  legal_change: "Cambio legal",
  manual: "Revisión solicitada",
}
