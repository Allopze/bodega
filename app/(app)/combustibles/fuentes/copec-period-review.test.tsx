// @vitest-environment jsdom
import React from "react"
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { CopecCoverageStatusView, CopecSyncStateView } from "@/lib/combustibles/copec-sync"
import type { CopecOpenRejection } from "@/lib/combustibles/fuel-provider-ledger"

const mocks = vi.hoisted(() => ({
  resolveRejection: vi.fn(),
  resolvePeriod: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("./copec-review-actions", () => ({
  resolveCopecPeriodWithIssuesAction: (...args: unknown[]) => mocks.resolvePeriod(...args),
  resolveCopecRejectionAction: (...args: unknown[]) => mocks.resolveRejection(...args),
}))

const { CopecPeriodReview } = await import("./copec-period-review")

function coverage(overrides: Partial<CopecCoverageStatusView> = {}): CopecCoverageStatusView {
  return {
    channel: "TCT", product: "diesel", status: "complete", canConfirmEmpty: false,
    canCloseWithIssues: false, closeWithIssuesBlockedReason: null,
    rowsReceived: 10, rowsAccepted: 10, rowsRejected: 0, rowsPending: 0,
    evidence: null, evidenceActorUserId: null, updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  }
}

function rejection(overrides: Partial<CopecOpenRejection> = {}): CopecOpenRejection {
  return {
    id: "rej-1", sourceAccount: "tct:diesel", sourceRowKey: "row-1", code: "possible_provider_correction",
    message: "La guía cambió de volumen", sourceProduct: "diesel", sourcePlate: "KA-1",
    occurredAt: "2026-10-05", quantity: 120, amount: null, status: "open",
    createdAt: "2026-11-01T00:00:00.000Z", isCorrection: true, previous: [],
    ...overrides,
  }
}

function state(overrides: Partial<CopecSyncStateView> = {}): CopecSyncStateView {
  return {
    lastRunAt: null, lastRunStatus: null, lastRunMonth: null, rowsReceived: 0, rowsAccepted: 0,
    rowsRejected: 0, rowsPending: 0, affectedQuantity: 0, affectedAmount: 0, cursor: null,
    pending: 0, pendingItems: [], coverageMonth: "2026-10-01", coverage: [], openRejections: [],
    openRejectionsTotal: 0,
    ...overrides,
  }
}

describe("CopecPeriodReview", () => {
  it("no ocupa espacio si no hay nada que decidir", () => {
    const { container } = render(<CopecPeriodReview state={state({ coverage: [coverage()] })} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("ofrece cerrar con observaciones un mes que quedó con filas inválidas", () => {
    render(<CopecPeriodReview state={state({
      coverage: [coverage({ status: "failed", canCloseWithIssues: true, rowsAccepted: 9, rowsRejected: 1 })],
    })} />)
    expect(screen.getByRole("heading", { name: "Revisión de Copec" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Cerrar con observaciones" })).toBeInTheDocument()
  })

  it("aprueba sólo correcciones: una fila inválida se marca revisada", () => {
    render(<CopecPeriodReview state={state({
      openRejections: [
        rejection(),
        rejection({ id: "rej-2", sourceRowKey: "row-2", code: "invalid_quantity", message: "Volumen negativo", isCorrection: false }),
      ],
      openRejectionsTotal: 2,
    })} />)
    expect(screen.getAllByRole("button", { name: "Aprobar corrección" })).toHaveLength(1)
    expect(screen.getByRole("button", { name: "Descartar" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Marcar revisada" })).toBeInTheDocument()
  })

  it("rotula la cuenta y la fecha en lenguaje de usuario, no con la clave ni el ISO crudo", () => {
    render(<CopecPeriodReview state={state({ openRejections: [rejection({ occurredAt: "2026-10-05T15:30:00.000Z" })], openRejectionsTotal: 1 })} />)
    expect(screen.getByText("Tarjeta de equipos · Diésel · KA-1")).toBeInTheDocument()
    expect(screen.queryByText(/tct:diesel/)).not.toBeInTheDocument()
    expect(screen.queryByText(/2026-10-05T/)).not.toBeInTheDocument()
  })

  it("dice cuántas filas hay en total cuando la lista no las alcanza", () => {
    render(<CopecPeriodReview state={state({ openRejections: [rejection()], openRejectionsTotal: 92 })} />)
    expect(screen.getByText((_, element) => element?.tagName === "P" && element.textContent === "92 filas por revisar · agrupadas en 1 grupo · se listan las 1 más recientes")).toBeInTheDocument()
  })

  it("agrupa por causa y tarjeta, y decide el grupo entero de una vez con un solo motivo", async () => {
    mocks.resolveRejection.mockResolvedValue({ ok: true })
    const cards = ["c-1", "c-2", "c-3"].map((id, index) => rejection({
      id, sourceAccount: "tae:diesel", code: "unmapped_tae_card", isCorrection: false,
      message: "La tarjeta TAE 1-242269-00258-9-8 no tiene estanque activo para Diésel",
      sourcePlate: "1-242269-00258-9-8", occurredAt: `2026-10-0${index + 1}`, quantity: 100,
    }))
    render(<CopecPeriodReview state={state({ openRejections: cards, openRejectionsTotal: 3 })} />)

    expect(screen.getByText("3 cargas · sin estanque activo")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Marcar revisada" }))
    const dialog = screen.getByRole("dialog", { name: "¿Marcar las filas como revisadas?" })
    expect(dialog).toHaveTextContent("Las 3 filas siguen fuera de los consumos importados")
    fireEvent.change(within(dialog).getByLabelText("Motivo de la decisión"), { target: { value: "Se enlazará la tarjeta al estanque desde Catálogos" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Marcar revisadas" }))

    await waitFor(() => expect(mocks.resolveRejection).toHaveBeenCalledWith({
      rejectionIds: ["c-1", "c-2", "c-3"],
      decision: "dismissed",
      reason: "Se enlazará la tarjeta al estanque desde Catálogos",
    }))
  })

  it("M7: dos correcciones de la misma patente no se agrupan; cada una muestra qué reemplaza y se aprueba sola", async () => {
    mocks.resolveRejection.mockResolvedValue({ ok: true })
    render(<CopecPeriodReview state={state({
      openRejections: [
        rejection({ id: "cor-1", sourceRowKey: "g1:sig:a:1:correction-review", quantity: 120, occurredAt: "2026-10-05T15:00:00.000Z", previous: [{ quantity: 100, amount: null, occurredAt: "2026-10-05T15:00:00.000Z" }] }),
        rejection({ id: "cor-2", sourceRowKey: "g2:sig:b:1:correction-review", quantity: 80, occurredAt: "2026-10-09T15:00:00.000Z", previous: [{ quantity: 60, amount: null, occurredAt: "2026-10-09T15:00:00.000Z" }] }),
      ],
      openRejectionsTotal: 2,
    })} />)

    // Antes: un solo grupo «2 cargas» de KA-1 con 200 L sumados y un botón que aprobaba las dos.
    expect(screen.getAllByText("1 carga · el proveedor propone corregir la carga")).toHaveLength(2)
    expect(screen.queryByText(/^2 cargas/)).not.toBeInTheDocument()
    const approve = screen.getAllByRole("button", { name: "Aprobar corrección" })
    expect(approve).toHaveLength(2)
    expect(screen.getByText(/^100 L/)).toBeInTheDocument()
    expect(screen.getByText(/^120 L/)).toBeInTheDocument()

    fireEvent.click(approve[1]!)
    const dialog = screen.getByRole("dialog", { name: "¿Aprobar la corrección del proveedor?" })
    expect(dialog).toHaveTextContent(/Reemplaza 60 L .* por 80 L/)
    fireEvent.change(within(dialog).getByLabelText("Motivo de la decisión"), { target: { value: "El vale de despacho dice 80 litros" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Aprobar corrección" }))
    await waitFor(() => expect(mocks.resolveRejection).toHaveBeenCalledWith({
      rejectionIds: ["cor-2"],
      decision: "resolved",
      reason: "El vale de despacho dice 80 litros",
    }))
  })

  it("enlaza a Estanques sólo si la persona puede administrarlos", () => {
    const cards = [rejection({ sourceAccount: "tae:diesel", code: "unmapped_tae_card", isCorrection: false, sourcePlate: "1-242269-00258-9-8" })]
    const { unmount } = render(<CopecPeriodReview state={state({ openRejections: cards, openRejectionsTotal: 1 })} />)
    expect(screen.queryByRole("link", { name: /Asignar la tarjeta a un estanque/ })).not.toBeInTheDocument()
    unmount()

    render(<CopecPeriodReview canAdministerTanks state={state({ openRejections: cards, openRejectionsTotal: 1 })} />)
    expect(screen.getByRole("link", { name: /Asignar la tarjeta a un estanque/ })).toHaveAttribute("href", "/admin/flota-catalogos/estanques-combustible")
  })
})
