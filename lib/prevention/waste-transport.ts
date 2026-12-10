/**
 * lib/prevention/waste-transport.ts
 *
 * Reglas puras de RIE-17: control del vehículo de transporte de sustancias
 * peligrosas (DS 298/1994 MTT) y registro de residuos peligrosos (DS 148/2003).
 *
 * Respaldo (skill de prevención, §7.19):
 * - DS 298: vehículo de 15 años de antigüedad como máximo y no hechizo; tacógrafo
 *   u otro registrador de velocidad y distancia.
 * - Residuos peligrosos del taller: DS 148/2003, con plan, almacenamiento,
 *   transporte y destinatario autorizado.
 * La skill no cita artículos del DS 298 para estas dos exigencias ni del DS 148:
 * se rotulan «Verificar».
 */

export const TRANSPORT_VEHICLE_MAX_AGE_YEARS = 15

export const TRANSPORT_VEHICLE_BASIS =
  "DS 298/1994 MTT (texto modificado por el DS 40/2022 MTT): el vehículo tiene 15 años de antigüedad como máximo, no es hechizo y lleva tacógrafo u otro registrador de velocidad y distancia. Verificar el artículo en LeyChile."

export type TransportAgeState = "ok" | "excede" | "sin_anio"
export type TransportRecorderState = "con_registrador" | "sin_registrador" | "sin_informar"
export type TransportVehicleVerdict = "cumple" | "no_cumple" | "pendiente"

export interface TransportVehicleAssessment {
  ageYears: number | null
  age: TransportAgeState
  recorder: TransportRecorderState
  verdict: TransportVehicleVerdict
  /** Lo que falta o incumple, en lenguaje de la faena; vacío si cumple. */
  problems: string[]
}

/**
 * Evalúa el vehículo. La antigüedad se cuenta por año calendario (año de hoy en
 * Chile menos año de fabricación). `hasRecorder` es `null` cuando la plataforma
 * no tiene el dato: el veredicto queda «pendiente», nunca «cumple» por omisión.
 */
export function assessTransportVehicle(args: {
  year: number | null | undefined
  hasRecorder: boolean | null | undefined
  /** Año calendario de referencia (`codeYear()`). */
  currentYear: number
}): TransportVehicleAssessment {
  const problems: string[] = []
  const year = args.year && Number.isInteger(args.year) && args.year > 1900 ? args.year : null
  const ageYears = year === null ? null : Math.max(0, args.currentYear - year)
  const age: TransportAgeState = ageYears === null ? "sin_anio" : ageYears <= TRANSPORT_VEHICLE_MAX_AGE_YEARS ? "ok" : "excede"
  if (age === "excede") problems.push(`Tiene ${ageYears} años: el máximo es ${TRANSPORT_VEHICLE_MAX_AGE_YEARS}.`)
  if (age === "sin_anio") problems.push("Falta el año de fabricación en la flota.")

  const recorder: TransportRecorderState = args.hasRecorder === true ? "con_registrador" : args.hasRecorder === false ? "sin_registrador" : "sin_informar"
  if (recorder === "sin_registrador") problems.push("No lleva tacógrafo ni otro registrador de velocidad y distancia.")
  if (recorder === "sin_informar") problems.push("Falta informar si lleva tacógrafo u otro registrador.")

  const verdict: TransportVehicleVerdict = age === "excede" || recorder === "sin_registrador"
    ? "no_cumple"
    : age === "ok" && recorder === "con_registrador" ? "cumple" : "pendiente"
  return { ageYears, age, recorder, verdict, problems }
}

export const TRANSPORT_VERDICT_LABEL: Record<TransportVehicleVerdict, string> = {
  cumple: "Cumple",
  no_cumple: "No cumple",
  pendiente: "Por completar",
}

/** Tipos de equipo que el control de transporte considera (texto libre del snapshot `fuel_vehicles.type`). */
export const TRANSPORT_VEHICLE_TYPE_PATTERN = /cami[oó]n|tracto|ampliroll|tolva|semirremolque|remolque|rampla|cisterna/i

/* ── Residuos peligrosos (DS 148/2003 MINSAL) ─────────────────────────────── */

export const WASTE_BASIS =
  "DS 148/2003 MINSAL: los residuos peligrosos del taller van con plan, almacenamiento, transporte y destinatario autorizado. Verificar los artículos en LeyChile."

export const WASTE_HAZARD_CLASSES = ["toxicidad", "inflamabilidad", "reactividad", "corrosividad", "otra"] as const
export type WasteHazardClass = (typeof WASTE_HAZARD_CLASSES)[number]

export const WASTE_HAZARD_LABEL: Record<WasteHazardClass, string> = {
  toxicidad: "Toxicidad",
  inflamabilidad: "Inflamabilidad",
  reactividad: "Reactividad",
  corrosividad: "Corrosividad",
  otra: "Otra",
}

export const WASTE_UNITS = ["kg", "l", "unidad"] as const
export const WASTE_UNIT_LABEL: Record<(typeof WASTE_UNITS)[number], string> = { kg: "kg", l: "litros", unidad: "unidades" }

/**
 * Un retiro queda «sin destinatario autorizado» mientras no tenga destinatario
 * ni referencia SIDREP: el registro existe, pero no acredita el destino.
 */
export function wasteRecordGaps(record: { removedOn: string | null; destinationName: string | null; carrierName: string | null; sidrepReference: string | null }): string[] {
  if (!record.removedOn) return []
  const gaps: string[] = []
  if (!record.carrierName) gaps.push("transportista")
  if (!record.destinationName) gaps.push("destinatario autorizado")
  if (!record.sidrepReference) gaps.push("N° de declaración SIDREP")
  return gaps
}

/* ── Recordatorios de vencimiento (RIE-17), para «Atención requerida» ─────── */

export interface SubstanceReminder {
  id: string
  kind: "hds_faltante" | "lodo_autorizacion"
  title: string
  detail: string
  dueDate: string | null
  tone: "danger" | "warning" | "neutral"
  href: string
  worksiteId: string | null
}
