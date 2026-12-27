import { z } from "zod"
import { isCivilDate } from "./civil-date"

export { isCivilDate }

export function civilDate(message = "Fecha inválida") {
  // El mensaje va también en `z.string`: un campo vacío que no viaja en el formulario contestaría en inglés.
  return z.string(message).refine(isCivilDate, message)
}

/**
 * Rango de fechas civiles `from`/`to`, con `from <= to` validado en el propio
 * schema. Antes los importadores Aramco/Copec validaban el orden a mano
 * después del parse, con mensajes distintos por módulo.
 */
export function civilDateRange(options?: {
  required?: boolean
  message?: string
}) {
  const date = civilDate()
  const rangeMessage = options?.message ?? "La fecha desde no puede ser posterior a la fecha hasta"

  if (options?.required) {
    return z
      .object({ from: date, to: date })
      .superRefine((data: { from: string; to: string }, ctx) => {
        if (data.from > data.to) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["to"], message: rangeMessage })
        }
      })
  }

  return z
    .object({ from: date.optional(), to: date.optional() })
    .superRefine((data: { from?: string; to?: string }, ctx) => {
      if (data.from && data.to && data.from > data.to) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["to"], message: rangeMessage })
      }
    })
}
