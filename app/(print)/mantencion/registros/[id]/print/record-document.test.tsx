// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { RecordDetail } from "@/lib/services/mantencion/records-detail"
import { RecordDocument } from "./record-document"

afterEach(cleanup)

const equipment = { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" as const }

function detail(overrides: Partial<RecordDetail> = {}): RecordDetail {
  return {
    id: "rec-1", folio: "MP-BIO-0001", kind: "P", status: "vigente", review: "pendiente", equipment, vehicleId: "veh-1", worksiteId: "ws-1", worksiteName: "Biodiversa", canAct: true,
    outOfWorksite: false, reading: 40_312, unit: "km", workDate: "2026-10-27", previousReading: null,
    signedAt: "2026-10-27T15:00:00.000Z", receivedAt: "2026-10-27T15:01:00.000Z", offlineSince: null, registeredById: "u-1", registeredByName: "Javier Roa", executorUserId: "u-1",
    executorKind: "yo", executorName: "Javier Roa", readingJumpAlert: false, readingJumpConfirmed: false, sinOrdenTrabajo: false, checklistFeatures: null, featuresAlert: null,
    duplicateConfirmed: false, duplicateOf: null, correctsRecord: null, correctedBy: null,
    schedule: { name: "Camiones y tractos", version: 2, intervalValue: 40_000, suggestedIntervalValue: 40_000, manualReason: null },
    milestone: null, milestoneCandidates: [],
    notes: "Sin novedad", corrective: null, photos: [], observations: [], voided: null, stampGap: null, history: [], pdfStorageKey: null,
    groups: [{ name: "Motor", items: [{ key: "k1", name: "Revisión aceite motor", value: "R", reason: null, manufacturerWarning: false }] }],
    ...overrides,
  }
}

const labels = () => Array.from(document.querySelectorAll("dt")).map((dt) => dt.textContent)

describe("PDF del registro firmado: sin datos repetidos (SIM-IMP-1)", () => {
  it("el equipo no repite código, patente ni faena, que ya van en el encabezado", () => {
    render(<RecordDocument detail={detail()} logoSrc="/chome_logo.svg" />)
    expect(document.querySelector("header .sub")!.textContent).toBe("KA-135 · RBYD-98 · Faena Biodiversa")
    expect(labels()).not.toContain("Código")
    expect(labels()).not.toContain("Patente")
    expect(labels()).not.toContain("Faena")
    // Lo que la ficha decía al firmar sigue en la hoja.
    expect(labels()).toEqual(expect.arrayContaining(["Tipo", "Marca y modelo", "Año"]))
    expect(screen.getByText("Scania R450")).toBeTruthy()
  })

  it("«Registrado por» sólo aparece cuando otra persona hizo el trabajo; si lo hizo quien firma, no repite el nombre", () => {
    const { unmount } = render(<RecordDocument detail={detail()} logoSrc="/chome_logo.svg" />)
    expect(labels()).toContain("Hecho por")
    expect(labels()).not.toContain("Registrado por")
    expect(labels()).not.toContain("Autoría")
    unmount()
    render(<RecordDocument detail={detail({ executorKind: "otro_mecanico", executorName: "Pedro Soto" })} logoSrc="/chome_logo.svg" />)
    expect(labels()).toContain("Registrado por")
    expect(labels()).toContain("Autoría")
  })

  it("en «Firmas» va el mecánico y la constancia de que firmó con su cuenta; las dos fechas, sólo en «Datos del registro»", () => {
    render(<RecordDocument detail={detail()} logoSrc="/chome_logo.svg" />)
    expect(document.querySelector(".sig .who")!.textContent).toBe("Javier Roa")
    expect(document.querySelector(".sig")!.textContent).toContain("Firmó con su cuenta de la plataforma.")
    expect(document.body.textContent).not.toContain("Firmado con su cuenta el")
    expect(document.body.textContent).not.toContain("Recibido en la plataforma el")
    // Ambas fechas siguen impresas una vez, como datos del registro.
    expect(labels()).toEqual(expect.arrayContaining(["Firmado el", "Recibido en la plataforma"]))
  })
})
