// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { CatalogObservation } from "@/lib/mantencion/contracts"
import type { FleetRow, WorkshopEntry } from "@/lib/mantencion/client/fleet-view"
import { buildRecent, type RecentRow } from "@/lib/mantencion/client/home-model"
import { UUID, catalog, equipment, recordItem } from "@/lib/mantencion/client/__tests__/fixtures"
import { DueSection, ObservationLine, RecentSection, RejectedSection, WorkshopSection } from "../home-lists"

const observation = (id: string, recordId: string): CatalogObservation => ({
  id, recordId, folio: "MP-BIO-0001", equipmentCode: "KA-140", text: "Falta la foto del sticker", by: "Alexis", createdAt: "2026-10-27T12:00:00.000Z", response: null,
})

describe("avisos del inicio", () => {
  it("las observaciones van en una sola línea que se toca entera, en singular o plural, y abre la hoja", () => {
    const onOpen = vi.fn()
    const { rerender } = render(<ObservationLine observations={[observation("o1", "r1")]} onOpen={onOpen} />)
    // Una línea, no una franja de aviso (crítica 2026-12-01, R2): sin el «Respóndelas» que sonaba a reproche.
    const line = screen.getByRole("button", { name: /^1 observación por responder/ })
    expect(screen.queryByText(/Respónde/)).toBeNull()
    fireEvent.click(line)
    expect(onOpen).toHaveBeenCalledTimes(1)

    // Cuenta observaciones (cada una se responde), no registros.
    rerender(<ObservationLine observations={[observation("o1", "r1"), observation("o2", "r1"), observation("o3", "r2")]} onOpen={onOpen} />)
    expect(screen.getByRole("button", { name: /^3 observaciones por responder/ })).toBeTruthy()

    rerender(<ObservationLine observations={[]} onOpen={onOpen} />)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("el folio no se parte en dos líneas", () => {
    const row: RecentRow = {
      id: "r1", kind: "P", equipmentCode: "KA-107", equipmentPlate: "SGCP-84", title: "Preventiva 40.000 km", when: "2026-10-20T15:00:00.000Z",
      folio: "MP-SAN-9101", state: "sent", voided: false, rejection: null,
    }
    render(<RecentSection rows={[row, { ...row, id: "r2", folio: null, state: "pending" }]} now={Date.parse("2026-10-28T18:00:00.000Z")} />)
    expect(screen.getByText("MP-SAN-9101").className).toContain("nw")
    expect(screen.getByText("Folio pendiente").className).toContain("nw")
  })

  it("«Mis últimos registros» nunca muestra un id crudo: usa el equipo del catálogo y, si no está, «Equipo sin datos»", () => {
    // Registros de demostración que guardaron el id del equipo como código y patente.
    const KNOWN = "5yuyzqyyTUa8QhB7VEVig"
    const UNKNOWN = "Qm3xTn0pLr7sVb2kJd9Wc"
    const cat = catalog("u-1", [equipment({ id: KNOWN, code: "KA-140", plate: "SGCP-84" })])
    const own = (id: string, vehicle: string, receivedAt: string) => ({
      id, folio: null, kind: "P" as const, equipmentCode: vehicle, equipmentPlate: vehicle, workDate: "2026-12-13", receivedAt,
      status: "vigente" as const, review: "pendiente" as const, intervalValue: 500, unit: "h" as const,
    })
    cat.myRecords = [own(UUID(1), KNOWN, "2026-12-13T15:00:00.000Z"), own(UUID(2), UNKNOWN, "2026-12-12T15:00:00.000Z")]
    const { container } = render(<RecentSection rows={buildRecent(cat, [], "u-1")} now={Date.parse("2026-12-14T18:00:00.000Z")} />)
    const text = container.textContent ?? ""
    expect(screen.getByText("KA-140 · SGCP-84")).toBeTruthy()
    expect(screen.getByText("Equipo sin datos")).toBeTruthy()
    expect(text).not.toContain(KNOWN)
    expect(text).not.toContain(UNKNOWN)
    expect(screen.getAllByText(/Preventiva 500 h/)).toHaveLength(2)
  })

  it("un equipo en taller por una OT ofrece «Abrir la OT» en vez de «Actualizar estado»", () => {
    const entry: WorkshopEntry = {
      vehicleId: "v1", recordId: "r1", workOrderId: null, worksiteId: "w1", equipmentCode: "KA-140", equipmentPlate: "ABCD-12",
      folio: "MC-BIO-0003", entryDate: "2026-10-20", lastActivityDate: "2026-10-20", stale: true, daysStopped: 8,
    }
    // La segunda es de una caché vieja (sin `workOrderId`): el folio «OT-» la reconoce igual.
    const openOt = vi.fn()
    render(
      <WorkshopSection
        entries={[entry, { ...entry, vehicleId: "v2", recordId: "ot-1", equipmentCode: "KA-141", folio: "OT-BIO-0001" }]}
        onUpdate={() => {}}
        onOpenWorkOrder={openOt}
      />,
    )
    expect(screen.getByRole("button", { name: "Actualizar estado de KA-140" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Actualizar estado de KA-141" })).toBeNull()
    expect(screen.getByText(/OT-BIO-0001/)).toBeTruthy()
    expect(screen.getAllByText(/Toca actualizar/)).toHaveLength(1)
    // Cada tarjeta dice de dónde viene el taller (SIM-APP-11).
    expect(screen.getByText(/Por OT-BIO-0001/)).toBeTruthy()
    expect(screen.getByText(/Por correctiva MC-BIO-0003/)).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Abrir la OT de KA-141" }))
    expect(openOt).toHaveBeenCalledWith("ot-1")
  })

  it("con el id de la OT en el catálogo, «Abrir la OT» usa ese id", () => {
    const entry: WorkshopEntry = {
      vehicleId: "v1", recordId: "r1", workOrderId: "ot-77", worksiteId: "w1", equipmentCode: "KA-140", equipmentPlate: "ABCD-12",
      folio: "OT-BIO-0009", entryDate: "2026-10-20", lastActivityDate: "2026-10-20", stale: false, daysStopped: 8,
    }
    const openOt = vi.fn()
    render(<WorkshopSection entries={[entry]} onUpdate={() => {}} onOpenWorkOrder={openOt} />)
    fireEvent.click(screen.getByRole("button", { name: "Abrir la OT de KA-140" }))
    expect(openOt).toHaveBeenCalledWith("ot-77")
  })

  it("un rechazo ofrece corregir y descartar, en ese orden", () => {
    const item = { ...recordItem(UUID(1), "u-1", [UUID(11), UUID(12)]), status: "rejected" as const, rejection: { message: "El equipo está dado de baja.", field: "vehicleId" } }
    const onFix = vi.fn()
    const onDiscard = vi.fn()
    render(<RejectedSection items={[item]} onFix={onFix} onDiscard={onDiscard} />)
    expect(screen.getByText(/El equipo está dado de baja/)).toBeTruthy()
    const buttons = within(screen.getByRole("region", { name: "Por corregir" })).getAllByRole("button").map((button) => button.textContent)
    expect(buttons).toEqual(["Corregir y reenviar", "Descartar"])
    fireEvent.click(screen.getByRole("button", { name: "Descartar KA-140" }))
    expect(onDiscard).toHaveBeenCalledWith(item)
  })

  it("UIUX-110: la frase de cuánto está vencida puede partir en dos líneas, pero cada cifra con su unidad no", () => {
    const row: FleetRow = {
      eq: equipment({ code: "KA-140", plate: "SGCP-84", worksiteName: "Cholguán" }),
      schedule: null,
      status: { state: "vencida", currentReading: null, nextReading: 160_000, remaining: -2_831, nextIntervalValue: 160_000, lastPreventive: null },
      readings: [], initial: null, recentPreventives: [], chain: { covered: null, unresolved: false }, mine: true,
    }
    render(<DueSection rows={[row]} onPick={() => {}} />)

    // El contenedor ya no queda en `nowrap`: es lo que metía la frase bajo la etiqueta «Vencida».
    const line = screen.getByText(/Toca la de/).closest(".d")
    expect(line?.classList.contains("nw")).toBe(false)
    // Cada tramo, en cambio, sí: «pasada por 2.831 km» no se parte.
    expect(screen.getByText("pasada por 2.831 km").className).toContain("nw")
    expect(screen.getByText("Toca la de 160.000 km").className).toContain("nw")
    expect(screen.getByText("Vencida")).toBeTruthy()
  })

  it("SIM-APP-2: «Le toca mantención» dice cuántos equipos son y, si pasa del límite, termina en «Ver los N equipos»", () => {
    const row = (code: string): FleetRow => ({
      eq: equipment({ code, plate: `${code}-P`, worksiteName: "Cholguán" }),
      schedule: null,
      status: { state: "vencida", currentReading: null, nextReading: 160_000, remaining: -100, nextIntervalValue: 160_000, lastPreventive: null },
      readings: [], initial: null, recentPreventives: [], chain: { covered: null, unresolved: false }, mine: true,
    })
    const rows = ["EQ-1", "EQ-2", "EQ-3", "EQ-4", "EQ-5", "EQ-6", "EQ-7"].map(row)
    render(<DueSection rows={rows} onPick={() => {}} />)
    const region = within(screen.getByRole("region", { name: "Le toca mantención" }))
    expect(region.getByText(/· 7$/)).toBeTruthy()
    expect(region.getAllByRole("button", { name: /EQ-/ })).toHaveLength(5)
    fireEvent.click(region.getByRole("button", { name: "Ver los 7 equipos" }))
    expect(region.getAllByRole("button", { name: /EQ-/ })).toHaveLength(7)
    expect(region.getByRole("button", { name: "Ver menos" })).toBeTruthy()
  })

  it("SIM-APP-2: con 5 o menos no hay «Ver los N equipos»", () => {
    const base: FleetRow = {
      eq: equipment({ code: "EQ-1", plate: "EQ-1-P", worksiteName: "Cholguán" }),
      schedule: null,
      status: { state: "proxima", currentReading: null, nextReading: 160_000, remaining: 500, nextIntervalValue: 160_000, lastPreventive: null },
      readings: [], initial: null, recentPreventives: [], chain: { covered: null, unresolved: false }, mine: true,
    }
    render(<DueSection rows={[base]} onPick={() => {}} />)
    expect(screen.queryByRole("button", { name: /Ver los/ })).toBeNull()
  })

  it("SIM-APP-4: un registro anulado se pinta en rojo (danger) como en la web, no ámbar como «Por enviar»", () => {
    const row: RecentRow = {
      id: "r1", kind: "P", equipmentCode: "KA-107", equipmentPlate: "SGCP-84", title: "Preventiva 40.000 km", when: "2026-10-20T15:00:00.000Z",
      folio: "MP-SAN-9101", state: "sent", voided: true, rejection: null,
    }
    render(<RecentSection rows={[row, { ...row, id: "r2", voided: false, state: "pending" }]} now={Date.parse("2026-10-28T18:00:00.000Z")} />)
    expect(screen.getByText("Anulado").className).toBe("dtag t-danger")
    expect(screen.getByText("Por enviar").className).toBe("pill pend")
  })
})
