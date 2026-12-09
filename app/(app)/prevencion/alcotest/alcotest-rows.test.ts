import { describe, expect, it } from "vitest"
import { buildAlcotestRows } from "./alcotest-rows"

const test = {
  id: "ctl-0001", worksiteId: "ws-1", performedAt: "2026-12-01 15:00:00+00", shift: "dia", result: "positivo",
  procedureCode: "DO-48", equipmentId: null, testedWorkerId: "wrk-9a8b", testedPersonName: null,
  selectionMethod: "sorteo", consent: "otorgado", numericResult: 0.35, resultUnit: "mg_l", riohsVersionId: "v-1",
}
const workers = [{ id: "wrk-9a8b", firstName: "Juana", lastName: "Pérez" }]
const versions = new Map([["v-1", 4]])

describe("filas de alcotest para la pantalla", () => {
  it("sin permiso de registrar: sin nombre ni valor medido en ningún campo", () => {
    const [row] = buildAlcotestRows({ tests: [test], workers, riohsVersions: versions, canSeeIdentity: false })
    expect(row).toMatchObject({ subjectLabel: "J. P. · 9A8B", subjectFullName: null, numericResult: null, resultUnit: null, riohsVersion: 4, legacy: false })
    expect(JSON.stringify(row)).not.toContain("Juana")
    expect(JSON.stringify(row)).not.toContain("0.35")
  })

  it("con permiso de registrar: nombre completo y valor medido", () => {
    const [row] = buildAlcotestRows({ tests: [test], workers, riohsVersions: versions, canSeeIdentity: true })
    expect(row).toMatchObject({ subjectFullName: "Juana Pérez", numericResult: 0.35, resultUnit: "mg_l" })
  })

  it("un tercero: iniciales en la lista y nombre sólo para quien registra; un control anterior se marca", () => {
    const third = { ...test, id: "ctl-7777", testedWorkerId: null, testedPersonName: "Luis Rojas", selectionMethod: null, consent: null, numericResult: null, resultUnit: null, riohsVersionId: null }
    const [hidden] = buildAlcotestRows({ tests: [third], workers, riohsVersions: versions, canSeeIdentity: false })
    expect(hidden).toMatchObject({ subjectLabel: "Tercero L. R. · 7777", isThirdParty: true, subjectFullName: null, legacy: true, riohsVersion: null })
    const [shown] = buildAlcotestRows({ tests: [third], workers, riohsVersions: versions, canSeeIdentity: true })
    expect(shown?.subjectFullName).toBe("Luis Rojas")
  })

  it("una persona que ya no está en la dotación no rompe la lista", () => {
    const [row] = buildAlcotestRows({ tests: [test], workers: [], riohsVersions: versions, canSeeIdentity: true })
    expect(row?.subjectFullName).toBe("Persona que ya no está en la dotación")
    expect(row?.subjectLabel).toBe("— · 9A8B")
  })
})
