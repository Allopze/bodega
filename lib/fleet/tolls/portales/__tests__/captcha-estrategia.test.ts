import { describe, expect, it } from "vitest"
import { siguienteCanal, type EstadoSeleccionCanal } from "../captcha/estrategia"

function estado(parcial: Partial<EstadoSeleccionCanal> = {}): EstadoSeleccionCanal {
  return {
    modo: "auto",
    hayAudio: true,
    hayVision: true,
    audioBloqueado: false,
    tableroDisponible: true,
    ultimoCanal: null,
    ...parcial,
  }
}

describe("estrategia de alternancia de canales del CAPTCHA", () => {
  describe("modo auto", () => {
    it("prefiere visión cuando el tablero está disponible y aún no se intentó ningún canal", () => {
      expect(siguienteCanal(estado({ tableroDisponible: true, ultimoCanal: null }))).toBe("vision")
    })

    it("alterna a audio después de intentar visión", () => {
      expect(siguienteCanal(estado({ ultimoCanal: "vision" }))).toBe("audio")
    })

    it("vuelve a visión después de intentar audio", () => {
      expect(siguienteCanal(estado({ ultimoCanal: "audio" }))).toBe("vision")
    })

    it("si el audio está bloqueado usa visión", () => {
      expect(siguienteCanal(estado({ audioBloqueado: true, ultimoCanal: "vision" }))).toBe("vision")
    })

    it("sin tablero de imágenes prefiere audio", () => {
      expect(siguienteCanal(estado({ tableroDisponible: false, ultimoCanal: null }))).toBe("audio")
    })

    it("sin tablero alterna a visión después de audio", () => {
      expect(siguienteCanal(estado({ tableroDisponible: false, ultimoCanal: "audio" }))).toBe("vision")
    })

    it("con solo visión disponible devuelve visión aunque el último canal haya sido visión", () => {
      expect(siguienteCanal(estado({ hayAudio: false, ultimoCanal: "vision" }))).toBe("vision")
    })

    it("con solo audio disponible devuelve audio aunque el último canal haya sido audio", () => {
      expect(siguienteCanal(estado({ hayVision: false, ultimoCanal: "audio" }))).toBe("audio")
    })

    it("con solo audio bloqueado no devuelve canal", () => {
      expect(siguienteCanal(estado({ hayVision: false, audioBloqueado: true, ultimoCanal: null }))).toBeNull()
    })

    it("devuelve null cuando no hay ningún canal disponible", () => {
      expect(siguienteCanal(estado({ hayAudio: false, hayVision: false }))).toBeNull()
    })
  })

  describe("modo visión forzado", () => {
    it("usa visión siempre que esté disponible aunque sea el último canal", () => {
      expect(siguienteCanal(estado({ modo: "vision", ultimoCanal: "vision" }))).toBe("vision")
    })

    it("cae a audio si no hay visión y el audio está disponible", () => {
      expect(
        siguienteCanal(estado({ modo: "vision", hayVision: false, hayAudio: true, audioBloqueado: false })),
      ).toBe("audio")
    })

    it("devuelve null si no hay visión y el audio está bloqueado", () => {
      expect(
        siguienteCanal(estado({ modo: "vision", hayVision: false, hayAudio: true, audioBloqueado: true })),
      ).toBeNull()
    })

    it("devuelve null si no hay visión ni audio", () => {
      expect(siguienteCanal(estado({ modo: "vision", hayVision: false, hayAudio: false }))).toBeNull()
    })
  })

  describe("tableros 4×4", () => {
    it("prefiere audio cuando el tablero es 4×4 y el audio está disponible", () => {
      expect(siguienteCanal(estado({ grid: 4, tableroDisponible: true, ultimoCanal: null }))).toBe("audio")
    })

    it("alterna a visión si el audio 4×4 acaba de fallar", () => {
      expect(siguienteCanal(estado({ grid: 4, tableroDisponible: true, ultimoCanal: "audio" }))).toBe("vision")
    })

    it("vuelve a audio tras un fallo de visión en 4×4", () => {
      expect(siguienteCanal(estado({ grid: 4, tableroDisponible: true, ultimoCanal: "vision" }))).toBe("audio")
    })

    it("si el audio está bloqueado en 4×4 usa visión", () => {
      expect(
        siguienteCanal(estado({ grid: 4, tableroDisponible: true, audioBloqueado: true, ultimoCanal: null })),
      ).toBe("vision")
    })

    it("en 4×4 con modo visión forzado respeta visión", () => {
      expect(
        siguienteCanal(estado({ grid: 4, modo: "vision", tableroDisponible: true, ultimoCanal: null })),
      ).toBe("vision")
    })

    it("mantiene visión primero en tableros 3×3", () => {
      expect(siguienteCanal(estado({ grid: 3, tableroDisponible: true, ultimoCanal: null }))).toBe("vision")
    })
  })

  describe("modo audio forzado", () => {
    it("usa audio siempre que esté disponible aunque sea el último canal", () => {
      expect(siguienteCanal(estado({ modo: "audio", ultimoCanal: "audio" }))).toBe("audio")
    })

    it("cae a visión si el audio está bloqueado", () => {
      expect(siguienteCanal(estado({ modo: "audio", audioBloqueado: true, hayVision: true }))).toBe("vision")
    })

    it("cae a visión si no hay audio", () => {
      expect(siguienteCanal(estado({ modo: "audio", hayAudio: false, hayVision: true }))).toBe("vision")
    })

    it("devuelve null si no hay audio disponible ni visión", () => {
      expect(siguienteCanal(estado({ modo: "audio", hayAudio: false, hayVision: false }))).toBeNull()
    })
  })
})
