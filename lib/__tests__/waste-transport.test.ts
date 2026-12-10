import { describe, expect, it } from "vitest"
import { assessTransportVehicle, wasteRecordGaps } from "@/lib/prevention/waste-transport"

describe("control del vehículo de transporte (DS 298)", () => {
  it("cumple con 15 años o menos y registrador", () => {
    expect(assessTransportVehicle({ year: 2011, hasRecorder: true, currentYear: 2026 })).toMatchObject({ ageYears: 15, age: "ok", verdict: "cumple", problems: [] })
  })

  it("16 años no cumple aunque tenga registrador", () => {
    const result = assessTransportVehicle({ year: 2010, hasRecorder: true, currentYear: 2026 })
    expect(result).toMatchObject({ ageYears: 16, age: "excede", verdict: "no_cumple" })
    expect(result.problems[0]).toMatch(/máximo es 15/)
  })

  it("sin registrador no cumple; sin dato queda por completar, nunca cumple por omisión", () => {
    expect(assessTransportVehicle({ year: 2024, hasRecorder: false, currentYear: 2026 }).verdict).toBe("no_cumple")
    expect(assessTransportVehicle({ year: 2024, hasRecorder: null, currentYear: 2026 })).toMatchObject({ recorder: "sin_informar", verdict: "pendiente" })
    expect(assessTransportVehicle({ year: null, hasRecorder: true, currentYear: 2026 })).toMatchObject({ age: "sin_anio", verdict: "pendiente" })
  })
})

describe("registro de residuos (DS 148)", () => {
  it("un retiro sin transportista, destinatario o SIDREP muestra qué falta; lo almacenado no", () => {
    expect(wasteRecordGaps({ removedOn: "2026-12-01", carrierName: null, destinationName: null, sidrepReference: null })).toEqual(["transportista", "destinatario autorizado", "N° de declaración SIDREP"])
    expect(wasteRecordGaps({ removedOn: null, carrierName: null, destinationName: null, sidrepReference: null })).toEqual([])
  })
})
