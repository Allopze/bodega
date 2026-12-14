import { describe, expect, it } from "vitest"
import { assignDescription } from "./assign-dialog"

describe("assignDescription (AV-7, F9)", () => {
  const mechanic = { id: "u-1", name: "Javier Roa", worksiteNames: ["Biodiversa"], worksiteIds: ["ws-1"] }

  it("ya no promete «Le avisamos por la app»: dice cómo le llega (aviso y correo) y que la ve en la app al abrirla", () => {
    for (const text of [
      assignDescription(null, []),
      assignDescription({ id: "ws-1", name: "Biodiversa" }, [mechanic]),
      assignDescription({ id: "ws-9", name: "Santa Fe" }, [mechanic]),
    ]) {
      expect(text).not.toContain("Le avisamos por la app")
      expect(text).toContain("Le llega un aviso y un correo, y la ve en la app al abrirla.")
    }
  })

  it("conserva lo que decía de la faena del equipo", () => {
    expect(assignDescription({ id: "ws-1", name: "Biodiversa" }, [mechanic])).toContain("El equipo está en Biodiversa: primero va su gente.")
    expect(assignDescription({ id: "ws-9", name: "Santa Fe" }, [mechanic])).toContain("nadie de esa faena recibe órdenes")
  })
})
