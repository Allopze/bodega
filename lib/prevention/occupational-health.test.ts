import { describe, expect, it } from "vitest"
import { EXAM_WORK_TIME_NOTICE, canRespondToAdminOrgRequest } from "./occupational-health"

describe("salud ocupacional", () => {
  it("el trámite al organismo administrador sólo avanza y una solicitud cerrada no se reabre", () => {
    expect(canRespondToAdminOrgRequest("enviada", "en_curso")).toBe(true)
    expect(canRespondToAdminOrgRequest("enviada", "respondida")).toBe(true)
    expect(canRespondToAdminOrgRequest("respondida", "cerrada")).toBe(true)
    expect(canRespondToAdminOrgRequest("respondida", "en_curso")).toBe(false)
    expect(canRespondToAdminOrgRequest("cerrada", "cerrada")).toBe(false)
    expect(canRespondToAdminOrgRequest("desconocido", "cerrada")).toBe(false)
  })

  it("el aviso de exámenes cita el art. 68 del DS 44", () => {
    expect(EXAM_WORK_TIME_NOTICE).toBe("La asistencia a exámenes cuenta como tiempo trabajado (art. 68 DS 44).")
  })
})
