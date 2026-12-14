import { formatDateRelative } from "@/lib/utils"

/**
 * Si el mecánico tiene la app conectada y cuándo la usó (AV-7, F9). Al asignar una OT el diálogo decía «Le avisamos por la app» sin
 * saber si ese mecánico la tiene: «La asigné y el mecánico dice que no le aparece; no sé si no tiene la app, si no sincronizó o si
 * no le llegó el correo». Módulo PURO (sin base de datos ni React): lo arma `resolveAppStates` (`notification-channels.ts`) y lo
 * leen el selector de mecánicos y el alta de una orden.
 */

export interface MechanicAppState {
  /** Tiene una credencial de dispositivo vigente (no revocada ni vencida): la misma regla que decide a dónde abre su aviso. */
  connected: boolean
  /** La última vez que alguno de sus teléfonos sincronizó con esa credencial; `null` si todavía no lo hizo. */
  lastUsedAt: string | null
}

/**
 * «Sin app conectada», «App conectada · última conexión hace 3 días», «App conectada · todavía no sincroniza». `null` si no se
 * consultó (quien arma la lista a mano). Los días son los civiles de Chile.
 */
export function mechanicAppStateText(state: MechanicAppState | undefined, now: Date = new Date()): string | null {
  if (!state) return null
  if (!state.connected) return "Sin app conectada"
  if (!state.lastUsedAt) return "App conectada · todavía no sincroniza"
  return `App conectada · última conexión ${formatDateRelative(state.lastUsedAt, now)}`
}
