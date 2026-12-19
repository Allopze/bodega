// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { WorkOrderListRow } from "@/lib/services/mantencion/work-orders/types"

/**
 * Las tarjetas de OT del móvil sólo muestran los datos que la OT ya tiene (crítica 2026-11-15,
 * paso 7): una «Por asignar» mostraba «Ingreso —», «Entrega estimada —» y «Días en taller —».
 */

// `transitionTypes` no es atributo del DOM: el doble lo deja en `data-transition` para poder comprobarlo.
vi.mock("next/link", () => ({
  default: ({ href, children, transitionTypes, ...rest }: { href: string; children: React.ReactNode; transitionTypes?: string[] }) => (
    <a href={href} data-transition={transitionTypes?.join(" ")} {...rest}>{children}</a>
  ),
}))

import { OtTable } from "./ot-table"

// La tabla suma «Asignar» y el lote (`ot-assign`), que importan acciones de servidor: aquí no se llaman.
vi.mock("@/app/(app)/mantencion/ot/actions", () => ({ assignWorkOrdersAction: vi.fn() }))
vi.mock("@/app/(app)/mantencion/ot/[id]/actions", () => ({ assignWorkOrderAction: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

function row(overrides: Partial<WorkOrderListRow> = {}): WorkOrderListRow {
  return {
    id: "ot-1", folio: "OT-PAC-0008", status: "solicitada", vehicleId: "veh-1", equipmentCode: "KA-119", equipmentPlate: "JFDB-88",
    equipmentType: "Camión", worksiteId: "ws-1", worksiteName: "Pacifico", equipmentWorksiteId: "ws-1", equipmentWorksiteName: "Pacifico", repair: true, maintenance: false, requestDate: "2026-11-10",
    requesterName: "Ana", assignedToUserId: null, assignedToName: null, workshopEntryAt: null, estimatedDeliveryDate: null,
    workshopExitAt: null, estimateOverdue: false, daysInWorkshop: null, rejectionCount: 0, waitingParts: false,
    ...overrides,
  } as WorkOrderListRow
}

const cardTerms = () => within(screen.getByRole("list", { name: "Órdenes de trabajo como tarjetas" })).getAllByRole("term").map((term) => term.textContent)

afterEach(cleanup)

describe("«Por asignar»: lo que pide atención del equipo, en texto (crítica 2026-12-01, P9)", () => {
  it("una preventiva vencida y una nota urgente abierta se dicen con palabras, en la tabla y en la tarjeta", () => {
    render(<OtTable rows={[row({ equipmentOverdue: true, equipmentUrgentNote: true })]} tab="solicitada" assignable={new Set()} />)
    expect(screen.getAllByText("Preventiva vencida").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Nota de repuestos urgente").length).toBeGreaterThan(0)
  })

  it("sin marcas no dibuja ninguna", () => {
    render(<OtTable rows={[row()]} tab="solicitada" />)
    expect(screen.queryByText("Preventiva vencida")).toBeNull()
    expect(screen.queryByText("Nota de repuestos urgente")).toBeNull()
  })

  it("fuera de «Por asignar» no se muestran aunque la fila las traiga", () => {
    render(<OtTable rows={[row({ status: "asignada", equipmentOverdue: true })]} tab="asignada" />)
    expect(screen.queryByText("Preventiva vencida")).toBeNull()
  })
})

describe("tarjetas de OT en el móvil", () => {
  it("una OT por asignar no muestra campos vacíos", () => {
    render(<OtTable rows={[row()]} />)
    expect(cardTerms()).toEqual(["Tipo", "Mecánico"])
  })

  it("una OT en taller muestra ingreso, entrega estimada y días; y si fue devuelta, cuántas veces", () => {
    render(<OtTable rows={[row({ status: "en_ejecucion", assignedToName: "Luis", workshopEntryAt: "2026-11-11T12:00:00.000Z", estimatedDeliveryDate: "2026-11-20", daysInWorkshop: 3, rejectionCount: 2 })]} />)
    expect(cardTerms()).toEqual(["Tipo", "Mecánico", "Ingreso", "Entrega estimada", "Días en taller", "Devuelta"])
    expect(within(screen.getByRole("list", { name: "Órdenes de trabajo como tarjetas" })).getByText("2 veces")).toBeTruthy()
  })

  it("sin traslado no marca nada; con el equipo en otra faena, la tarjeta dice dónde está ahora", () => {
    const { rerender } = render(<OtTable rows={[row()]} />)
    expect(screen.queryByText(/Equipo ahora en/)).toBeNull()
    rerender(<OtTable rows={[row({ equipmentWorksiteId: "ws-2", equipmentWorksiteName: "Mininco" })]} />)
    // Una marca en la tarjeta del móvil y otra en la tabla de escritorio (las dos quedan en el DOM).
    expect(within(screen.getByRole("list", { name: "Órdenes de trabajo como tarjetas" })).getByText("Equipo ahora en Mininco")).toBeTruthy()
    expect(screen.getAllByText("Equipo ahora en Mininco")).toHaveLength(2)
  })
})

describe("Entrada al detalle de la OT (DESIGN.md § Motion)", () => {
  it("el folio de la tabla y el de la tarjeta móvil abren la OT con la transición «avanzar»", () => {
    render(<OtTable rows={[row()]} tab="solicitada" />)

    const links = screen.getAllByRole("link", { name: "Ver la OT OT-PAC-0008", hidden: true })
    expect(links).toHaveLength(2)
    for (const link of links) {
      expect(link.getAttribute("href")).toBe("/mantencion/ot/ot-1")
      expect(link.getAttribute("data-transition")).toBe("avanzar")
    }
  })
})
