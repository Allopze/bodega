/**
 * Cómo se reconoce la faena que hace de bodega de la oficina, sin dependencias:
 * la usan el servicio de guías de despacho (`resolveOfficeWorksite`) y el seed
 * de dev, que no puede importar ese servicio sin arrastrar medio backend.
 */

/** Ajustable sin tocar código: `system_settings.key`. */
export const OFFICE_WORKSITE_SETTING_KEY = "warehouse.office_worksite_id"

/** Fallback por nombre cuando no hay ajuste explícito. */
const OFFICE_WORKSITE_NAME_FALLBACKS = [
  "administracion", "oficina", "oficina central", "oficina chome", "casa matriz",
]

function normalizeName(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase()
}

/** ¿El nombre de la faena es uno de los que el respaldo reconoce como oficina? */
export function isOfficeWorksiteName(name: string): boolean {
  return OFFICE_WORKSITE_NAME_FALLBACKS.includes(normalizeName(name))
}
