/**
 * Características de un equipo de Mantención (matrices de pautas, 2026-12-02): el catálogo CERRADO que decide qué puntos de
 * una pauta le tocan. Un punto con `requires` vacío aplica siempre; con valores, aplica si el equipo tiene ALGUNA de esas
 * características (`checklistFor`, `lib/mantencion/schedule.ts`).
 *
 * Es la única fuente de la lista: el CHECK de `mant_equipment_profiles.features` y el de `mant_schedule_items.requires`
 * (db/schema) la leen de aquí, y una prueba compara el SQL de la migración con este arreglo. Agregar un valor exige una
 * migración nueva que cambie el CHECK. Puro: sin base de datos ni servidor, lo puede importar la app del mecánico.
 */

export const MANT_EQUIPMENT_FEATURES = [
  "ampliroll", "pluma", "aljibe", "recolector",
  "tracto",
  "gas", "diesel",
  "orugas", "ruedas",
  "remolque_batea", "remolque_carro", "semirremolque", "acoplado", "volteo", "contenedor", "forestal",
] as const

export type MantEquipmentFeature = (typeof MANT_EQUIPMENT_FEATURES)[number]

export const MANT_EQUIPMENT_FEATURE_LABELS: Record<MantEquipmentFeature, string> = {
  ampliroll: "Ampliroll",
  pluma: "Pluma",
  aljibe: "Aljibe",
  recolector: "Recolector",
  tracto: "Tracto (quinta rueda)",
  gas: "Gas",
  diesel: "Diésel",
  orugas: "Orugas",
  ruedas: "Ruedas",
  remolque_batea: "Batea",
  remolque_carro: "Carro",
  semirremolque: "Semirremolque",
  acoplado: "Acoplado",
  volteo: "Volteo",
  contenedor: "Contenedor",
  forestal: "Forestal",
}

/** Grupos para mostrar las casillas. Cada característica aparece en un solo grupo. */
export const MANT_EQUIPMENT_FEATURE_GROUPS: ReadonlyArray<{ name: string; features: readonly MantEquipmentFeature[] }> = [
  { name: "Equipo montado", features: ["ampliroll", "pluma", "aljibe", "recolector"] },
  { name: "Camión", features: ["tracto"] },
  { name: "Combustible", features: ["gas", "diesel"] },
  { name: "Tren de rodado", features: ["orugas", "ruedas"] },
  { name: "Remolque arrastrado", features: ["remolque_batea", "remolque_carro", "semirremolque", "acoplado", "volteo", "contenedor", "forestal"] },
]

export function isMantEquipmentFeature(value: unknown): value is MantEquipmentFeature {
  return typeof value === "string" && (MANT_EQUIPMENT_FEATURES as readonly string[]).includes(value)
}

/**
 * Valida una lista de características que llega de un formulario, de la app o de la carga: sólo valores del catálogo, sin
 * repetir, en el orden del catálogo (así dos listas iguales dan el mismo texto y la misma comparación). Una lista vacía es válida.
 */
export function parseMantEquipmentFeatures(values: readonly unknown[]): { ok: true; features: MantEquipmentFeature[] } | { ok: false; message: string } {
  const unknown = values.filter((value) => !isMantEquipmentFeature(value))
  if (unknown.length > 0) {
    const names = unknown.map((value) => String(value)).join(", ")
    return { ok: false, message: `Hay características que no están en la lista: ${names}.` }
  }
  const wanted = new Set(values as MantEquipmentFeature[])
  return { ok: true, features: MANT_EQUIPMENT_FEATURES.filter((feature) => wanted.has(feature)) }
}

/** Las etiquetas de una lista, en el orden del catálogo: «Ampliroll, Pluma». Vacío si no hay ninguna. */
export function mantEquipmentFeatureLabels(features: readonly string[]): string {
  return MANT_EQUIPMENT_FEATURES
    .filter((feature) => features.includes(feature))
    .map((feature) => MANT_EQUIPMENT_FEATURE_LABELS[feature])
    .join(", ")
}

/** «aplica si tiene Ampliroll o Pluma», o «aplica siempre» si el punto no tiene condición. */
export function mantRequiresText(requires: readonly string[]): string {
  if (requires.length === 0) return "aplica siempre"
  return `aplica si tiene ${mantEquipmentFeatureLabels(requires).split(", ").join(" o ")}`
}
