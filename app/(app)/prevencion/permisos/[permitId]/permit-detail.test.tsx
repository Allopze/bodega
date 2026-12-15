// @vitest-environment jsdom
/**
 * D21 (PT-1): los pasos positivos del permiso se hacen en un clic, sin motivo; rechazar,
 * detener y cerrar con novedades conservan el diálogo con motivo obligatorio.
 * D23 (PT-6): los controles pendientes se verifican en lote con una declaración explícita y las excepciones una por una.
 */
import type { ComponentProps } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const actions = vi.hoisted(() => ({
  acknowledgePermitCrewAction: vi.fn(), addPermitIsolationAction: vi.fn(), addPermitMeasurementAction: vi.fn(),
  applyPermitIsolationAction: vi.fn(), extendWorkPermitAction: vi.fn(), removePermitIsolationAction: vi.fn(),
  saveJsaStepsAction: vi.fn(), verifyPermitControlAction: vi.fn(),
  verifyPermitControlsBatchAction: vi.fn(async () => ({ ok: true, message: "2 controles verificados." })),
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

describe("PermitDetail · F82: el diálogo de cierre y el de extender", () => {
  const AISLAMIENTO = {
    id: "i-1", energySource: "electrical", equipmentTag: "TR-01", isolationMethod: "Candado", lockTagId: "LK-7",
    appliedAt: "2026-12-14T12:30:00.000Z", verifiedZeroEnergy: true, removedAt: null,
  }

  it("cerrar con novedades: confirmar dice «Cerrar permiso», salir dice «Cancelar» y ya no hay dos «Cerrar»", () => {
    render(<PermitDetail {...props({ status: "active", closeNeedsSummary: true })} />)
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByRole("button", { name: "Cerrar permiso" })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Cancelar" })).toBeInTheDocument()
    // Sólo la X de la caja se llama «Cerrar» a secas; el que confirma ya no.
    expect(within(dialog).getAllByRole("button", { name: /^Cerrar$/ })).toHaveLength(1)
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(actions.transitionWorkPermitAction).not.toHaveBeenCalled()
  })

  it("cerrar con novedades envía el resumen con el botón «Cerrar permiso»", async () => {
    render(<PermitDetail {...props({ status: "active", closeNeedsSummary: true })} />)
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    const dialog = screen.getByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: "Se suspendió por viento y se reanudó." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cerrar permiso" }))
    await waitFor(() => expect(actions.transitionWorkPermitAction).toHaveBeenCalledTimes(1))
    expect(actions.transitionWorkPermitAction).toHaveBeenCalledWith(expect.objectContaining({ toStatus: "closed", reason: "Se suspendió por viento y se reanudó." }))
  })

  it("sin aislamientos, el diálogo de cierre no repite la advertencia de aislamientos", () => {
    render(<PermitDetail {...props({ status: "active", closeNeedsSummary: true })} />)
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    expect(within(screen.getByRole("dialog")).queryByText(/aislamientos aplicados sin retirar/)).toBeNull()
  })

  it("con un aislamiento sin retirar sí la dice, lo nombra y no deja cerrar", () => {
    render(<PermitDetail {...props({ status: "active", isolations: [AISLAMIENTO] })} />)
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("No se puede cerrar con aislamientos aplicados sin retirar.")).toBeInTheDocument()
    expect(within(dialog).getByText(/Aislamiento sin retirar en TR-01 \(LK-7\)/)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Cerrar permiso" })).toBeDisabled()
  })

  it("«Cancelar permiso» no repite el nombre: confirma «Cancelar» y se sale con «Volver»", () => {
    render(<PermitDetail {...props({ status: "approved" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getAllByRole("button", { name: "Cancelar" })).toHaveLength(1)
    expect(within(dialog).getByRole("button", { name: "Volver" })).toBeInTheDocument()
  })

  it("«Extender» sigue pidiendo motivo (es un control: la base exige 10 caracteres)", () => {
    render(<PermitDetail {...props({ status: "active" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Extender" }))
    expect(within(screen.getByRole("dialog")).getByLabelText(/Motivo/)).toBeRequired()
  })

  it("«Extender» tiene «Cancelar» a la vista (no sólo la X) y cierra sin enviar nada", () => {
    render(<PermitDetail {...props({ status: "active" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Extender" }))
    const dialog = screen.getByRole("dialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(actions.extendWorkPermitAction).not.toHaveBeenCalled()
  })

  it("«Extender» ofrece motivos frecuentes: un toque rellena el texto, se puede editar y viaja en el envío", async () => {
    actions.extendWorkPermitAction.mockResolvedValueOnce({ ok: true })
    render(<PermitDetail {...props({ status: "active" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Extender" }))
    const dialog = screen.getByRole("dialog")
    const textos = within(within(dialog).getByRole("group", { name: "Textos habituales" })).getAllByRole("button")
    expect(textos.map((button) => button.textContent)).toEqual(["Falta terminar la tarea", "Retraso por clima", "Espera de material o equipo"])

    const motivo = within(dialog).getByLabelText(/Motivo/) as HTMLTextAreaElement
    expect(motivo.value).toBe("")
    fireEvent.click(within(dialog).getByRole("button", { name: "Retraso por clima" }))
    expect(motivo.value).toBe("Retraso por clima.")
    // Elegir otro cambia el texto (cambiar de opinión es un toque) y sigue siendo un texto editable.
    fireEvent.click(within(dialog).getByRole("button", { name: "Espera de material o equipo" }))
    expect(motivo.value).toBe("Retraso por espera de material o equipo.")
    fireEvent.change(motivo, { target: { value: "Retraso por espera de material o equipo; llega mañana a las 8." } })
    expect(motivo.value).toMatch(/llega mañana/)
    // Lo que ya escribió la persona no se pierde al tocar un atajo: el motivo se suma a continuación.
    fireEvent.click(within(dialog).getByRole("button", { name: "Retraso por clima" }))
    expect(motivo.value).toBe("Retraso por espera de material o equipo; llega mañana a las 8. Retraso por clima.")

    fireEvent.change(motivo, { target: { value: "Condiciones del trabajo sin cambios; falta terminar la tarea." } })
    fireEvent.change(within(dialog).getByLabelText(/Nuevo término/), { target: { value: "2026-12-14T18:00" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Extender" }))
    await waitFor(() => expect(actions.extendWorkPermitAction).toHaveBeenCalledTimes(1))
    expect(actions.extendWorkPermitAction).toHaveBeenCalledWith(expect.objectContaining({
      permitId: "p-1", expectedVersion: 3, reason: "Condiciones del trabajo sin cambios; falta terminar la tarea.",
    }))
  })

  it("el motivo no queda escrito al volver a abrir «Extender»", () => {
    render(<PermitDetail {...props({ status: "active" })} />)
    fireEvent.click(screen.getByRole("button", { name: "Extender" }))
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Retraso por clima" }))
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }))
    fireEvent.click(screen.getByRole("button", { name: "Extender" }))
    expect((within(screen.getByRole("dialog")).getByLabelText(/Motivo/) as HTMLTextAreaElement).value).toBe("")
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

describe("PermitDetail · PT-6 (D23): verificar los controles pendientes en lote", () => {
  const CONTROLES = [
    { id: "c-1", description: "Barandas instaladas", isMandatory: true, verified: false, notApplicableReason: null },
    { id: "c-2", description: "Arnés revisado", isMandatory: true, verified: false, notApplicableReason: null },
    { id: "c-3", description: "Zona demarcada", isMandatory: false, verified: false, notApplicableReason: null },
    { id: "c-4", description: "Extintor a mano", isMandatory: false, verified: true, notApplicableReason: null },
  ]
  const abrir = () => {
    fireEvent.click(screen.getByRole("button", { name: /Verificar pendientes \(3\)/ }))
    return screen.getByRole("dialog")
  }

  it("se ofrece solo con dos o más pendientes, a quien puede verificar y mientras el permiso no termine", () => {
    const { unmount } = render(<PermitDetail {...props({ status: "approved", controls: CONTROLES })} />)
    expect(screen.getByRole("button", { name: /Verificar pendientes \(3\)/ })).toBeInTheDocument()
    unmount()
    const uno = render(<PermitDetail {...props({ status: "approved", controls: CONTROLES.slice(2) })} />)
    expect(screen.queryByRole("button", { name: /Verificar pendientes/ })).toBeNull()
    uno.unmount()
    const sinPermiso = render(<PermitDetail {...props({ status: "approved", controls: CONTROLES, canVerify: false })} />)
    expect(screen.queryByRole("button", { name: /Verificar pendientes/ })).toBeNull()
    sinPermiso.unmount()
    render(<PermitDetail {...props({ status: "closed", controls: CONTROLES })} />)
    expect(screen.queryByRole("button", { name: /Verificar pendientes/ })).toBeNull()
  })

  it("sin la declaración no se envía y el botón dice qué falta; lista solo los pendientes", () => {
    render(<PermitDetail {...props({ status: "approved", controls: CONTROLES })} />)
    const dialog = abrir()
    expect(within(dialog).getByText("Barandas instaladas")).toBeInTheDocument()
    expect(within(dialog).queryByText("Extintor a mano")).toBeNull()
    const enviar = within(dialog).getByRole("button", { name: "Verificar 3 controles" })
    expect(enviar).toBeDisabled()
    expect(within(dialog).getByText(/Falta: la declaración de que los verificaste en terreno/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByLabelText("Verifiqué en terreno estos controles"))
    expect(enviar).toBeEnabled()
  })

  it("con la declaración envía todos como verificados, con la versión que se vio", async () => {
    render(<PermitDetail {...props({ status: "approved", controls: CONTROLES })} />)
    const dialog = abrir()
    fireEvent.click(within(dialog).getByLabelText("Verifiqué en terreno estos controles"))
    fireEvent.click(within(dialog).getByRole("button", { name: "Verificar 3 controles" }))
    await waitFor(() => expect(actions.verifyPermitControlsBatchAction).toHaveBeenCalledTimes(1))
    expect(actions.verifyPermitControlsBatchAction).toHaveBeenCalledWith({
      permitId: "p-1", expectedVersion: 3, declaration: true,
      verifiedControlIds: ["c-1", "c-2", "c-3"], exceptions: [],
    })
  })

  it("cada excepción se marca una por una y pide su propio motivo antes de poder enviar", async () => {
    render(<PermitDetail {...props({ status: "approved", controls: CONTROLES })} />)
    const dialog = abrir()
    fireEvent.click(within(dialog).getByLabelText("Verifiqué en terreno estos controles"))
    fireEvent.click(within(dialog).getByLabelText("No aplica: Zona demarcada"))
    // La excepción sin motivo bloquea el envío y lo dice.
    expect(within(dialog).getByText(/Falta: el motivo de la excepción/)).toBeInTheDocument()
    const enviar = within(dialog).getByRole("button", { name: "Verificar 2 y marcar 1 como no aplica" })
    expect(enviar).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText("Por qué no aplica: Zona demarcada"), { target: { value: "No hay tránsito en el sector" } })
    expect(enviar).toBeEnabled()
    fireEvent.click(enviar)
    await waitFor(() => expect(actions.verifyPermitControlsBatchAction).toHaveBeenCalledTimes(1))
    expect(actions.verifyPermitControlsBatchAction).toHaveBeenCalledWith({
      permitId: "p-1", expectedVersion: 3, declaration: true,
      verifiedControlIds: ["c-1", "c-2"],
      exceptions: [{ controlId: "c-3", notApplicableReason: "No hay tránsito en el sector" }],
    })
  })

  it("si el servidor rechaza el lote (otra persona cambió el permiso), el motivo queda a la vista y el diálogo abierto", async () => {
    actions.verifyPermitControlsBatchAction.mockResolvedValueOnce({ ok: false, message: "El permiso cambió mientras lo editabas. Recarga y reintenta." })
    render(<PermitDetail {...props({ status: "approved", controls: CONTROLES })} />)
    const dialog = abrir()
    fireEvent.click(within(dialog).getByLabelText("Verifiqué en terreno estos controles"))
    fireEvent.click(within(dialog).getByRole("button", { name: "Verificar 3 controles" }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("El permiso cambió mientras lo editabas")
  })
})
