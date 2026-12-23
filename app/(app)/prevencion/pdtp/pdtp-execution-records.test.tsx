// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { PdtpSheetView } from "@/lib/services/prevention-pdtp"
import { PdtpExecutionRecords } from "./pdtp-execution-records"

afterEach(cleanup)

type Execution = PdtpSheetView["activities"][number]["executions"][number]
const exec = (id: string, month: number, week: number, status = "approved") => ({
  id, month, week, status, executedQuantity: 1, evidenceText: `Acta ${id}`, evidenceUrl: null, evidencePhotos: [],
}) as unknown as Execution

/** jsdom no despliega el `<details>` al pulsarlo: se abre y se avisa como el navegador. */
function unfold(label: string) {
  const details = screen.getByText(label).closest("details")!
  expect(within(details).queryAllByRole("link", { hidden: true })).toHaveLength(0)
  details.open = true
  fireEvent(details, new Event("toggle"))
  return details
}

describe("PdtpExecutionRecords", () => {
  const executions = [exec("a", 2, 1), exec("b", 3, 2, "rejected"), exec("c", 11, 2), exec("d", 11, 3)]

  it("en la vista semanal deja a la vista la semana y lo rechazado, y pliega el resto del año", () => {
    render(<PdtpExecutionRecords executions={executions} programId="p1" period={{ month: 11, week: 2 }} />)
    expect(screen.getByText("Ver 2 registros más del año").closest("details")!.open).toBe(false)
    const plegado = unfold("Ver 2 registros más del año")
    expect(within(plegado).getAllByRole("link", { hidden: true })).toHaveLength(2)
    expect(within(plegado).queryByText(/Acta b/)).toBeNull()
    expect(within(plegado).queryByText(/Acta c/)).toBeNull()
    expect(screen.getByText(/Acta b/)).toBeTruthy()
    expect(screen.getByText(/Acta c/)).toBeTruthy()
  })

  it("en la vista anual pliega todos, con lo rechazado primero", () => {
    render(<PdtpExecutionRecords executions={executions} programId="p1" />)
    const links = within(unfold("Ver 4 registros del año")).getAllByRole("link", { hidden: true })
    expect(links.map((link) => link.getAttribute("href")!.split("/").pop())).toEqual(["b", "a", "c", "d"])
  })

  it("concuerda en singular y no dibuja nada sin registros", () => {
    const { container, rerender } = render(<PdtpExecutionRecords executions={[exec("a", 2, 1)]} programId="p1" period={{ month: 11, week: 2 }} />)
    expect(screen.getByText("Ver 1 registro del año")).toBeTruthy()
    rerender(<PdtpExecutionRecords executions={[]} programId="p1" />)
    expect(container.innerHTML).toBe("")
  })

  it("cada enlace dice de qué semana es", () => {
    render(<PdtpExecutionRecords executions={[exec("c", 11, 2)]} programId="p1" period={{ month: 11, week: 2 }} />)
    expect(screen.getByRole("link", { name: /Ver verificación.*Nov semana 2/ }).getAttribute("href")).toBe("/prevencion/pdtp/p1/ejecucion/c")
  })

  it("muestra el motivo junto a la rechazada", () => {
    const rejected = { ...exec("b", 3, 2, "rejected"), rejectionReason: "La foto no muestra la charla." } as Execution
    render(<PdtpExecutionRecords executions={[rejected]} programId="p1" period={{ month: 11, week: 2 }} />)
    expect(screen.getByText("Motivo: La foto no muestra la charla.")).toBeTruthy()
  })
})
