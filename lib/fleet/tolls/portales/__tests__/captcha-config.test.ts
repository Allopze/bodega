import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  captchaLocalHabilitado,
  ffmpegBin,
  hayClasificadorVision,
  hayMotorCaptcha,
  hayTranscriptor,
  intentosCaptchaPorDefecto,
  modoCaptchaPorDefecto,
  pythonPorDefecto,
  pythonVision,
  rutaModeloVision,
  scriptVision,
  transcriptorPorDefecto,
  umbrales4x4PorDefecto,
} from "../captcha/config"

const VARIABLES = [
  "CAPTCHA_PYTHON",
  "CAPTCHA_FFMPEG",
  "FFMPEG_BIN",
  "CAPTCHA_TRANSCRIBER",
  "CAPTCHA_VISION_SCRIPT",
  "CAPTCHA_VISION_MODELO",
  "CAPTCHA_VISION_PYTHON",
  "CAPTCHA_MODO",
  "CAPTCHA_LOCAL",
  "CAPTCHA_INTENTOS",
  "CAPTCHA_UMBRAL_4X4",
  "CAPTCHA_UMBRAL_4X4_SEGUNDO",
] as const

beforeEach(() => {
  for (const nombre of VARIABLES) vi.stubEnv(nombre, undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("configuración del CAPTCHA local", () => {
  describe("intérpretes y scripts", () => {
    it("pythonPorDefecto respeta CAPTCHA_PYTHON", () => {
      vi.stubEnv("CAPTCHA_PYTHON", "/ruta/captcha/python")
      expect(pythonPorDefecto()).toBe("/ruta/captcha/python")
    })


    it("ffmpegBin prioriza variables explícitas sobre el binario del PATH", () => {
      vi.stubEnv("CAPTCHA_FFMPEG", "/ruta/captcha/ffmpeg")
      vi.stubEnv("FFMPEG_BIN", "/ruta/ffmpeg")
      expect(ffmpegBin()).toBe("/ruta/captcha/ffmpeg")
      vi.stubEnv("CAPTCHA_FFMPEG", undefined)
      expect(ffmpegBin()).toBe("/ruta/ffmpeg")
    })

    it("transcriptorPorDefecto respeta CAPTCHA_TRANSCRIBER", () => {
      vi.stubEnv("CAPTCHA_TRANSCRIBER", "/ruta/captcha/transcribir.py")
      expect(transcriptorPorDefecto()).toBe("/ruta/captcha/transcribir.py")
    })


    it("transcriptorPorDefecto apunta por defecto al script de esta carpeta", () => {
      expect(transcriptorPorDefecto()).toMatch(/portales[/\\]captcha[/\\]transcribir_captcha\.py$/)
    })

    it("scriptVision respeta CAPTCHA_VISION_SCRIPT", () => {
      vi.stubEnv("CAPTCHA_VISION_SCRIPT", "/ruta/captcha/vision.py")
      expect(scriptVision()).toBe("/ruta/captcha/vision.py")
    })


    it("scriptVision apunta por defecto al script de esta carpeta", () => {
      expect(scriptVision()).toMatch(/portales[/\\]captcha[/\\]vision\.py$/)
    })

    it("pythonVision respeta CAPTCHA_VISION_PYTHON", () => {
      vi.stubEnv("CAPTCHA_VISION_PYTHON", "/ruta/captcha/vision-python")
      expect(pythonVision()).toBe("/ruta/captcha/vision-python")
    })


    it("rutaModeloVision devuelve cadena vacía cuando el modelo explícito no existe", () => {
      expect(rutaModeloVision({ modelo: "/ruta/inexistente/no.onnx" })).toBe("")
    })
  })

  describe("modo y activación", () => {
    it("modoCaptchaPorDefecto respeta CAPTCHA_MODO", () => {
      vi.stubEnv("CAPTCHA_MODO", "audio")
      expect(modoCaptchaPorDefecto()).toBe("audio")
    })


    it("modoCaptchaPorDefecto devuelve auto sin variables o con un valor inválido", () => {
      expect(modoCaptchaPorDefecto()).toBe("auto")
      vi.stubEnv("CAPTCHA_MODO", "invalido")
      expect(modoCaptchaPorDefecto()).toBe("auto")
    })

    it("captchaLocalHabilitado se desactiva con off, 0 o false", () => {
      for (const valor of ["off", "0", "false"]) {
        vi.stubEnv("CAPTCHA_LOCAL", valor)
        expect(captchaLocalHabilitado()).toBe(false)
      }
    })

    it("captchaLocalHabilitado está activo por defecto y con auto", () => {
      expect(captchaLocalHabilitado()).toBe(true)
      vi.stubEnv("CAPTCHA_LOCAL", "auto")
      expect(captchaLocalHabilitado()).toBe(true)
    })

    it("intentosCaptchaPorDefecto respeta CAPTCHA_INTENTOS y el valor por defecto", () => {
      expect(intentosCaptchaPorDefecto(3)).toBe(3)
      expect(intentosCaptchaPorDefecto(2)).toBe(2)
      vi.stubEnv("CAPTCHA_INTENTOS", "5")
      expect(intentosCaptchaPorDefecto(3)).toBe(5)
    })

    it("intentosCaptchaPorDefecto ignora valores inválidos", () => {
      for (const valor of ["abc", "-1", "0"]) {
        vi.stubEnv("CAPTCHA_INTENTOS", valor)
        expect(intentosCaptchaPorDefecto(3)).toBe(3)
      }
    })

    it("umbrales4x4PorDefecto usa los valores históricos y respeta el entorno", () => {
      expect(umbrales4x4PorDefecto()).toEqual({ dominante: 0.58, segundo: 0.35 })
      vi.stubEnv("CAPTCHA_UMBRAL_4X4", "0.5")
      vi.stubEnv("CAPTCHA_UMBRAL_4X4_SEGUNDO", "0.25")
      expect(umbrales4x4PorDefecto()).toEqual({ dominante: 0.5, segundo: 0.25 })
    })

    it("umbrales4x4PorDefecto ignora valores fuera de rango", () => {
      for (const valor of ["abc", "-0.1", "1.5"]) {
        vi.stubEnv("CAPTCHA_UMBRAL_4X4", valor)
        expect(umbrales4x4PorDefecto().dominante).toBe(0.58)
      }
    })
  })

  describe("detección de disponibilidad del motor", () => {
    it("hayTranscriptor es false cuando el script transcriptor no existe", () => {
      vi.stubEnv("CAPTCHA_TRANSCRIBER", "/ruta/inexistente/transcribir_captcha.py")
      expect(hayTranscriptor()).toBe(false)
    })

    it("hayClasificadorVision es false cuando el script y el modelo no existen", () => {
      vi.stubEnv("CAPTCHA_VISION_SCRIPT", "/ruta/inexistente/vision.py")
      vi.stubEnv("CAPTCHA_VISION_MODELO", "/ruta/inexistente/no.onnx")
      expect(hayClasificadorVision()).toBe(false)
    })

    it("hayMotorCaptcha es false cuando no hay transcriptor ni clasificador", () => {
      vi.stubEnv("CAPTCHA_TRANSCRIBER", "/ruta/inexistente/transcribir_captcha.py")
      vi.stubEnv("CAPTCHA_VISION_SCRIPT", "/ruta/inexistente/vision.py")
      vi.stubEnv("CAPTCHA_VISION_MODELO", "/ruta/inexistente/no.onnx")
      expect(hayMotorCaptcha()).toBe(false)
    })
  })
})
