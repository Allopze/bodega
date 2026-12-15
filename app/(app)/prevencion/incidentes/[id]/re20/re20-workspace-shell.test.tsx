// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_RE20_SLA_POLICY } from "@/lib/prevention/incidents"
import type { Re20WorkspaceProps } from "./types"

const saveAction = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))

vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }))
vi.mock("../../actions", () => ({ savePreventionIncidentRe20WorkspaceAction: saveAction }))

import { getRe20OfflineDraft, purgeRe20OfflineDrafts } from "@/lib/prevention/re20-offline-drafts"
import { requestRe20Stage } from "./open-stage"
import { RE20_VERSION_CONFLICT_MESSAGE } from "./workspace-data"
import { Re20WorkspaceShell } from "./re20-workspace-shell"
import { useRe20UnrecordedStages } from "./unrecorded-stages"
import type { Re20LocalDraft } from "./types"

function props(overrides: Partial<Re20WorkspaceProps> = {}): Re20WorkspaceProps {
  return {
    incident: {
      id: "inc-1", code: "INC-2026-001", companyName: "Chome", location: "Frente 3", occurredAt: "2026-10-20T10:00:00.000Z",
      knownAt: "2026-10-20T10:30:00.000Z", status: "under_investigation", actualSeverity: "lost_time", eventType: "work_accident",
      isFatalOrSerious: false, worksiteName: "Faena Norte", version: 3,
    },
    workspace: { version: 2, data: {}, updatedAt: "2026-10-20T11:00:00.000Z" },
    policy: DEFAULT_RE20_SLA_POLICY,
    options: [{ category: "weather", code: "r1", name: "Lluvia", isActive: true }],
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
    ...overrides,
  }
}

const DRAFT_ID = "incident-workspace:inc-1"

function managerName() {
  return document.getElementById("re20-preliminar-managerName") as HTMLInputElement
}

/** Los textos del indicador de guardado (escritorio y barra del teléfono). */
function saveIndicators() {
  return Array.from(document.querySelectorAll("[data-save-state]")).map((node) => ({ state: node.getAttribute("data-save-state"), text: node.textContent }))
}

async function storedManagerName(userId = "u1") {
  const draft = await getRe20OfflineDraft<Re20LocalDraft>(userId, DRAFT_ID)
  return (draft?.payload.data as { preliminary?: { managerName?: string } } | undefined)?.preliminary?.managerName ?? null
}

describe("Re20WorkspaceShell", () => {
  beforeEach(async () => {
    saveAction.mockReset()
    toast.success.mockClear()
    toast.error.mockClear()
    toast.warning.mockClear()
    toast.info.mockClear()
    await purgeRe20OfflineDrafts()
    window.history.replaceState(null, "", "/prevencion/incidentes/inc-1")
  })

  it("muestra el siguiente paso con quién actúa y cuándo vence", () => {
    render(<Re20WorkspaceShell {...props()} />)
    const card = screen.getByRole("heading", { name: "Siguiente paso: 1. Aviso y preliminar" }).closest("section")!
    expect(card.textContent).toContain("Jefatura de terreno")
    expect(card.textContent).toContain("Vence:")
  })

  it("lista lo que falta y cada enlace lleva el foco al campo", async () => {
    render(<Re20WorkspaceShell {...props()} />)
    fireEvent.click(screen.getByRole("button", { name: "Jefatura a cargo" }))
    await waitFor(() => expect(document.activeElement?.id).toBe("re20-preliminar-managerName"))
  })

  it("en un accidente de trayecto ofrece sólo los pasos 1 a 3 y dice por qué", () => {
    render(<Re20WorkspaceShell {...props({ incident: { ...props().incident, eventType: "commute_accident" } })} />)
    const nav = screen.getByRole("navigation", { name: "Etapas del protocolo" })
    expect(nav.querySelectorAll("button")).toHaveLength(3)
    expect(screen.getByText(/Accidente de trayecto: el protocolo pide solo los pasos 1 a 3/)).toBeTruthy()
  })

  it("cambia de etapa en la URL sin ir al servidor", () => {
    render(<Re20WorkspaceShell {...props()} />)
    fireEvent.click(screen.getByRole("button", { name: /^3\. DIAT/ }))
    expect(window.location.search).toContain("etapa=diat")
  })

  it("el panel del caso le pide una etapa por evento: la abre sin navegar ni remontar el expediente (IR-5)", () => {
    render(<Re20WorkspaceShell {...props()} />)
    let opened = false
    act(() => { opened = requestRe20Stage("calidad") })
    expect(opened).toBe(true)
    expect(screen.getByRole("heading", { level: 3, name: /^5\. Revisión de calidad/ })).toBeTruthy()
    expect(window.location.search).toContain("etapa=calidad")
    // Una etapa que no existe no la abre nadie: el enlace del panel navega con normalidad.
    act(() => { opened = requestRe20Stage("no-existe") })
    expect(opened).toBe(false)
  })

  describe("la parte del Comité Paritario (IR-9, F52)", () => {
    const committee = (overrides: Partial<Re20WorkspaceProps> = {}) => props({ initialStage: null, committeeView: true, ...overrides })

    it("abre en el seguimiento, dice «Tu parte» y enlaza a las reuniones pendientes", () => {
      render(<Re20WorkspaceShell {...committee()} />)
      expect(screen.getByRole("heading", { level: 3, name: /^7\. Seguimiento y eficacia/ })).toBeTruthy()
      const part = screen.getByText("Tu parte: reunión post accidente y seguimiento").closest("[role=status]")!
      expect(part.textContent).toContain("etapa 7")
      expect(part.querySelector("a")?.getAttribute("href")).toBe("/pendientes?module=incidentes&estado=reunion")
      // Ya está en su etapa: no ofrece ir a ella.
      expect(screen.queryByRole("button", { name: "Ir a mi parte" })).toBeNull()
    })

    it("desde otra etapa ofrece volver a su parte", () => {
      render(<Re20WorkspaceShell {...committee({ initialStage: "declaraciones" })} />)
      expect(screen.getByRole("heading", { level: 3, name: /^2\. Declaraciones/ })).toBeTruthy()
      fireEvent.click(screen.getByRole("button", { name: "Ir a mi parte" }))
      expect(screen.getByRole("heading", { level: 3, name: /^7\. Seguimiento y eficacia/ })).toBeTruthy()
    })

    it("un `?etapa=` explícito manda sobre la parte del comité", () => {
      render(<Re20WorkspaceShell {...committee({ initialStage: "diat" })} />)
      expect(screen.getByRole("heading", { level: 3, name: /^3\. DIAT/ })).toBeTruthy()
    })

    it("no le muestra el «Siguiente paso» del equipo investigador, que lo mandaría a la etapa 1 y contradice «Tu parte»", () => {
      render(<Re20WorkspaceShell {...committee()} />)
      expect(screen.queryByRole("heading", { name: /^Siguiente paso:/ })).toBeNull()
      expect(screen.queryByRole("button", { name: /^Ir a aviso y preliminar|^Completar /i })).toBeNull()
      expect(screen.getByText("Tu parte: reunión post accidente y seguimiento")).toBeTruthy()
    })

    it("si el seguimiento no aplica al evento, el «Siguiente paso» sigue viéndose", () => {
      render(<Re20WorkspaceShell {...committee({ incident: { ...props().incident, eventType: "commute_accident" } })} />)
      expect(screen.getByRole("heading", { name: /^Siguiente paso:/ })).toBeTruthy()
    })

    it("quien no es solo del comité abre en el primer paso pendiente y no ve el rótulo", () => {
      render(<Re20WorkspaceShell {...props({ initialStage: null })} />)
      expect(screen.getByRole("heading", { level: 3, name: /^1\. Aviso y preliminar/ })).toBeTruthy()
      expect(screen.queryByText("Tu parte: reunión post accidente y seguimiento")).toBeNull()
      expect(screen.getByRole("heading", { name: /^Siguiente paso:/ })).toBeTruthy()
    })

    it("si el seguimiento no aplica al evento no rotula ni mueve el expediente", () => {
      render(<Re20WorkspaceShell {...committee({ incident: { ...props().incident, eventType: "commute_accident" } })} />)
      expect(screen.getByRole("heading", { level: 3, name: /^1\. Aviso y preliminar/ })).toBeTruthy()
      expect(screen.queryByText("Tu parte: reunión post accidente y seguimiento")).toBeNull()
    })
  })

  describe("publica las etapas 1 a 5 sin registrar para el panel de estado (M15)", () => {
    /** Lo que lee el panel de estado del caso, que vive fuera del expediente. */
    function Probe() {
      const stages = useRe20UnrecordedStages()
      return <output data-testid="unrecorded">{stages ? stages.map((stage) => stage.number).join(",") || "ninguna" : "sin expediente"}</output>
    }
    const published = () => screen.getByTestId("unrecorded").textContent

    it("con el caso abierto también: el panel lo advierte antes de cerrar", () => {
      render(<><Probe /><Re20WorkspaceShell {...props({ incident: { ...props().incident, status: "pending_verification" } })} /></>)
      expect(published()).toBe("1,2,3,4,5")
    })

    it("una etapa terminada sale de la lista, y al desmontar el expediente el panel deja de advertir", () => {
      const done = (id: string, label: string) => ({ id, sheet: "S", label, status: "completed", completedAt: "2026-10-20T12:00:00.000Z" })
      const tasks = [done("notify", "Aviso"), done("preliminary_report", "Preliminar"), done("diat", "DIAT")]
      const { unmount } = render(<><Probe /><Re20WorkspaceShell {...props({ workspace: { version: 2, data: { tasks }, updatedAt: "2026-10-20T11:00:00.000Z" } })} /></>)
      expect(published()).toBe("2,4,5")
      unmount()
      render(<Probe />)
      expect(published()).toBe("sin expediente")
    })

    it("un expediente anterior al RE-20 no publica nada: sus etapas vacías no son «sin registrar»", () => {
      const legacy = { methodology: "Árbol de causas", preliminaryReportText: "Informe", preliminaryReportAt: null, conclusions: "Conclusión", immediateCauses: [], basicCauses: [], organizationalCauses: [] }
      render(<><Probe /><Re20WorkspaceShell {...props({ legacyInvestigation: legacy })} /></>)
      expect(published()).toBe("sin expediente")
    })
  })

  it("con el caso cerrado deja todo en sólo lectura", () => {
    render(<Re20WorkspaceShell {...props({ incident: { ...props().incident, status: "closed" } })} />)
    expect(screen.getByText("Caso cerrado")).toBeTruthy()
    expect((document.getElementById("re20-preliminar-managerName") as HTMLInputElement).closest("fieldset")!.disabled).toBe(true)
    expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull()
  })

  describe("con el caso cerrado, la difusión y el seguimiento siguen abiertos (D17, IR-6)", () => {
    const closedProps = (overrides: Partial<Re20WorkspaceProps> = {}) => props({ incident: { ...props().incident, status: "closed" }, ...overrides })
    const fieldsetOf = (stage: string) => document.getElementById(`re20-stage-${stage}-title`)!.closest("section")!.querySelector("fieldset")!

    it("dice qué sigue abierto, y que las etapas 1 a 5 no se modifican", () => {
      render(<Re20WorkspaceShell {...closedProps()} />)
      expect(screen.getByText("Caso cerrado")).toBeTruthy()
      expect(screen.getByText(/las etapas 1 a 5 ya no se pueden modificar/)).toBeTruthy()
      expect(screen.getByText(/La difusión \(etapa 6\) y el seguimiento de las medidas \(etapa 7\) siguen abiertos/)).toBeTruthy()
      expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull()
    })

    // La línea de M15 vive en su propio párrafo dentro del aviso «Caso cerrado».
    const unrecordedLine = () => screen.queryByText(/Al cerrar el caso quedaron sin registrar/)?.textContent ?? null

    it("dice qué etapas del 1 al 5 quedaron sin registrar al cerrar, sin tocar el estado del caso (M15)", () => {
      render(<Re20WorkspaceShell {...closedProps()} />)
      expect(unrecordedLine()).toBe("Al cerrar el caso quedaron sin registrar: 1. Aviso y preliminar, 2. Declaraciones, 3. DIAT, 4. Investigación, 5. Revisión de calidad. Esas etapas ya no se completan en el expediente.")
      // La difusión y el seguimiento siguen abiertos: no son «sin registrar».
      expect(unrecordedLine()).not.toContain("Difusión")
      expect(unrecordedLine()).not.toContain("Seguimiento")
    })

    it("una etapa que sí se terminó no se lista; un caso abierto no dice nada de esto", () => {
      const done = (id: string, label: string) => ({ id, sheet: "S", label, status: "completed", completedAt: "2026-10-20T12:00:00.000Z" })
      const tasks = [done("notify", "Aviso"), done("preliminary_report", "Preliminar"), done("diat", "DIAT")]
      render(<Re20WorkspaceShell {...closedProps({ workspace: { version: 2, data: { tasks }, updatedAt: "2026-10-20T11:00:00.000Z" } })} />)
      expect(unrecordedLine()).toContain("quedaron sin registrar: 2. Declaraciones, 4. Investigación, 5. Revisión de calidad.")
      expect(unrecordedLine()).not.toContain("1. Aviso y preliminar")
      expect(unrecordedLine()).not.toContain("3. DIAT")
      cleanup()
      render(<Re20WorkspaceShell {...props()} />)
      expect(unrecordedLine()).toBeNull()
    })

    it("un expediente anterior al RE-20, con su investigación en el módulo anterior, no dice que quedó todo sin registrar", () => {
      const legacy = { methodology: "Árbol de causas", preliminaryReportText: "Informe", preliminaryReportAt: null, conclusions: "Conclusión", immediateCauses: [], basicCauses: [], organizationalCauses: [] }
      render(<Re20WorkspaceShell {...closedProps({ legacyInvestigation: legacy })} />)
      expect(unrecordedLine()).toBeNull()
    })

    it("sin permiso para investigar el caso cerrado queda de solo lectura, como antes", () => {
      render(<Re20WorkspaceShell {...closedProps({ permissions: { ...props().permissions, canInvestigate: false } })} />)
      expect(screen.getByText(/El expediente sustentó el cierre del incidente y ya no se puede modificar/)).toBeTruthy()
    })

    it.each([["difusion", false], ["seguimiento", false], ["calidad", true], ["investigacion", true], ["diat", true]])(
      "la etapa %s queda bloqueada = %s", (stage, locked) => {
        render(<Re20WorkspaceShell {...closedProps({ initialStage: stage })} />)
        expect(fieldsetOf(stage).disabled).toBe(locked)
      },
    )

    it("quien solo confirma difusiones tampoco queda sin formulario en la difusión de un caso cerrado", () => {
      render(<Re20WorkspaceShell {...closedProps({ initialStage: "difusion", permissions: { ...props().permissions, canInvestigate: false, canConfirmDiffusion: true } })} />)
      expect(fieldsetOf("difusion").disabled).toBe(false)
    })

    it("sin permisos para registrar nada, la difusión del caso cerrado se bloquea", () => {
      render(<Re20WorkspaceShell {...closedProps({ initialStage: "difusion", permissions: { ...props().permissions, canInvestigate: false, canConfirmDiffusion: false } })} />)
      expect(fieldsetOf("difusion").disabled).toBe(true)
    })

    it("la reunión post accidente, que es del expediente, sigue de solo lectura", () => {
      render(<Re20WorkspaceShell {...closedProps({ initialStage: "seguimiento" })} />)
      const meeting = document.getElementById("re20-seguimiento-reintegration")?.closest("fieldset")
      expect(meeting?.disabled).toBe(true)
    })
  })

  it("guarda con la versión esperada y un id de mutación", async () => {
    saveAction.mockResolvedValue({ ok: true, message: "Expediente RE-20 guardado", version: 3 })
    render(<Re20WorkspaceShell {...props()} />)
    fireEvent.change(document.getElementById("re20-preliminar-managerName")!, { target: { value: "Juan Soto" } })
    expect(screen.getAllByText("Cambios sin guardar").length).toBeGreaterThan(0)
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Guardar" })[0]!) })
    expect(saveAction).toHaveBeenCalledWith(expect.objectContaining({
      incidentId: "inc-1",
      expectedVersion: 2,
      mutationId: expect.stringMatching(/^re20-save-/),
      data: expect.objectContaining({ preliminary: expect.objectContaining({ managerName: "Juan Soto" }) }),
    }))
    await waitFor(() => expect(screen.getAllByText(/^Guardado /).length).toBeGreaterThan(0))
  })
  describe("dos personas guardan el mismo expediente a la vez (IR-12, F55)", () => {
    const SERVER_REJECTION = "Otra persona modificó el expediente RE-20. Conserva tu borrador y recarga para resolver el conflicto."
    const atVersion = (version: number, preliminary: Record<string, string>, updatedByName?: string): Re20WorkspaceProps => props({
      workspace: { version, data: { preliminary }, updatedAt: "2026-10-20T11:00:00.000Z", updatedByName },
    })
    const clickSave = () => act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Guardar" })[0]!) })

    it("lo que la otra persona guardó en otro campo se combina sin pedir elegir y se vuelve a guardar solo, con todo junto (F55)", async () => {
      saveAction.mockResolvedValueOnce({ ok: false, message: SERVER_REJECTION })
      const view = render(<Re20WorkspaceShell {...atVersion(2, { weather: "Lluvia" })} />)
      fireEvent.change(managerName(), { target: { value: "Juan Soto" } })
      await clickSave()

      // El rechazo no se muestra como error rojo ni pide «vuelve a guardar»: se espera lo que guardó la otra persona.
      expect(toast.error).not.toHaveBeenCalled()
      expect(saveIndicators().every((item) => item.state === "saving")).toBe(true)

      // Llega la versión 3 (la otra persona escribió la descripción en la misma sección «Informe preliminar»).
      saveAction.mockResolvedValueOnce({ ok: true, message: "Expediente RE-20 guardado", version: 4 })
      view.rerender(<Re20WorkspaceShell {...atVersion(3, { weather: "Lluvia", eventDescription: "Cayó una carga" }, "Luis Soto")} />)
      await waitFor(() => expect(saveAction).toHaveBeenCalledTimes(2))
      expect(saveAction).toHaveBeenLastCalledWith(expect.objectContaining({
        expectedVersion: 3,
        data: expect.objectContaining({ preliminary: expect.objectContaining({ managerName: "Juan Soto", eventDescription: "Cayó una carga", weather: "Lluvia" }) }),
      }))
      await waitFor(() => expect(screen.getAllByText(/^Guardado /).length).toBeGreaterThan(0))
      expect(toast.error).not.toHaveBeenCalled()
      expect(screen.queryByText("Otra persona guardó cambios mientras trabajabas")).toBeNull()
      expect(screen.queryByText("No se guardó")).toBeNull()
      expect((document.getElementById("re20-preliminar-eventDescription") as HTMLTextAreaElement).value).toBe("Cayó una carga")
      expect(managerName().value).toBe("Juan Soto")
    })

    it("si las dos personas cambiaron el mismo dato, se pide elegir y el guardado no sigue hasta hacerlo", async () => {
      saveAction.mockResolvedValueOnce({ ok: false, message: SERVER_REJECTION })
      const view = render(<Re20WorkspaceShell {...atVersion(2, { weather: "Lluvia" })} />)
      fireEvent.change(managerName(), { target: { value: "Juan Soto" } })
      await clickSave()
      view.rerender(<Re20WorkspaceShell {...atVersion(3, { weather: "Lluvia", managerName: "Otra Jefa" }, "Luis Soto")} />)
      await waitFor(() => expect(screen.getByText("Otra persona guardó cambios mientras trabajabas")).toBeTruthy())
      expect(saveIndicators().every((item) => item.state === "conflict")).toBe(true)
      // Con diferencias por elegir no se reintenta sola: se avisa y se pide revisar.
      expect(toast.error).toHaveBeenCalledWith(RE20_VERSION_CONFLICT_MESSAGE)
      expect(saveAction).toHaveBeenCalledTimes(1)
      const calls = saveAction.mock.calls.length
      await clickSave()
      expect(saveAction.mock.calls.length).toBe(calls)
      expect(toast.error).toHaveBeenLastCalledWith("Antes de guardar, elige qué versión conservar en cada diferencia con lo que guardó otra persona.")
    })
  })

  describe("el preliminar parte con lo que el reporte ya tiene", () => {
    const fresh = (incident: Partial<Re20WorkspaceProps["incident"]> = {}) => props({
      workspace: null,
      incident: { ...props().incident, narrative: "El operador resbaló al bajar de la máquina.", potentialSeverity: "high", ...incident },
    })

    it("llena relato, potencial, jefatura y fecha en un expediente nunca guardado", () => {
      render(<Re20WorkspaceShell {...fresh()} />)
      expect(managerName().value).toBe("Ana Pérez")
      expect((document.getElementById("re20-preliminar-eventDescription") as HTMLTextAreaElement).value).toBe("El operador resbaló al bajar de la máquina.")
      expect(document.getElementById("re20-preliminar-reportDate")?.textContent).toMatch(/\d{4}/)
      expect(screen.getAllByText(/Viene del reporte/).length).toBeGreaterThan(0)
      expect(document.getElementById("re20-preliminar-potential")?.textContent).toContain("Alto")
    })

    it("con «No lo sé» deja el potencial vacío para que lo evalúe quien investiga", () => {
      render(<Re20WorkspaceShell {...fresh({ potentialUnsure: true, potentialSeverity: "low" })} />)
      expect(document.getElementById("re20-preliminar-potential")?.textContent).not.toContain("Bajo")
      expect(screen.getByText(/Quien reportó no supo clasificarlo/)).toBeTruthy()
    })

    it("explica cada nivel del potencial y la regla de «Grave o fatal»", () => {
      render(<Re20WorkspaceShell {...fresh({ potentialUnsure: true, potentialSeverity: "low" })} />)
      const help = document.getElementById("re20-preliminar-potential-help")?.textContent ?? ""
      for (const level of ["Bajo:", "Medio:", "Alto:", "Grave o fatal:"]) expect(help).toContain(level)
      expect(help).toContain("muerte o lesión grave")
    })

    it("abrirlo para mirar no deja «cambios sin guardar», pero lo precargado se puede guardar", async () => {
      saveAction.mockResolvedValue({ ok: true, message: "Expediente RE-20 guardado", version: 1 })
      render(<Re20WorkspaceShell {...fresh()} />)
      expect(screen.queryByText("Cambios sin guardar")).toBeNull()
      const guardar = screen.getAllByRole("button", { name: "Guardar" })[0]! as HTMLButtonElement
      expect(guardar.disabled).toBe(false)
      await act(async () => { fireEvent.click(guardar) })
      expect(saveAction).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ preliminary: expect.objectContaining({ managerName: "Ana Pérez" }) }),
      }))
    })

    it("al tocar un campo precargado sí avisa", () => {
      render(<Re20WorkspaceShell {...fresh()} />)
      fireEvent.change(managerName(), { target: { value: "Juan Soto" } })
      expect(screen.getAllByText("Cambios sin guardar").length).toBeGreaterThan(0)
    })

    it("no pisa un expediente que ya se guardó", () => {
      render(<Re20WorkspaceShell {...props({ incident: { ...props().incident, narrative: "Relato", potentialSeverity: "high" } })} />)
      expect(managerName().value).toBe("")
    })
  })

  describe("«Terminar» con faltantes", () => {
    it("queda habilitado, no guarda, abre el bloque incompleto y enfoca lo que falta", async () => {
      const data = { preliminary: { managerName: "Ana", reportDate: "2026-10-20", eventDescription: "Relato" }, nearMiss: { potential: "Alto" } }
      render(<Re20WorkspaceShell {...props({ workspace: { version: 2, data, updatedAt: "2026-10-20T11:00:00.000Z" } })} />)
      const conditions = document.getElementById("re20-preliminar-block-conditions") as HTMLDetailsElement
      expect(conditions.open).toBe(false)
      const button = screen.getByRole("button", { name: "Terminar el informe preliminar" }) as HTMLButtonElement
      expect(button.disabled).toBe(false)
      fireEvent.click(button)
      await waitFor(() => expect(conditions.open).toBe(true))
      expect(saveAction).not.toHaveBeenCalled()
    })
  })

  describe("trabajo sin conexión automático", () => {
    it("lo que se escribe queda guardado en este equipo sin pedir frase ni ofrecer una bóveda", async () => {
      render(<Re20WorkspaceShell {...props()} />)
      expect(screen.queryByText(/bóveda|frase|cifrad/i)).toBeNull()
      expect(screen.queryByRole("button", { name: /preparar para trabajar sin conexión/i })).toBeNull()

      fireEvent.change(managerName(), { target: { value: "Juan Soto" } })

      await vi.waitFor(async () => expect(await storedManagerName()).toBe("Juan Soto"), { timeout: 4000 })
      // Con conexión la copia es silenciosa: el indicador sigue diciendo lo de siempre.
      expect(saveIndicators().every((item) => item.text === "Cambios sin guardar")).toBe(true)
    })

    it("sin conexión lo dice en el indicador, guarda lo escrito en este equipo y no manda nada al servidor", async () => {
      const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
      try {
        render(<Re20WorkspaceShell {...props()} />)
        expect(saveIndicators().every((item) => item.state === "offline" && item.text === "Sin conexión · lo que escribas se guarda en este equipo")).toBe(true)

        fireEvent.change(managerName(), { target: { value: "Jefe sin señal" } })
        expect(saveIndicators().every((item) => item.text === "Sin conexión · tus cambios se guardan en este equipo")).toBe(true)
        await vi.waitFor(async () => expect(await storedManagerName()).toBe("Jefe sin señal"), { timeout: 4000 })

        await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Guardar en este equipo" })[0]!) })
        await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Guardado en este equipo. Para enviarlo, abre el caso con conexión y guarda."), { timeout: 4000 })
        expect(saveAction).not.toHaveBeenCalled()
        expect(screen.queryByText(/bóveda|frase|cifrad/i)).toBeNull()
      } finally {
        onLine.mockRestore()
      }
    })

    it("al volver la señal con cambios sin enviar avisa, no los envía solo y guardar los manda", async () => {
      const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
      try {
        render(<Re20WorkspaceShell {...props()} />)
        fireEvent.change(managerName(), { target: { value: "Jefe sin señal" } })
        await vi.waitFor(async () => expect(await storedManagerName()).toBe("Jefe sin señal"), { timeout: 4000 })

        onLine.mockReturnValue(true)
        await act(async () => { window.dispatchEvent(new Event("online")) })

        expect(toast.info).toHaveBeenCalledWith("Volvió la conexión. Guarda el expediente para enviar tus cambios.")
        expect(saveAction).not.toHaveBeenCalled()
        expect(saveIndicators().every((item) => item.text === "Cambios sin guardar")).toBe(true)

        saveAction.mockResolvedValue({ ok: true, message: "Expediente RE-20 guardado", version: 3 })
        await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Guardar" })[0]!) })
        expect(saveAction).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ preliminary: expect.objectContaining({ managerName: "Jefe sin señal" }) }) }))
        // El servidor ya lo tiene: la copia de este equipo se retira.
        await vi.waitFor(async () => expect(await getRe20OfflineDraft("u1", DRAFT_ID)).toBeNull(), { timeout: 4000 })
      } finally {
        onLine.mockRestore()
      }
    })

    it("al abrir de nuevo el expediente recupera lo que quedó sin enviar y lo avisa", async () => {
      const first = render(<Re20WorkspaceShell {...props()} />)
      fireEvent.change(managerName(), { target: { value: "Quedó pendiente" } })
      await vi.waitFor(async () => expect(await storedManagerName()).toBe("Quedó pendiente"), { timeout: 4000 })
      first.unmount()

      render(<Re20WorkspaceShell {...props()} />)
      await vi.waitFor(() => expect(managerName().value).toBe("Quedó pendiente"), { timeout: 4000 })
      expect(toast.info).toHaveBeenCalledWith("Recuperamos los cambios de este equipo que no se habían enviado. Revísalos y guarda.")
    })

    it("lo guardado por otra persona en el mismo equipo no se recupera", async () => {
      const first = render(<Re20WorkspaceShell {...props({ userId: "u2" })} />)
      fireEvent.change(managerName(), { target: { value: "Cosa de otra persona" } })
      await vi.waitFor(async () => expect(await storedManagerName("u2")).toBe("Cosa de otra persona"), { timeout: 4000 })
      first.unmount()

      render(<Re20WorkspaceShell {...props({ userId: "u1" })} />)
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
      expect(managerName().value).toBe("")
      expect(toast.info).not.toHaveBeenCalled()
    })
  })
})
