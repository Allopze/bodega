import { z } from "zod"

/** Lo que se muestra bajo un campo obligatorio que llegó vacío. */
export const REQUIRED_FIELD_MESSAGE = "Completa este campo"

/**
 * Un campo que el formulario no envió (`undefined`/`null`) o envió en blanco
 * contra un mínimo de 1 carácter es, para quien llena el formulario, un campo
 * obligatorio vacío. El locale `es` lo describe en términos del esquema
 * («Entrada inválida: se esperaba texto, recibido indefinido», «Demasiado
 * pequeño: se esperaba que texto tuviera >=1 caracteres»), que es lo que veía
 * «Nuevo vehículo» al enviarse vacío (revisión de admin 2026-12-19).
 *
 * Devuelve `undefined` para todo lo demás: Zod sigue entonces con el locale.
 */
export function requiredFieldError(issue: {
  code?: string
  input?: unknown
  origin?: string
  minimum?: number | bigint
}): string | undefined {
  if (issue.code === "invalid_type" && (issue.input === undefined || issue.input === null)) {
    return REQUIRED_FIELD_MESSAGE
  }
  if (
    issue.code === "too_small" &&
    issue.origin === "string" &&
    Number(issue.minimum) === 1 &&
    typeof issue.input === "string" &&
    issue.input.trim() === ""
  ) {
    return REQUIRED_FIELD_MESSAGE
  }
  return undefined
}

/**
 * Mensajes de Zod en español para toda la aplicación.
 *
 * Buena parte de los esquemas declara reglas sin mensaje propio (`min(10)`,
 * `uuid()`): sin locale, esos mensajes salen en inglés («Too small: expected
 * string to have >=10 characters») y no se pueden mostrar al usuario, así que
 * `safeActionMessage` los tapaba con un texto genérico y la persona nunca sabía
 * qué corregir. Con el locale, `actionErrorResult` puede mostrarlos tal cual.
 *
 * `customError` va antes que el locale y sólo reescribe el caso «campo
 * obligatorio vacío» (`requiredFieldError`); los mensajes propios de cada
 * esquema siguen teniendo prioridad sobre ambos.
 *
 * `z.config` escribe en `globalThis.__zod_globalConfig`, compartido por todas
 * las copias del módulo en el proceso: basta llamarlo una vez por runtime
 * (servidor en `instrumentation.ts`, cliente en `use-client-validation`).
 */
export function configureZodLocale(): void {
  z.config(z.locales.es())
  z.config({ customError: requiredFieldError })
}
