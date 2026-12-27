/** El motivo de un acto irreversible: su campo de zod y, desde `reason-rules.ts`, la regla y sus umbrales. */
import { z } from "zod"
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH } from "./reason-rules"

export * from "./reason-rules"

/**
 * El campo de motivo, con el mensaje ya redactado. `what` completa la frase
 * «Explica ...» y por eso va en infinitivo o como sustantivo: «por qué se anula
 * la guía», «el ajuste de inventario».
 */
export function reasonSchema(what: string) {
  return z.string()
    .trim()
    .min(REASON_MIN_LENGTH, `Explica ${what} en al menos ${REASON_MIN_LENGTH} caracteres`)
    .max(REASON_MAX_LENGTH, `El motivo no puede superar ${REASON_MAX_LENGTH} caracteres`)
}
