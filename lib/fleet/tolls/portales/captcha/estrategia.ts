import type { CanalCaptcha, ModoCaptcha } from "./tipos"

export interface EstadoSeleccionCanal {
  modo: ModoCaptcha
  hayAudio: boolean
  hayVision: boolean
  audioBloqueado: boolean
  tableroDisponible: boolean
  ultimoCanal: CanalCaptcha | null
  /** Lado del tablero detectado (3 o 4). En 4×4 se prioriza audio si está disponible. */
  grid?: 3 | 4
}

/**
 * Elige el canal del siguiente intento de resolución.
 *
 * - `vision` / `audio`: fuerza el canal pedido y solo cae al otro si el
 *   preferido no está disponible (en `vision`, `audioBloqueado` también cuenta
 *   como no disponible).
 * - `auto`: con ambos canales disponibles prefiere visión si el tablero ya
 *   está montado y audio si no; alterna respecto de `ultimoCanal` para no
 *   repetir el canal que acaba de fallar. Con un solo canal disponible lo
 *   mantiene.
 */
export function siguienteCanal(estado: EstadoSeleccionCanal): CanalCaptcha | null {
  const { modo, hayAudio, hayVision, audioBloqueado, tableroDisponible, ultimoCanal, grid } = estado
  const audioDisponible = hayAudio && !audioBloqueado
  const esCuatroPorCuatro = grid === 4

  if (modo === "vision") {
    if (hayVision) return "vision"
    if (audioDisponible) return "audio"
    return null
  }

  if (modo === "audio") {
    if (audioDisponible) return "audio"
    if (hayVision) return "vision"
    return null
  }

  // modo === "auto"
  if (!hayVision && !audioDisponible) return null
  if (hayVision && !audioDisponible) return "vision"
  if (!hayVision && audioDisponible) return "audio"

  const preferido: CanalCaptcha =
    esCuatroPorCuatro && audioDisponible ? "audio" : tableroDisponible ? "vision" : "audio"
  if (ultimoCanal === preferido) return preferido === "vision" ? "audio" : "vision"
  return preferido
}
