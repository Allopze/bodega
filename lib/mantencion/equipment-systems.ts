/**
 * Partes del equipo que afecta una orden de trabajo (ficha con el camión, 2026-12-31): el catálogo CERRADO con que se pide una OT
 * («¿Qué parte falla?») y con que la ficha del equipo pinta la falla sobre el dibujo.
 *
 * No es la especialidad del trabajo (`SPECIALTIES`: quién lo hace) ni el grupo de la pauta (qué se revisa): es dónde está el problema,
 * en las seis partes que cualquiera reconoce mirando el equipo. Es opcional y admite varias: uno de cada cinco trabajos toca dos o más,
 * y otro tanto no cabe en ninguna.
 *
 * Es la única fuente de la lista: el CHECK de `mant_work_orders.affected_systems` la lee de aquí. Agregar un valor exige una migración
 * nueva que cambie el CHECK. Puro: sin base de datos ni servidor.
 */

export const EQUIPMENT_SYSTEMS = ["motor", "transmision", "frenos", "neumaticos", "hidraulico", "electrico"] as const

export type EquipmentSystem = (typeof EQUIPMENT_SYSTEMS)[number]

export const EQUIPMENT_SYSTEM_LABELS: Record<EquipmentSystem, string> = {
  motor: "Motor",
  transmision: "Transmisión",
  frenos: "Frenos",
  neumaticos: "Neumáticos",
  hidraulico: "Hidráulico",
  electrico: "Eléctrico",
}

export function isEquipmentSystem(value: unknown): value is EquipmentSystem {
  return typeof value === "string" && (EQUIPMENT_SYSTEMS as readonly string[]).includes(value)
}

/** Las partes guardadas: sólo las conocidas, sin repetir y en el orden del catálogo (dos listas iguales dan el mismo texto). */
export function equipmentSystemsOf(value: readonly string[] | null | undefined): EquipmentSystem[] {
  const stored = new Set(value ?? [])
  return EQUIPMENT_SYSTEMS.filter((system) => stored.has(system))
}

/** El nombre de la parte en este equipo: una excavadora o un bulldozer no tiene neumáticos, tiene orugas. */
export function equipmentSystemLabel(system: EquipmentSystem, options: { tracked?: boolean } = {}): string {
  return system === "neumaticos" && options.tracked ? "Orugas" : EQUIPMENT_SYSTEM_LABELS[system]
}

const conjunction = new Intl.ListFormat("es", { type: "conjunction" })

/** «Motor, Frenos y Neumáticos». Vacío si no hay ninguna. */
export function equipmentSystemsText(systems: readonly EquipmentSystem[], options: { tracked?: boolean } = {}): string {
  return conjunction.format(systems.map((system) => equipmentSystemLabel(system, options)))
}
