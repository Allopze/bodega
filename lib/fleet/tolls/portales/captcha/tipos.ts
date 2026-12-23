import type { Page } from "patchright"

/** Cómo se obtuvo el token del captcha. */
export type ViaCaptcha = "instantaneo" | "audio" | "imagenes"

/** Modo de resolución: automático (alterna canales) o un canal forzado. */
export type ModoCaptcha = "auto" | "audio" | "vision"

/** Canal de desafío de un intento de resolución. */
export type CanalCaptcha = "audio" | "vision"

export interface OpcionesVision {
  /** Script Python que clasifica las casillas. */
  script?: string
  /** Intérprete Python con onnxruntime, numpy y Pillow. */
  python?: string
  /** Ruta al modelo ONNX (`recaptcha_cls.onnx`). */
  modelo?: string
  /** Probabilidad mínima para marcar una casilla. */
  umbral?: number
  /** Umbral dominante para tableros 4×4 (por defecto `CAPTCHA_UMBRAL_4X4` o 0.58). */
  umbral4x4?: number
  /** Umbral de segunda clase para tableros 4×4 (por defecto `CAPTCHA_UMBRAL_4X4_SEGUNDO` o 0.35). */
  umbralSegundo4x4?: number
  /** Directorio de trabajo para las imágenes capturadas (`data/captcha` por defecto). */
  dirTrabajo?: string
}

export interface OpcionesCaptcha {
  /** Ruta al script Python que transcribe el WAV y devuelve el texto por stdout. */
  transcriptor?: string
  /** Intérprete Python con `faster-whisper` y `numpy` instalados. */
  python?: string
  /** Intentos máximo de resolución. */
  intentos?: number
  /**
   * Se invoca cuando Google bloquea el canal de audio en todos los intentos.
   * Permite rotar el perfil del navegador (técnica de Recap-V2) para que Google
   * habilite el audio en el siguiente intento. Debe devolver la página nueva.
   */
  alBloquearAudio?: () => Promise<Page>
  /** Clasificador local de los desafíos de imágenes. */
  vision?: OpcionesVision
  /** log opcional para informar progreso. */
  log?: (mensaje: string) => void
  /** Prefijo de los mensajes de log (por defecto "CAPTCHA"). */
  etiqueta?: string
  /** Directorio de trabajo para archivos temporales (`data/captcha` por defecto). */
  dirTrabajo?: string
  /** Modo de resolución (por defecto `modoCaptchaPorDefecto()`). */
  modo?: ModoCaptcha
}

/**
 * Resultado de resolver el reCAPTCHA.
 *
 * `pagina` es la página donde quedó el token: puede ser distinta de la
 * original si hubo que rotar el navegador porque Google bloqueó el audio.
 */
export interface ResultadoCaptcha {
  ok: boolean
  pagina: Page
  /** Cómo se obtuvo el token; null si no se obtuvo. */
  via: ViaCaptcha | null
  /** true si Google bloqueó las consultas automatizadas de este equipo. */
  bloqueado: boolean
}
