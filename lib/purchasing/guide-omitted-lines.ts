import { formatQty } from "@/lib/utils"

/**
 * El texto con que se dice, en la recepción y al preparar otro despacho, qué líneas no viajan en la guía y qué hacer (F67). Módulo puro
 * (sin base de datos): lo leen el servicio, la acción y la página. Recibe sólo lo que muestra, para que no dependa del tipo del servicio.
 */
export interface OmittedGuideLineText {
  name: string
  quantity: number
  unitOfMeasure: string
}

/** Cuántas líneas se nombran antes de resumir el resto («y 2 más»): el aviso llega entero a quien lo lee. */
const NAMED_LINES = 3

export function omittedGuideLinesNotice(lines: readonly OmittedGuideLineText[]): string {
  if (lines.length === 0) return ""
  const described = lines.slice(0, NAMED_LINES).map((line) => `«${line.name}» (${formatQty(line.quantity, line.unitOfMeasure)})`)
  const rest = lines.length - NAMED_LINES
  const names = `${described.join(", ")}${rest > 0 ? ` y ${rest} más` : ""}`
  return lines.length === 1
    ? `${names} no viaja en una guía: se pidió en texto libre y una guía sólo lleva productos del catálogo. Se recibe en la faena con «Recepción en faena», sin guía.`
    : `${names} no viajan en una guía: se pidieron en texto libre y una guía sólo lleva productos del catálogo. Se reciben en la faena con «Recepción en faena», sin guía.`
}
