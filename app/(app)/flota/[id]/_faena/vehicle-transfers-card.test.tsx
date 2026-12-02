// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { VehicleTransferHistoryRow } from "@/lib/services/fleet-transfers"
import { VehicleTransfersCard } from "./vehicle-transfers-card"

afterEach(() => cleanup())

const BASE: VehicleTransferHistoryRow = {
  transferId: "t-2", folio: "TR-0002", effectiveDate: "2026-11-10", fromWorksiteName: "Mininco", toWorksiteName: "Santa Fe",
  reason: "Vuelve a Santa Fe", authorizedBy: "Gerencia", createdByName: "Ana Pérez", createdAt: "2026-11-10T14:00:00.000Z",
  voidedAt: null, voidReason: null,
}
const VOIDED: VehicleTransferHistoryRow = {
  ...BASE, transferId: "t-1", folio: "TR-0001", effectiveDate: "2026-11-02", fromWorksiteName: "Santa Fe", toWorksiteName: "Mininco",
  reason: "Refuerzo", voidedAt: "2026-11-11T12:00:00.000Z", voidReason: "Se registró por error",
}

describe("VehicleTransfersCard", () => {
  it("muestra cada traslado con su origen, destino, motivo, autorización y quién lo registró", () => {
    render(<VehicleTransfersCard rows={[BASE]} blockedReason={null} />)
    const row = screen.getByText("TR-0002").closest("li")!
    expect(within(row).getByText("De Mininco a Santa Fe")).toBeTruthy()
    expect(within(row).getByText("Motivo: Vuelve a Santa Fe")).toBeTruthy()
    expect(within(row).getByText(/Autorizado por Gerencia · registrado por Ana Pérez/)).toBeTruthy()
    expect(within(row).queryByText("Anulado")).toBeNull()
  })

  it("un traslado anulado queda marcado y dice por qué se anuló", () => {
    render(<VehicleTransfersCard rows={[BASE, VOIDED]} blockedReason={null} />)
    const row = screen.getByText("TR-0001").closest("li")!
    expect(within(row).getByText("Anulado")).toBeTruthy()
    expect(within(row).getByText(/Anulado el .*: Se registró por error/)).toBeTruthy()
  })

  it("una faena que no administras aparece como «otra faena», sin su nombre", () => {
    render(<VehicleTransfersCard rows={[{ ...BASE, fromWorksiteName: null }]} blockedReason={null} />)
    expect(screen.getByText("De otra faena a Santa Fe")).toBeTruthy()
  })

  it("con OT abierta o baja dice el bloqueo tal cual", () => {
    render(<VehicleTransfersCard rows={[]} blockedReason="El equipo tiene una OT abierta; ciérrala antes de cambiarlo de faena" />)
    expect(screen.getByText("El equipo tiene una OT abierta; ciérrala antes de cambiarlo de faena")).toBeTruthy()
  })

  it("sin traslados lo dice, en vez de quedar en blanco", () => {
    render(<VehicleTransfersCard rows={[]} blockedReason={null} />)
    expect(screen.getByText("Sin traslados registrados.")).toBeTruthy()
  })
})
