import { PRODUCT_UNITS } from "@/lib/products/units"

export interface SparePartUnit {
  code: string
  label: string
}

/**
 * Las unidades de medida de la plataforma (`PRODUCT_UNITS`), en su orden. Todas
 * son elegibles (no hay unidades apagadas que filtrar); un repuesto con un código
 * histórico fuera de la lista se muestra con el código tal cual.
 */
export function loadSparePartUnits(): SparePartUnit[] {
  return PRODUCT_UNITS.map((unit) => ({ code: unit.code, label: unit.label }))
}
