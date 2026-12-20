import { toCode } from "@/lib/utils"

/**
 * El código que se propone al escribir el nombre de una faena: mayúsculas, guiones y como mucho 20
 * caracteres (el máximo del esquema), sin dejar un guion colgando al cortar. Lo usa el formulario al teclear
 * y la acción al crear si el código llegó vacío: «se genera solo» tiene que ser cierto aunque se borre el campo.
 */
export function suggestWorksiteCode(name: string): string {
  return toCode(name).slice(0, 20).replace(/-+$/, "")
}

export const COLUMNS = [
  { key: "name", label: "Faena", sortable: true },
  { key: "code", label: "Código", sortable: true, width: "w-32" },
  { key: "region", label: "Región", sortable: true },
  { key: "isActive", label: "Estado", sortable: true },
  { key: "", label: "", sortable: false, width: "w-28" },
]

export const CONTRACT = {
  name: "Faenas",
  columns: COLUMNS,
  searchKeys: ["name", "code", "region"],
  hasMobileView: true,
}
