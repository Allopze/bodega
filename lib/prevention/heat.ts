import type { HeatObligation, HeatObligationKey } from "@/db/schema"

/* ── Calor (RIE-16) ─────────────────────────────────────────────────────────
 * Art. 98 bis DS 594 (vigente desde el 16-01-2026), letras a) a d), más la
 * evaluación por TGBH (arts. 96-98). Reglas puras: sin base de datos.
 */

export const HEAT_OBLIGATION_KEYS = ["a", "b", "c", "d"] as const satisfies readonly HeatObligationKey[]

export const HEAT_LEGAL_BASIS = "Art. 98 bis DS 594 (desde el 16-01-2026); evaluación por TGBH, arts. 96-98"

export const HEAT_OBLIGATION_LABELS: Record<HeatObligationKey, { title: string; detail: string }> = {
  a: {
    title: "Informarse a diario de las alertas",
    detail: "Consultar cada día las alertas de la Dirección Meteorológica y de SENAPRED.",
  },
  b: {
    title: "Identificar y evaluar la exposición por puesto",
    detail: "Con las herramientas del organismo administrador del seguro de la Ley 16.744.",
  },
  c: {
    title: "Plan de gestión, reducción y respuesta",
    detail: "Frente a altas temperaturas, elaborado con el organismo administrador y con participación de las personas trabajadoras.",
  },
  d: {
    title: "Cumplir la norma técnica del MINSAL",
    detail: "Aplicar la norma técnica que fija el Ministerio de Salud para el calor.",
  },
}

export const HEAT_PLAN_STATUS_LABELS: Record<string, string> = {
  borrador: "Borrador",
  vigente: "Vigente",
  archivado: "Archivado",
}

export const HEAT_ALERT_SOURCE_LABELS: Record<string, string> = {
  dmc: "Dirección Meteorológica",
  senapred: "SENAPRED",
  otra: "Otra fuente",
}

export const HEAT_ALERT_LEVEL_LABELS: Record<string, string> = {
  sin_alerta: "Sin alerta",
  aviso: "Aviso",
  alerta: "Alerta",
  alarma: "Alarma",
  temprana_preventiva: "Alerta temprana preventiva",
  amarilla: "Alerta amarilla",
  roja: "Alerta roja",
}

/** Niveles que ofrece cada fuente. «Otra fuente» admite cualquiera. */
export const HEAT_ALERT_LEVELS_BY_SOURCE: Record<string, readonly string[]> = {
  dmc: ["sin_alerta", "aviso", "alerta", "alarma"],
  senapred: ["sin_alerta", "temprana_preventiva", "amarilla", "roja"],
  otra: ["sin_alerta", "aviso", "alerta", "alarma", "temprana_preventiva", "amarilla", "roja"],
}

export const HEAT_MEASURES_MIN_LENGTH = 5

/**
 * Temporada de calor. La skill no fija fechas: el rango por defecto (1 de
 * noviembre al 31 de marzo) es una referencia de trabajo, rotulada «Verificar»
 * en pantalla, y puede cambiarse acá sin tocar el resto.
 */
export const HEAT_SEASON_WINDOW = { startMonth: 11, endMonth: 3 } as const
export const HEAT_SEASON_NOTE = "Verificar: la norma no fija las fechas de la temporada. Referencia de trabajo: 1 de noviembre al 31 de marzo."

function monthOf(plainDate: string): number {
  const month = Number(plainDate.slice(5, 7))
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error("Fecha inválida.")
  return month
}

/** ¿La fecha (YYYY-MM-DD) cae dentro de la temporada de calor? */
export function isHeatSeasonDate(plainDate: string): boolean {
  const month = monthOf(plainDate)
  return month >= HEAT_SEASON_WINDOW.startMonth || month <= HEAT_SEASON_WINDOW.endMonth
}

/**
 * Temporada a la que pertenece una fecha: el año en que empieza el verano
 * (2026 = verano 2026-2027). Fuera de temporada, la que viene.
 */
export function heatSeasonOf(plainDate: string): number {
  const year = Number(plainDate.slice(0, 4))
  return monthOf(plainDate) <= HEAT_SEASON_WINDOW.endMonth ? year - 1 : year
}

export function heatSeasonLabel(season: number): string {
  return `${season}-${season + 1}`
}

export function emptyHeatObligations(): Record<HeatObligationKey, HeatObligation> {
  return {
    a: { done: false, evidencePath: null, note: null },
    b: { done: false, evidencePath: null, note: null },
    c: { done: false, evidencePath: null, note: null },
    d: { done: false, evidencePath: null, note: null },
  }
}

/** Completa lo que falte (un plan guardado antes de existir una letra) sin perder lo registrado. */
export function normalizeHeatObligations(value: unknown): Record<HeatObligationKey, HeatObligation> {
  const base = emptyHeatObligations()
  if (!value || typeof value !== "object") return base
  for (const key of HEAT_OBLIGATION_KEYS) {
    const raw = (value as Record<string, unknown>)[key]
    if (raw && typeof raw === "object") {
      const item = raw as Partial<HeatObligation>
      base[key] = {
        done: item.done === true,
        evidencePath: typeof item.evidencePath === "string" && item.evidencePath ? item.evidencePath : null,
        note: typeof item.note === "string" && item.note.trim() ? item.note.trim() : null,
      }
    }
  }
  return base
}

/** Letras cumplidas sin evidencia ni nota: «cumplida» sin respaldo no cuenta como cumplida. */
export function heatObligationsWithoutBackup(obligations: Record<HeatObligationKey, HeatObligation>): HeatObligationKey[] {
  return HEAT_OBLIGATION_KEYS.filter((key) => {
    const item = obligations[key]
    return item.done && !item.evidencePath && !item.note
  })
}

export function heatObligationsDoneCount(obligations: Record<HeatObligationKey, HeatObligation>): number {
  return HEAT_OBLIGATION_KEYS.filter((key) => obligations[key].done).length
}

/** El nivel pertenece a la fuente elegida. */
export function isHeatLevelAllowed(source: string, level: string): boolean {
  return (HEAT_ALERT_LEVELS_BY_SOURCE[source] ?? []).includes(level)
}

/** Con alerta (cualquier nivel distinto de «sin alerta») las medidas tomadas son obligatorias. */
export function heatMeasuresRequired(level: string): boolean {
  return level !== "sin_alerta"
}

export function validateHeatAlertInput(input: { source: string; level: string; measures?: string | null }): string | null {
  if (!isHeatLevelAllowed(input.source, input.level)) return "El nivel no corresponde a la fuente elegida."
  if (heatMeasuresRequired(input.level) && (input.measures ?? "").trim().length < HEAT_MEASURES_MIN_LENGTH) {
    return "Con alerta, escribe las medidas que se tomaron."
  }
  return null
}

/**
 * ¿Falta el registro de hoy? Sólo se exige en temporada y sólo a las faenas con
 * un plan de calor vigente o en borrador de la temporada (las demás no han
 * activado el seguimiento).
 */
export function heatAlertMissingToday(input: {
  today: string
  hasPlan: boolean
  alertDates: readonly string[]
}): boolean {
  return input.hasPlan && isHeatSeasonDate(input.today) && !input.alertDates.includes(input.today)
}

/** Agente de exposición «Calor (TGBH)» del catálogo de higiene. */
export const HEAT_TGBH_AGENT = {
  code: "CALOR-TGBH",
  name: "Calor (TGBH)",
  unit: "°C TGBH",
  limitBasis: "Arts. 96-98 DS 594: el límite depende de la carga de trabajo y del régimen de trabajo y descanso. Verificar la tabla vigente antes de declarar un límite.",
} as const
