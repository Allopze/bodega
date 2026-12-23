import { describe, expect, it } from "vitest"
import { extraerTransitosDeJson } from "../adapters/json_transitos"

describe("extracción de tránsitos desde respuestas JSON", () => {
  it("extrae un array de tránsitos con patente, fecha, monto y pórtico", () => {
    const res = extraerTransitosDeJson({
      data: [
        { patente: "JGZH-29", fecha: "14/10/2026 10:00", monto: "$ 3.100", portico: "P1", sentido: "Norte" },
        { licensePlate: "VPTR69", transactionDate: "15/10/2026 11:30:00", amount: 2000, station: "P2" },
      ],
    })
    expect(res).toHaveLength(2)
    expect(res[0]).toMatchObject({ patente: "JGZH29", fechaHora: "2026-10-14T10:00:00", monto: 3100, puntoCobro: "P1" })
    expect(res[1]).toMatchObject({ patente: "VPTR69", monto: 2000, puntoCobro: "P2" })
  })

  it("recorre objetos anidados y no se cuelga con referencias repetidas", () => {
    const transito = { patente: "RBYD98", fechaHora: "2026-10-01T08:15:00", total: 15700, plaza: "Chivilingo" }
    const res = extraerTransitosDeJson({ respuesta: { detalle: [transito, { ...transito }] } })
    expect(res).toHaveLength(2)
    expect(res.every((t) => t.patente === "RBYD98")).toBe(true)
  })

  it("ignora resúmenes sin punto de cobro y objetos sin patente/fecha/monto", () => {
    const res = extraerTransitosDeJson({
      resumen: [{ patente: "JGZH29", fecha: "31/10/2026", total: 99999 }],
      basura: [{ patente: "NO-ES-PATENTE", fecha: "14/10/2026", monto: 100, portico: "P1" }],
    })
    expect(res).toHaveLength(0)
  })
})
