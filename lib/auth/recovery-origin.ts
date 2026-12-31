import { MANT_APP_PATH } from "@/lib/mantencion/app-links"

/**
 * Desde dónde se pidió recuperar la contraseña (M11). «Olvidaste tu contraseña?» de la app del mecánico abre
 * `/recuperar?origen=mantencion`; ese origen viaja por las páginas de recuperación y por el enlace del correo, y cada
 * salida vuelve al ingreso de la app en vez del login de escritorio. `/mi` hace lo mismo con `origen=mi`.
 *
 * Lista blanca: el valor llega por la URL (o por un campo oculto) y es de quien la arme, así que sólo se reconoce lo
 * que está aquí. Cualquier otra cosa (arreglos repetidos, un destino, basura) se descarta y la salida cae a `/login`.
 * Nunca se usa el valor como destino: se traduce a una ruta fija de este archivo.
 */
const RECOVERY_DESTINATIONS = {
  mantencion: `${MANT_APP_PATH}/entrar`,
  mi: "/mi/entrar",
} as const

export type RecoveryOrigin = keyof typeof RECOVERY_DESTINATIONS

export function validRecoveryOrigin(value: unknown): RecoveryOrigin | null {
  return typeof value === "string" && Object.hasOwn(RECOVERY_DESTINATIONS, value) ? (value as RecoveryOrigin) : null
}

/** A dónde vuelve quien sale de la recuperación: el ingreso de su app, o `/login` si el origen no es válido. */
export function recoveryLoginHref(origin: RecoveryOrigin | null): string {
  return origin ? RECOVERY_DESTINATIONS[origin] : "/login"
}

/** Una ruta de la recuperación (`/recuperar`, `/recuperar/<token>`) conservando el origen válido. */
export function recoveryHref(path: string, origin: RecoveryOrigin | null): string {
  return origin ? `${path}?origen=${origin}` : path
}
