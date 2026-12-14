// @vitest-environment jsdom
/**
 * D21 (PT-1): los pasos positivos del permiso se hacen en un clic, sin motivo; rechazar,
 * detener y cerrar con novedades conservan el diálogo con motivo obligatorio.
 */
import type { ComponentProps } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const actions = vi.hoisted(() => ({
  acknowledgePermitCrewAction: vi.fn(), addPermitIsolationAction: vi.fn(), addPermitMeasurementAction: vi.fn(),
  applyPermitIsolationAction: vi.fn(), extendWorkPermitAction: vi.fn(), removePermitIsolationAction: vi.fn(),
  saveJsaStepsAction: vi.fn(), verifyPermitControlAction: vi.fn(),
  transitionWorkPermitAction: vi.fn(async () => ({ ok: true })),
}))
vi.mock("../actions", () => actions)
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))

import { PermitDetail } from "./permit-detail"

afterEach(() => { cleanup(); vi.clearAllMocks() })

function props(overrides: Partial<ComponentProps<typeof PermitDetail>> & { status?: string } = {}): ComponentProps<typeof PermitDetail> {
  const { status = "pending_approval", ...rest } = overrides
  return {
    permit: {
      id: "p-1", code: "PT-2026-0001", status, taskDescription: "Trabajo en altura", location: "Patio",
      riskEntryId: null, plannedStartAt: "2026-12-14T12:00:00.000Z", plannedEndAt: "2026-12-14T16:00:00.000Z",
      extendedUntilAt: null, extensionReason: null, rejectionReason: null, suspensionReason: null,
      closureSummary: null, cancellationReason: null, requestedByUserId: "u-sol", version: 3,
    },
    typeName: "Altura", typeCode: "ALT", category: "altura", links: { risks: [], pts: null }, competence: [],
    requiresIsolation: false, requiresMeasurement: false, requiresJsa: false, maxDurationHours: 8,
    worksiteName: "Faena", supervisorName: "Sup", requesterName: "Sol",
    controls: [], isolations: [], measurements: [], jsaSteps: [], crew: [],
    readiness: { allowed: true, blockers: [] }, currentUserId: "u-apr",
    canRequest: true, canVerify: true, canApprove: true, canActivate: true, canSuspend: true, canClose: true,
    ...rest,
  }
}

describe("PermitDetail · motivo solo donde lo exige un control", () => {
  it("aprobar es un clic y no envía motivo", async () => {
    render(<PermitDetail {...props()} />)
    fireEvent.click(screen.getByRole("button", { name: "Aprobar" }))
    await waitFor(() => expect(actions.transitionWorkPermitAction).toHaveBeenCalledTimes(1))
    expect(actions.transitionWorkPermitAction).toHaveBeenCalledWith({ permitId: "p-1", toStatus: "approved", reason: undefined, expectedVersion: 3 })
  })

  it("rechazar abre el diálogo con motivo obligatorio", () => {
    render(<PermitDetail {...props()} />)
    fireEvent.click(screen.getByRole("button", { name: "Rechazar" }))
    expect(within(screen.getByRole("dialog")).getByLabelText(/Motivo/)).toBeRequired()
    expect(actions.transitionWorkPermitAction).not.toHaveBeenCalled()
  })

  it("habilitar con bloqueos conserva el diálogo; sin bloqueos, reanudar desde suspendido es un clic", () => {
    const { unmount } = render(<PermitDetail {...props({ status: "approved", readiness: { allowed: false, blockers: [{ kind: "x", detail: "Falta el acuse" }] } })} />)
    fireEvent.click(screen.getByRole("button", { name: "Habilitar" }))
    expect(within(screen.getByRole("dialog")).getByText("Falta el acuse")).toBeInTheDocument()
    unmount()
    // Desde suspendido el mismo paso se llama «Reanudar»: la fila de la cola y el botón dicen lo mismo (F83).
    render(<PermitDetail {...props({ status: "suspended" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Reanudar" }))
    expect(actions.transitionWorkPermitAction).toHaveBeenCalledTimes(1)
  })

  it("cerrar sin novedades es un clic; con novedades pide el resumen", () => {
    const { unmount } = render(<PermitDetail {...props({ status: "active" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    expect(actions.transitionWorkPermitAction).toHaveBeenCalledTimes(1)
    unmount()
    render(<PermitDetail {...props({ status: "active", closeNeedsSummary: true })} />)
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    expect(within(screen.getByRole("dialog")).getByLabelText(/Motivo/)).toBeRequired()
  })
})

describe("PermitDetail · F83: detener y reanudar según quién puede habilitar", () => {
  it("quien no habilita lee «Lo reanuda Prevención» al detener, no «se reactiva desde este panel»", () => {
    render(<PermitDetail {...props({ status: "active", canActivate: false })} />)
    fireEvent.click(screen.getByRole("button", { name: "Detener trabajo" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText(/Lo reanuda Prevención/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/este mismo panel/)).toBeNull()
  })

  it("quien habilita lee que lo reanuda él mismo desde la ficha", () => {
    render(<PermitDetail {...props({ status: "active", canActivate: true })} />)
    fireEvent.click(screen.getByRole("button", { name: "Detener trabajo" }))
    expect(within(screen.getByRole("dialog")).getByText(/Lo reanudas tú desde este mismo panel/)).toBeInTheDocument()
  })

  it("un permiso detenido le dice a quien no puede reanudarlo quién lo hace; a quien puede, le ofrece «Reanudar»", () => {
    const { unmount } = render(<PermitDetail {...props({ status: "suspended", canActivate: false })} />)
    expect(screen.getByText("Detenido. Lo reanuda Prevención.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Reanudar" })).toBeNull()
    unmount()
    render(<PermitDetail {...props({ status: "suspended", canActivate: true })} />)
    expect(screen.queryByText("Detenido. Lo reanuda Prevención.")).toBeNull()
    expect(screen.getByRole("button", { name: "Reanudar" })).toBeInTheDocument()
  })
})
