import { describe, expect, it } from "vitest"
import type { MantEquipmentStatus } from "@/lib/mantencion/types"
import {
  countEquipment, portalDocuments, portalMaintenance, portalWorkshop, sortEquipment, workshopText, type PortalEquipment,
} from "./equipment-view"

const TODAY = "2026-12-30"
const status = (extra: Partial<MantEquipmentStatus>): MantEquipmentStatus => ({
  state: "al_dia", currentReading: null, nextReading: 430_000, remaining: 8_000, nextIntervalValue: 10_000,
  lastPreventive: { reading: 420_000, date: "2026-11-12", intervalValue: 10_000 }, ...extra,
})
const equipment = (id: string, extra: Partial<PortalEquipment> = {}): PortalEquipment => ({
  id, code: id, plate: null, typeName: "Camión", brandModel: null, year: null, clientId: "c", contractId: "k", contractName: "Residuos",
  worksiteName: "Cholguán", workshop: null, documents: [], maintenance: { state: "al_dia", unit: "km", last: null, next: null }, preventives: [], ...extra,
})

describe("documentos que ve el mandante", () => {
  const read = (expiries: Array<{ documentType: string; expiresAt: string }>, hasPlate = true) =>
    portalDocuments(expiries, { hasPlate, today: TODAY, warningDays: 30 }).map((document) => document.status?.state ?? "no corresponde")

  it("siempre son los tres, en el mismo orden, y nada más", () => {
    expect(read([
      { documentType: "SOAP", expiresAt: "2026-12-29" },
      { documentType: "Permiso de circulación", expiresAt: "2027-03-31" },
      { documentType: "Revisión técnica", expiresAt: "2027-01-10" },
      { documentType: "Seguro", expiresAt: "2026-01-01" },
      { documentType: "Padrón", expiresAt: "2026-01-01" },
    ])).toEqual(["vigente", "por_vencer", "vencido"])
  })

  it("con patente y sin fecha falta el dato; sin patente, el documento no le corresponde", () => {
    expect(read([])).toEqual(["sin_fecha", "sin_fecha", "sin_fecha"])
    expect(read([], false)).toEqual(["no corresponde", "no corresponde", "no corresponde"])
    // Una fecha cargada manda aunque no tenga patente.
    expect(read([{ documentType: "SOAP", expiresAt: "2026-12-01" }], false)).toEqual(["no corresponde", "no corresponde", "vencido"])
  })
})

describe("preventiva que ve el mandante", () => {
  it("los pendientes internos de Chome se leen todos como «sin información», sin perder la última hecha", () => {
    for (const state of ["sin_pauta", "sin_lecturas", "sin_preventiva"] as const) {
      expect(portalMaintenance(status({ state, nextReading: null, remaining: null }), "km"))
        .toEqual({ state: "sin_informacion", unit: "km", last: { date: "2026-11-12", reading: 420_000 }, next: null })
    }
    expect(portalMaintenance(null, null)).toEqual({ state: "sin_informacion", unit: null, last: null, next: null })
  })

  it("no arrastra el folio ni el respaldo de la última preventiva", () => {
    const view = portalMaintenance(status({
      state: "vencida", remaining: -500, lastPreventive: { reading: 1, date: "2026-01-01", intervalValue: 1, origin: "declarada", evidence: "Factura 123" },
    }), "km")
    expect(view).toEqual({ state: "vencida", unit: "km", last: { date: "2026-01-01", reading: 1 }, next: { reading: 430_000, remaining: -500 } })
  })
})

describe("taller", () => {
  const read = (open: { entryDate: string | null; daysStopped: number | null } | null, operationalStatus: string, statusSince: string | null = null) =>
    portalWorkshop({ open, operationalStatus, statusSince, today: TODAY })

  it("manda el ingreso que registra Mantención; sin él, desde cuándo cambió el estado del equipo", () => {
    expect(read(null, "operativo")).toBeNull()
    expect(read({ entryDate: "2026-12-20", daysStopped: 10 }, "reparacion", "2026-12-25")).toEqual({ kind: "reparacion", since: "2026-12-20", days: 10 })
    expect(read(null, "mantencion", "2026-12-28")).toEqual({ kind: "mantencion", since: "2026-12-28", days: 2 })
  })

  it("una correctiva abierta en un equipo que figura operativo se dice sin inventar el motivo", () => {
    const workshop = read({ entryDate: null, daysStopped: null }, "operativo")!
    expect(workshop).toEqual({ kind: null, since: null, days: null })
    expect(workshopText(workshop)).toBe("En taller")
  })
})

describe("lista", () => {
  const expired = { type: "SOAP" as const, status: { state: "vencido" as const, days: -1, expiresAt: "2026-12-29" } }
  const items = [
    equipment("KA-10"), equipment("KA-9"),
    equipment("KA-3", { maintenance: { state: "vencida", unit: "km", last: null, next: null } }),
    equipment("KA-2", { documents: [expired] }),
    equipment("KA-1", { workshop: { kind: "reparacion", since: null, days: null }, documents: [expired] }),
  ]

  it("pone primero lo que está fuera de servicio o vencido y ordena los códigos como números", () => {
    expect(sortEquipment(items).map((item) => item.id)).toEqual(["KA-1", "KA-2", "KA-3", "KA-9", "KA-10"])
  })

  it("cuenta lo mismo que filtra", () => {
    expect(countEquipment(items)).toEqual({ todos: 5, taller: 1, documentos: 2, preventiva: 1 })
  })
})
