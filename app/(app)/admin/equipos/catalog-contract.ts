export const COLUMNS = [
  { key: "code", label: "Código", sortable: true, width: "w-32" },
  { key: "name", label: "Equipo", sortable: true },
  { key: "kind", label: "Tipo", sortable: true, width: "w-32" },
  { key: "worksiteName", label: "Faena", sortable: true },
  { key: "serialNumber", label: "N° de serie", sortable: true, width: "w-36" },
  { key: "isActive", label: "Estado", sortable: true, width: "w-24" },
  { key: "", label: "", sortable: false, width: "w-16" },
]

export const CONTRACT = {
  name: "Equipos de servicio",
  columns: COLUMNS,
  searchKeys: ["code", "name", "kind", "worksiteName", "serialNumber", "brand", "model"],
  hasMobileView: true,
}

/**
 * Familias que el catálogo ya usa. Son sugerencias para el `datalist` del
 * formulario, no una lista cerrada: sumar una familia es escribirla y ya.
 */
export const KNOWN_EQUIPMENT_KINDS = ["monogas", "alcotest"] as const

// Las etiquetas viven en lib/products/service-items.ts: el alta automática de
// equipos (servidor) nombra las fichas nuevas con ellas y no puede importar
// desde app/.
import { equipmentKindLabel } from "@/lib/products/service-items"
export { EQUIPMENT_KIND_LABELS, equipmentKindLabel } from "@/lib/products/service-items"

export interface EquipmentKindOption { value: string; label: string }

/**
 * Los tipos que se pueden elegir al registrar un equipo: los conocidos, los que
 * ya usan los equipos registrados y los que declaran los servicios del catálogo.
 * Una lista y no un texto libre: el tipo se compara con `products.equipment_kind`
 * y escribirlo («Monogás») rompía ese cruce.
 */
export function equipmentKindOptions(...sources: Array<Iterable<string | null | undefined>>): EquipmentKindOption[] {
  const kinds = new Set<string>(KNOWN_EQUIPMENT_KINDS)
  // Sólo valores que la ficha puede guardar (`service_equipment_kind_normalized`): minúsculas, sin espacios ni tildes.
  for (const source of sources) for (const kind of source) if (kind && /^[a-z0-9._-]+$/.test(kind)) kinds.add(kind)
  return [...kinds]
    .map((value) => ({ value, label: equipmentKindLabel(value) }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"))
}
