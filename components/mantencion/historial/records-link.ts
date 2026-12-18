/**
 * Enlace del Historial a «Registros firmados» para un equipo.
 *
 * En el Historial `equipo` es el id del vehículo; en Registros es una búsqueda de texto por folio, código o patente
 * (`searchCondition`, sobre la foto del equipo al firmar). Pasar el id abre una lista vacía (SIM-HIS-1): se pasa el
 * código, o la patente si el equipo no tiene código.
 */
export const RECORDS_PATH = "/mantencion/registros"

export function recordsHrefForEquipment(equipment: { code: string | null; plate: string } | null | undefined): string {
  const text = equipment?.code?.trim() || equipment?.plate?.trim()
  return text ? `${RECORDS_PATH}?equipo=${encodeURIComponent(text)}` : RECORDS_PATH
}
