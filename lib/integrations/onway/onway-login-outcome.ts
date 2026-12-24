/**
 * Qué dice la página de Auth0 cuando el inicio de sesión no termina.
 *
 * Seguir en Auth0 al vencer el plazo no prueba que la clave esté mala: el
 * 2026-12-21 y el 2026-12-23 se avisó un rechazo y la corrida siguiente entró
 * con la misma cuenta. Sólo cuenta como rechazo lo que la página dice.
 *
 * Se mira el texto visible y no el DOM: Auth0 advierte que las clases y la
 * estructura de Universal Login cambian en cada versión, y el formulario trae
 * desde el inicio mensajes de validación ocultos.
 */

/** En inglés es como Auth0 pinta hoy el formulario de Entel; en español, por si cambia el idioma. */
const REJECTED_PATTERNS = [
  /\b(?:wrong|incorrect|invalid)\s+(?:e-?mail|user\s?name|password|credentials)/i,
  /(?:contraseña|usuario|correo|credenciales)[^.\n]{0,40}(?:incorrect|inv[áa]lid|err[óo]ne)/i,
]

export function saysOnwayCredentialsRejected(pageText: string): boolean {
  return REJECTED_PATTERNS.some((pattern) => pattern.test(pageText))
}

const MAX_LOGGED_TEXT = 300

/** Texto de la página para el log: en una línea, acotado y sin correos. */
export function onwayLoginTextForLog(pageText: string): string {
  return pageText.replace(/\S+@\S+/g, "[correo]").replace(/\s+/g, " ").trim().slice(0, MAX_LOGGED_TEXT)
}
