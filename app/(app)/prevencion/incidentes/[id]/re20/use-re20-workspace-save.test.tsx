// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_RE20_SLA_POLICY } from "@/lib/prevention/incidents"
import type { Re20WorkspaceProps } from "./types"

/**
 * F55: el guardado del expediente RE-20 cuando dos personas trabajan a la vez, y el estado «terminado» de una tarea, que no
 * se muestra hasta que el servidor lo confirma. Se prueba el hook con un arnés mínimo: sin etapas ni formularios de por medio.
 */
const saveAction = vi.hoisted(() => vi.fn())
const refresh = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))

vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh, replace: vi.fn() }) }))
vi.mock("../../actions", () => ({ savePreventionIncidentRe20WorkspaceAction: saveAction }))

import { purgeRe20OfflineDrafts } from "@/lib/prevention/re20-offline-drafts"
import { useRe20Workspace } from "./use-re20-workspace"
import { RE20_VERSION_CONFLICT_MESSAGE, withRe20TaskStatus } from "./workspace-data"

const SERVER_REJECTION = "Otra persona modificó el expediente RE-20. Conserva tu borrador y recarga para resolver el conflicto."

function props(workspace: Re20WorkspaceProps["workspace"]): Re20WorkspaceProps {
  return {
    incident: {
      id: "inc-1", code: "INC-2026-001", companyName: "Chome", location: "Frente 3", occurredAt: "2026-10-20T10:00:00.000Z",
      knownAt: "2026-10-20T10:30:00.000Z", status: "under_investigation", actualSeverity: "lost_time", eventType: "work_accident",
      isFatalOrSerious: false, worksiteName: "Faena Norte", version: 3,
    },
    workspace,
    policy: DEFAULT_RE20_SLA_POLICY,
    options: [],
    qualityReviews: [],
    legacyInvestigation: null,
    sensitivePayload: null,
    sensitiveLoadError: null,
    permissions: { canInvestigate: true, canSensitive: false, canNotify: false, canReview: false, canConfigure: false, canConfirmDiffusion: false },
    currentUser: { id: "u1", name: "Ana Pérez" },
    userId: "u1",
    people: [{ id: "u1", name: "Ana Pérez", position: "Prevencionista" }],
    involvedPeople: [],
    diffusions: [],
    notifications: [],
    capa: [],
    initialPurpose: "",
    initialStage: "preliminar",
  }
}

const atVersion = (version: number, preliminary: Record<string, string>) =>
  props({ version, data: { preliminary }, updatedAt: "2026-10-20T11:00:00.000Z", updatedByName: "Luis Soto" })

/** Un arnés: dos botones (escribir un dato, terminar una tarea) y lo que el hook muestra. */
function Harness(p: Re20WorkspaceProps) {
  const ws = useRe20Workspace(p)
  return (
    <div>
      <button type="button" onClick={() => ws.patch(["preliminary", "managerName"], "Juan Soto")}>escribir</button>
      <button type="button" onClick={() => void ws.save((data) => withRe20TaskStatus(data, "diat", "completed"))}>terminar</button>
      <button type="button" onClick={() => void ws.save()}>guardar</button>
      <output data-testid="diat">{ws.task("diat").status}</output>
      <output data-testid="status">{ws.status}</output>
      <output data-testid="version">{ws.version}</output>
      <output data-testid="manager">{ws.data.preliminary.managerName ?? ""}</output>
      <output data-testid="error">{ws.errorMessage ?? ""}</output>
    </div>
  )
}

const out = (id: string) => screen.getByTestId(id).textContent
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })) })

beforeEach(async () => {
  saveAction.mockReset()
  refresh.mockReset()
  for (const fn of Object.values(toast)) fn.mockClear()
  await purgeRe20OfflineDrafts()
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe("una tarea terminada no se muestra hasta que el servidor lo confirma (F55)", () => {
  it("mientras el servidor no responde sigue pendiente; al confirmar, aparece terminada", async () => {
    let confirm!: (value: { ok: boolean; version: number; message: string }) => void
    saveAction.mockReturnValueOnce(new Promise((resolve) => { confirm = resolve }))
    render(<Harness {...atVersion(2, { weather: "Lluvia" })} />)
    expect(out("diat")).not.toBe("completed")

    await click("terminar")
    expect(saveAction).toHaveBeenCalledWith(expect.objectContaining({
      expectedVersion: 2,
      data: expect.objectContaining({ tasks: expect.arrayContaining([expect.objectContaining({ id: "diat", status: "completed" })]) }),
    }))
    expect(out("diat")).not.toBe("completed")
    expect(out("status")).toBe("saving")

    await act(async () => { confirm({ ok: true, version: 3, message: "Expediente RE-20 guardado" }) })
    await waitFor(() => expect(out("diat")).toBe("completed"))
    expect(out("version")).toBe("3")
    expect(out("status")).toBe("saved")
  })

  it("si el servidor la rechaza, nunca se muestra terminada", async () => {
    saveAction.mockResolvedValueOnce({ ok: false, message: "Falta el folio del aviso." })
    render(<Harness {...atVersion(2, { weather: "Lluvia" })} />)
    await click("terminar")
    expect(out("diat")).not.toBe("completed")
    expect(toast.error).toHaveBeenCalledWith("Falta el folio del aviso.")
  })

  it("lo que se escribió mientras el servidor respondía se conserva y se suma a lo confirmado", async () => {
    let confirm!: (value: { ok: boolean; version: number }) => void
    saveAction.mockReturnValueOnce(new Promise((resolve) => { confirm = resolve }))
    render(<Harness {...atVersion(2, { weather: "Lluvia" })} />)
    await click("terminar")
    await click("escribir")
    await act(async () => { confirm({ ok: true, version: 3 }) })
    await waitFor(() => expect(out("diat")).toBe("completed"))
    expect(out("manager")).toBe("Juan Soto")
    // Lo escrito durante el guardado todavía no está en el servidor: sigue pendiente de guardar.
    expect(out("status")).toBe("dirty")
  })
})

describe("otra persona guardó antes: se reintenta sola, una vez, si no hay nada por elegir (F55)", () => {
  it("combina su versión y vuelve a guardar sin aviso rojo ni pedir «vuelve a guardar»", async () => {
    saveAction.mockResolvedValueOnce({ ok: false, message: SERVER_REJECTION })
    const view = render(<Harness {...atVersion(2, { weather: "Lluvia" })} />)
    await click("escribir")
    await click("terminar")

    // El rechazo no se muestra como error: se espera la versión de la otra persona.
    expect(toast.error).not.toHaveBeenCalled()
    expect(out("status")).toBe("saving")
    expect(out("diat")).not.toBe("completed")
    expect(refresh).toHaveBeenCalledTimes(1)

    // Llega la versión 3 con otro campo de la misma sección: se combina y se reintenta con ella.
    saveAction.mockResolvedValueOnce({ ok: true, version: 4, message: "Expediente RE-20 guardado" })
    view.rerender(<Harness {...atVersion(3, { weather: "Lluvia", eventDescription: "Cayó una carga" })} />)
    await waitFor(() => expect(saveAction).toHaveBeenCalledTimes(2))
    expect(saveAction).toHaveBeenLastCalledWith(expect.objectContaining({
      expectedVersion: 3,
      data: expect.objectContaining({
        preliminary: expect.objectContaining({ managerName: "Juan Soto", eventDescription: "Cayó una carga", weather: "Lluvia" }),
        tasks: expect.arrayContaining([expect.objectContaining({ id: "diat", status: "completed" })]),
      }),
    }))
    await waitFor(() => expect(out("diat")).toBe("completed"))
    expect(out("version")).toBe("4")
    expect(out("status")).toBe("saved")
    expect(toast.error).not.toHaveBeenCalled()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("otra persona")))
  })

  it("también reintenta un guardado simple (sin cambio incluido)", async () => {
    saveAction.mockResolvedValueOnce({ ok: false, message: SERVER_REJECTION })
    const view = render(<Harness {...atVersion(2, { weather: "Lluvia" })} />)
    await click("escribir")
    await click("guardar")
    saveAction.mockResolvedValueOnce({ ok: true, version: 4 })
    view.rerender(<Harness {...atVersion(3, { weather: "Lluvia", eventDescription: "Cayó una carga" })} />)
    await waitFor(() => expect(saveAction).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(out("status")).toBe("saved"))
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("si las dos personas cambiaron el mismo dato no reintenta: pide elegir, con el aviso de siempre", async () => {
    saveAction.mockResolvedValueOnce({ ok: false, message: SERVER_REJECTION })
    const view = render(<Harness {...atVersion(2, { weather: "Lluvia" })} />)
    await click("escribir")
    await click("terminar")
    view.rerender(<Harness {...atVersion(3, { weather: "Lluvia", managerName: "Otra Jefa" })} />)
    await waitFor(() => expect(out("status")).toBe("conflict"))
    expect(saveAction).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith(RE20_VERSION_CONFLICT_MESSAGE)
    expect(out("diat")).not.toBe("completed")
  })

  it("si el servidor rechaza también el reintento, no insiste: vuelve al aviso de siempre", async () => {
    saveAction.mockResolvedValue({ ok: false, message: SERVER_REJECTION })
    const view = render(<Harness {...atVersion(2, { weather: "Lluvia" })} />)
    await click("escribir")
    await click("guardar")
    view.rerender(<Harness {...atVersion(3, { weather: "Lluvia", eventDescription: "Cayó una carga" })} />)
    await waitFor(() => expect(saveAction).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(RE20_VERSION_CONFLICT_MESSAGE))
    expect(saveAction).toHaveBeenCalledTimes(2)
    expect(out("status")).toBe("error")
  })

  it("si la versión de la otra persona nunca llega, a los pocos segundos pide revisar y guardar a mano", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    saveAction.mockResolvedValueOnce({ ok: false, message: SERVER_REJECTION })
    render(<Harness {...atVersion(2, { weather: "Lluvia" })} />)
    await click("escribir")
    await click("guardar")
    expect(toast.error).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(8_500) })
    expect(toast.error).toHaveBeenCalledWith(RE20_VERSION_CONFLICT_MESSAGE)
    expect(out("status")).toBe("error")
    expect(saveAction).toHaveBeenCalledTimes(1)
  })
})
