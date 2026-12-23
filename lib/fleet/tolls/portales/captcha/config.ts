import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { DIR_CAPTCHA, DIR_DATA } from "../config"
import type { ModoCaptcha, OpcionesCaptcha, OpcionesVision } from "./tipos"

/**
 * Configuración del motor local de CAPTCHA (`CAPTCHA_*`).
 *
 * La imagen del servicio de Peajes fija las rutas; en desarrollo se usa `python3` y los scripts
 * de esta carpeta. El motor tiene dos canales: audio (faster-whisper) y tablero de imágenes
 * (YOLO en ONNX). Los dos corren en el equipo: ni el audio ni las imágenes salen de él.
 */

function env(...nombres: string[]): string | undefined {
  for (const nombre of nombres) {
    const valor = process.env[nombre]?.trim()
    if (valor) return valor
  }
  return undefined
}

/** Intérprete con `faster-whisper` y `numpy`. */
export function pythonPorDefecto(): string {
  return env("CAPTCHA_PYTHON") ?? "python3"
}

/** Intérprete con `onnxruntime`, `numpy` y `PIL`. */
export function pythonVision(): string {
  return env("CAPTCHA_VISION_PYTHON", "CAPTCHA_PYTHON") ?? "python3"
}

/** Script Python que transcribe el WAV del captcha. */
export function transcriptorPorDefecto(): string {
  return env("CAPTCHA_TRANSCRIBER") ?? resolve(DIR_CAPTCHA, "transcribir_captcha.py")
}

/** Script Python que clasifica las casillas del desafío de imágenes. */
export function scriptVision(): string {
  return env("CAPTCHA_VISION_SCRIPT") ?? resolve(DIR_CAPTCHA, "vision.py")
}

/** Ruta al archivo `.onnx` del modelo de visión, o `""` si no está instalado. */
export function rutaModeloVision(opciones: OpcionesVision = {}): string {
  const ruta =
    opciones.modelo?.trim() || env("CAPTCHA_VISION_MODELO") || resolve(DIR_DATA, "modelos", "recaptcha_cls.onnx")
  return existsSync(ruta) ? ruta : ""
}

/** Binario de ffmpeg para convertir el audio del captcha a WAV. */
export function ffmpegBin(): string {
  return env("CAPTCHA_FFMPEG", "FFMPEG_BIN") ?? "ffmpeg"
}

/** true si hay un transcriptor usable (script + intérprete + ffmpeg). */
export function hayTranscriptor(opciones: OpcionesCaptcha = {}): boolean {
  if (!existsSync(opciones.transcriptor ?? transcriptorPorDefecto())) return false
  try {
    execFileSync(ffmpegBin(), ["-version"], { stdio: "ignore" })
    execFileSync(opciones.python ?? pythonPorDefecto(), ["-c", "import faster_whisper, numpy"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

/** true si el clasificador local está disponible (script + modelo ONNX + onnxruntime/numpy/Pillow). */
export function hayClasificadorVision(opciones: OpcionesVision = {}): boolean {
  if (!existsSync(opciones.script ?? scriptVision()) || !rutaModeloVision(opciones)) return false
  try {
    execFileSync(opciones.python ?? pythonVision(), ["-c", "import onnxruntime, numpy, PIL"], {
      stdio: "ignore",
      timeout: 30_000,
    })
    return true
  } catch {
    return false
  }
}

/** true si está disponible el clasificador de imágenes o el transcriptor de audio. */
export function hayMotorCaptcha(opciones: OpcionesCaptcha = {}): boolean {
  return hayClasificadorVision(opciones.vision) || hayTranscriptor(opciones)
}

/** Modo de resolución por defecto (`CAPTCHA_MODO` → `auto`). */
export function modoCaptchaPorDefecto(): ModoCaptcha {
  const valor = env("CAPTCHA_MODO")?.toLowerCase()
  if (valor === "audio" || valor === "vision" || valor === "auto") return valor
  return "auto"
}

/** false si `CAPTCHA_LOCAL` desactiva el motor local. */
export function captchaLocalHabilitado(): boolean {
  const valor = process.env.CAPTCHA_LOCAL?.trim().toLowerCase()
  if (!valor) return true
  return !["off", "0", "false", "no"].includes(valor)
}

/** Intentos por defecto para el captcha (`CAPTCHA_INTENTOS` si es entero positivo). */
export function intentosCaptchaPorDefecto(porDefecto: number): number {
  const valor = Number(process.env.CAPTCHA_INTENTOS?.trim())
  return Number.isInteger(valor) && valor > 0 ? valor : porDefecto
}

function umbralEnv(nombre: string, porDefecto: number): number {
  const crudo = process.env[nombre]?.trim()
  const valor = Number(crudo)
  if (!crudo || !Number.isFinite(valor) || valor < 0 || valor > 1) return porDefecto
  return valor
}

/** Umbrales de selección para tableros 4×4 (`CAPTCHA_UMBRAL_4X4*`). */
export function umbrales4x4PorDefecto(): { dominante: number; segundo: number } {
  return {
    dominante: umbralEnv("CAPTCHA_UMBRAL_4X4", 0.58),
    segundo: umbralEnv("CAPTCHA_UMBRAL_4X4_SEGUNDO", 0.35),
  }
}
