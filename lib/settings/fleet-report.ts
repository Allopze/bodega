/**
 * Ajustes del informe diario de flota (GPS y ralentí), editables en
 * `/admin/parametros/flota`.
 *
 * Antes todo esto estaba fijo en el código: los destinatarios salían del rol
 * global `jefa_chome`, no había forma de apagarlo sin quitar ese rol y los
 * umbrales eran constantes. Aquí viven en `system_settings` con su default, su
 * rango y su rótulo en un solo lugar: la pantalla, la validación y los
 * servicios leen de este archivo.
 *
 * Tres reglas:
 *  - `recipientIds` en `null` significa «nunca se configuró»: el informe sigue
 *    yendo a quienes tienen el rol `jefa_chome`, como antes de esta pantalla.
 *    Al guardar, la lista queda fija y el rol deja de decidir.
 *  - La separación de episodios de velocidad la usan también los Indicadores de
 *    flota (`fleet-gps-indicators.ts`): el correo y la pantalla cuentan los
 *    mismos episodios para el mismo día.
 *  - La meta de ralentí NO está aquí: es `fleet.shifts.idle_target` y se edita
 *    en Flota › Turnos. Dos pantallas para el mismo número terminan mostrando
 *    dos números.
 */
import { db } from "@/db"
import {
  ROUTE_BASELINE_DAYS,
  ROUTE_DEVIATION_KM,
  ROUTE_DEVIATION_MIN_MINUTES,
  ROUTE_MIN_BASELINE_DAYS,
} from "@/lib/fleet/route-deviation"
import { SPEEDING_EPISODE_GAP_MINUTES } from "@/lib/fleet/speeding-episodes"
import {
  getBooleanSetting,
  getJsonSetting,
  getNumberSetting,
  updateSettings,
  type SettingEntry,
  type SettingsActor,
  type SettingsClient,
} from "./core"
import { SETTING_KEYS } from "./keys"

// ── Secciones ────────────────────────────────────────────────────────────────

export type FleetReportSectionKey = "speeding" | "route" | "idle" | "gps" | "operational" | "coverage"

export interface FleetReportSectionSpec {
  key: FleetReportSectionKey
  settingKey: string
  label: string
  description: string
}

export const FLEET_REPORT_SECTION_SPECS: readonly FleetReportSectionSpec[] = [
  {
    key: "speeding",
    settingKey: SETTING_KEYS.fleetReportSectionSpeeding,
    label: "Excesos de velocidad",
    description: "Episodios del día con su conductor, faena y mapa, y los equipos y conductores con más episodios.",
  },
  {
    key: "route",
    settingKey: SETTING_KEYS.fleetReportSectionRoute,
    label: "Salida de ruta habitual",
    description: "Equipos que se alejaron de su recorrido habitual según el historial GPS.",
  },
  {
    key: "idle",
    settingKey: SETTING_KEYS.fleetReportSectionIdle,
    label: "Ralentí",
    description: "Ralentí por faena contra la meta de Flota › Turnos y la telemetría VisionLink.",
  },
  {
    key: "gps",
    settingKey: SETTING_KEYS.fleetReportSectionGps,
    label: "Equipos sin señal GPS",
    description: "Equipos activos que dejaron de reportar posición, y los de uso personal.",
  },
  {
    key: "operational",
    settingKey: SETTING_KEYS.fleetReportSectionOperational,
    label: "Resumen operativo",
    description: "Viajes, kilómetros, combustible cargado y alertas OnWay por tipo.",
  },
  {
    key: "coverage",
    settingKey: SETTING_KEYS.fleetReportSectionCoverage,
    label: "Cobertura y sincronizaciones",
    description: "Cuántos equipos cubre cada proveedor y cómo terminaron las últimas sincronizaciones.",
  },
]

export type FleetReportSections = Record<FleetReportSectionKey, boolean>

export const ALL_FLEET_REPORT_SECTIONS_ON: FleetReportSections = {
  speeding: true,
  route: true,
  idle: true,
  gps: true,
  operational: true,
  coverage: true,
}

// ── Umbrales ─────────────────────────────────────────────────────────────────

export interface FleetReportThresholds {
  /** Minutos máximos entre dos alertas de velocidad del mismo equipo para contarlas como un episodio. */
  speedingGapMinutes: number
  /** Episodios de velocidad que el correo detalla uno por uno. */
  speedingDetailLimit: number
  /** Distancia a la ruta habitual desde la que se cuenta una salida (km, admite decimales). */
  routeDeviationKm: number
  /** Minutos seguidos fuera de la ruta habitual para avisar. */
  routeDeviationMinMinutes: number
  /** Días de historial que forman la ruta habitual. */
  routeBaselineDays: number
  /** Días mínimos con posiciones en el historial para evaluar a un equipo. */
  routeMinBaselineDays: number
  /** Horas sin reportar posición para contar un equipo como «sin señal GPS». */
  gpsSilentHours: number
}

export type FleetReportThresholdKey = keyof FleetReportThresholds

export const FLEET_REPORT_THRESHOLD_DEFAULTS: FleetReportThresholds = {
  speedingGapMinutes: SPEEDING_EPISODE_GAP_MINUTES,
  speedingDetailLimit: 50,
  routeDeviationKm: ROUTE_DEVIATION_KM,
  routeDeviationMinMinutes: ROUTE_DEVIATION_MIN_MINUTES,
  routeBaselineDays: ROUTE_BASELINE_DAYS,
  routeMinBaselineDays: ROUTE_MIN_BASELINE_DAYS,
  gpsSilentHours: 24,
}

export interface FleetReportThresholdSpec {
  key: FleetReportThresholdKey
  settingKey: string
  label: string
  /** Unidad tal como se lee junto al número: «min», «km», «días», «h». */
  unit: string
  description: string
  defaultValue: number
  min: number
  max: number
  /** `false` sólo para la distancia: el resto son enteros. */
  integer: boolean
  /** También cambia lo que muestra Flota › Indicadores. */
  alsoIndicators?: boolean
  /** Grupo en el que la pantalla lo muestra. */
  group: "speeding" | "route" | "gps"
}

export const FLEET_REPORT_THRESHOLD_SPECS: readonly FleetReportThresholdSpec[] = [
  {
    key: "speedingGapMinutes",
    settingKey: SETTING_KEYS.fleetGpsSpeedingGapMinutes,
    label: "Separación entre alertas",
    unit: "min",
    description: "Dos alertas de velocidad del mismo equipo separadas por este tiempo o menos cuentan como un solo episodio.",
    defaultValue: FLEET_REPORT_THRESHOLD_DEFAULTS.speedingGapMinutes,
    min: 1,
    max: 30,
    integer: true,
    alsoIndicators: true,
    group: "speeding",
  },
  {
    key: "speedingDetailLimit",
    settingKey: SETTING_KEYS.fleetReportSpeedingDetailLimit,
    label: "Episodios en el detalle",
    unit: "episodios",
    description: "Cuántos episodios de velocidad lista el correo uno por uno; el resto se resume como «y N más».",
    defaultValue: FLEET_REPORT_THRESHOLD_DEFAULTS.speedingDetailLimit,
    min: 10,
    max: 200,
    integer: true,
    group: "speeding",
  },
  {
    key: "routeDeviationKm",
    settingKey: SETTING_KEYS.fleetGpsRouteDeviationKm,
    label: "Distancia a la ruta",
    unit: "km",
    description: "Qué tan lejos del recorrido habitual tiene que estar el equipo para contar una salida de ruta.",
    defaultValue: FLEET_REPORT_THRESHOLD_DEFAULTS.routeDeviationKm,
    min: 0.5,
    max: 20,
    integer: false,
    group: "route",
  },
  {
    key: "routeDeviationMinMinutes",
    settingKey: SETTING_KEYS.fleetGpsRouteDeviationMinMinutes,
    label: "Tiempo mínimo fuera",
    unit: "min",
    description: "Cuánto tiempo seguido tiene que pasar fuera del recorrido habitual para avisar.",
    defaultValue: FLEET_REPORT_THRESHOLD_DEFAULTS.routeDeviationMinMinutes,
    min: 1,
    max: 60,
    integer: true,
    group: "route",
  },
  {
    key: "routeBaselineDays",
    settingKey: SETTING_KEYS.fleetGpsRouteBaselineDays,
    label: "Historial de la ruta",
    unit: "días",
    description: "Cuántos días hacia atrás forman el recorrido habitual de cada equipo.",
    defaultValue: FLEET_REPORT_THRESHOLD_DEFAULTS.routeBaselineDays,
    min: 7,
    max: 90,
    integer: true,
    group: "route",
  },
  {
    key: "routeMinBaselineDays",
    settingKey: SETTING_KEYS.fleetGpsRouteMinBaselineDays,
    label: "Historial mínimo",
    unit: "días",
    description: "Un equipo con menos días con posiciones en la faena no se evalúa. No puede superar los días de historial.",
    defaultValue: FLEET_REPORT_THRESHOLD_DEFAULTS.routeMinBaselineDays,
    min: 1,
    max: 30,
    integer: true,
    group: "route",
  },
  {
    key: "gpsSilentHours",
    settingKey: SETTING_KEYS.fleetGpsSilentHours,
    label: "Sin reportar",
    unit: "h",
    description: "Horas desde la última posición para que un equipo activo aparezca como «sin señal GPS».",
    defaultValue: FLEET_REPORT_THRESHOLD_DEFAULTS.gpsSilentHours,
    min: 6,
    max: 72,
    integer: true,
    group: "gps",
  },
]

export function fleetReportThresholdSpec(key: FleetReportThresholdKey): FleetReportThresholdSpec {
  const spec = FLEET_REPORT_THRESHOLD_SPECS.find((item) => item.key === key)
  if (!spec) throw new Error(`Umbral del informe desconocido: ${key}`)
  return spec
}

// ── Lectura ──────────────────────────────────────────────────────────────────

export interface FleetReportSettings {
  enabled: boolean
  /** `null`: nunca se configuró y el informe va al rol `jefa_chome`. */
  recipientIds: string[] | null
  sections: FleetReportSections
  thresholds: FleetReportThresholds
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

async function readThreshold(spec: FleetReportThresholdSpec, client: SettingsClient): Promise<number> {
  const value = await getNumberSetting(
    spec.settingKey,
    { default: spec.defaultValue, min: spec.min, max: spec.max },
    client,
  )
  return spec.integer ? Math.round(value) : value
}

export async function getFleetReportThresholds(client: SettingsClient = db): Promise<FleetReportThresholds> {
  const thresholds = { ...FLEET_REPORT_THRESHOLD_DEFAULTS }
  for (const spec of FLEET_REPORT_THRESHOLD_SPECS) {
    thresholds[spec.key] = await readThreshold(spec, client)
  }
  // Un par guardado a mano fuera de orden no puede dejar a todos los equipos sin evaluar.
  if (thresholds.routeMinBaselineDays > thresholds.routeBaselineDays) {
    thresholds.routeMinBaselineDays = thresholds.routeBaselineDays
  }
  return thresholds
}

/** La separación de episodios, para Flota › Indicadores: el mismo número que usa el correo. */
export async function getSpeedingEpisodeGapMinutes(client: SettingsClient = db): Promise<number> {
  return readThreshold(fleetReportThresholdSpec("speedingGapMinutes"), client)
}

export async function getFleetReportSettings(client: SettingsClient = db): Promise<FleetReportSettings> {
  const enabled = await getBooleanSetting(SETTING_KEYS.fleetReportEnabled, true, client)
  const recipientIds = await getJsonSetting<string[] | null>(
    SETTING_KEYS.fleetReportRecipientIds,
    { default: null, validate: (value): value is string[] => isStringArray(value) },
    client,
  )
  const sections = { ...ALL_FLEET_REPORT_SECTIONS_ON }
  for (const spec of FLEET_REPORT_SECTION_SPECS) {
    sections[spec.key] = await getBooleanSetting(spec.settingKey, true, client)
  }
  return {
    enabled,
    recipientIds,
    sections,
    thresholds: await getFleetReportThresholds(client),
  }
}

// ── Escritura ────────────────────────────────────────────────────────────────

/** Error con el campo al que pertenece, para mostrarlo junto a ese campo. */
export class FleetReportSettingsError extends Error {
  constructor(message: string, readonly field?: string) {
    super(message)
    this.name = "FleetReportSettingsError"
  }
}

export interface FleetReportSettingsInput {
  enabled: boolean
  /** Ids de usuario elegidos. Que existan y estén activos lo comprueba quien llama. */
  recipientIds: readonly string[]
  sections: Partial<Record<FleetReportSectionKey, boolean>>
  thresholds: Partial<Record<FleetReportThresholdKey, string | number | null | undefined>>
}

/** Valida un umbral; lanza con un mensaje mostrable y el campo. */
export function parseFleetReportThreshold(
  key: FleetReportThresholdKey,
  raw: string | number | null | undefined,
): number {
  const spec = fleetReportThresholdSpec(key)
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
    throw new FleetReportSettingsError(`Falta «${spec.label}»`, key)
  }
  // El teclado chileno escribe la coma decimal: «1,5» es 1,5 km, no un error.
  const value = Number(typeof raw === "string" ? raw.trim().replace(",", ".") : raw)
  if (!Number.isFinite(value)) {
    throw new FleetReportSettingsError(`«${spec.label}» debe ser un número`, key)
  }
  if (spec.integer && !Number.isInteger(value)) {
    throw new FleetReportSettingsError(`«${spec.label}» debe ser un número entero`, key)
  }
  if (value < spec.min || value > spec.max) {
    const range = `${String(spec.min).replace(".", ",")} y ${String(spec.max).replace(".", ",")} ${spec.unit}`
    throw new FleetReportSettingsError(`«${spec.label}» debe estar entre ${range}`, key)
  }
  return value
}

/**
 * Convierte lo que llega del formulario en las entradas a guardar. Lanza
 * `FleetReportSettingsError` con el campo culpable. No toca la base.
 */
export function buildFleetReportSettingEntries(input: FleetReportSettingsInput): SettingEntry[] {
  const thresholds = {} as FleetReportThresholds
  for (const spec of FLEET_REPORT_THRESHOLD_SPECS) {
    thresholds[spec.key] = parseFleetReportThreshold(spec.key, input.thresholds[spec.key])
  }
  if (thresholds.routeMinBaselineDays > thresholds.routeBaselineDays) {
    throw new FleetReportSettingsError(
      `«${fleetReportThresholdSpec("routeMinBaselineDays").label}» no puede superar los ${thresholds.routeBaselineDays} días de historial`,
      "routeMinBaselineDays",
    )
  }

  const sections = { ...ALL_FLEET_REPORT_SECTIONS_ON }
  for (const spec of FLEET_REPORT_SECTION_SPECS) sections[spec.key] = input.sections[spec.key] === true

  const recipientIds = [...new Set(input.recipientIds.map((id) => id.trim()).filter(Boolean))]

  if (input.enabled) {
    if (recipientIds.length === 0) {
      throw new FleetReportSettingsError("Elige al menos un destinatario o apaga el envío.", "recipientIds")
    }
    if (!Object.values(sections).some(Boolean)) {
      throw new FleetReportSettingsError("Deja al menos una sección en el correo o apaga el envío.", "sections")
    }
  }

  return [
    { key: SETTING_KEYS.fleetReportEnabled, value: input.enabled },
    { key: SETTING_KEYS.fleetReportRecipientIds, value: JSON.stringify(recipientIds) },
    ...FLEET_REPORT_SECTION_SPECS.map((spec) => ({ key: spec.settingKey, value: sections[spec.key] })),
    ...FLEET_REPORT_THRESHOLD_SPECS.map((spec) => ({ key: spec.settingKey, value: thresholds[spec.key] })),
  ]
}

/** Guarda todo en una transacción con una sola fila de auditoría. */
export async function updateFleetReportSettings(
  input: FleetReportSettingsInput,
  actor: SettingsActor,
  client?: SettingsClient,
): Promise<FleetReportSettings> {
  const entries = buildFleetReportSettingEntries(input)
  await updateSettings(entries, { actor, entityType: "fleet_report_settings", entityId: "batch" }, client)
  return getFleetReportSettings(client ?? db)
}
