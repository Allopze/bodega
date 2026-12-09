// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"
import { taskKeyOf } from "@/lib/prevention/miper/matrix-tree"
import type { MiperEntrySnapshot, MiperHeaderSnapshot, SnapshotDiff } from "@/lib/prevention/miper/snapshot"
import type { WorkspaceMode } from "@/lib/prevention/miper/workspace-mode"
import type { ProgramWorkspace } from "@/lib/services/miper/program-queries"
import type { MiperWorkspace } from "@/lib/services/miper/queries"
import { computeMiperCoverage } from "@/lib/prevention/miper/coverage"
import type { MiperCoverageData } from "@/lib/services/miper/coverage"

const nav = vi.hoisted(() => ({ query: "" }))
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/prevencion/miper/m1", useSearchParams: () => new URLSearchParams(nav.query) }))
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
// Todas las acciones que importa el árbol del espacio de trabajo (grep de `../actions` y `../../actions` en `[id]/`).
const listMiperWorksiteTargetsAction = vi.hoisted(() => vi.fn())
vi.mock("../actions", () => ({
  addMiperObservationAction: vi.fn(), addOccurrenceEvidenceAction: vi.fn(), applyProgramGenerationAction: vi.fn(),
  bulkAddMiperControlAction: vi.fn(), bulkPatchMiperEntriesAction: vi.fn(), bulkUpdateMiperControlsAction: vi.fn(),
  approveMiperFinalAction: vi.fn(), approveMiperTechnicalAction: vi.fn(), deleteMiperControlAction: vi.fn(),
  deleteMiperEntryAction: vi.fn(), discardMiperDraftAction: vi.fn(), duplicateMiperEntryAction: vi.fn(),
  listMiperWorksiteTargetsAction, openMiperRoundAction: vi.fn(),
  proposeProgramActionsAction: vi.fn(), recordOccurrenceAction: vi.fn(), reopenMiperObservationAction: vi.fn(),
  requestMiperCorrectionsAction: vi.fn(), resolveMiperObservationAction: vi.fn(), respondMiperObservationAction: vi.fn(),
  retireProgramActionAction: vi.fn(), returnMiperAction: vi.fn(), saveMiperControlAction: vi.fn(),
  saveMiperEntryAction: vi.fn(), saveProgramActionAction: vi.fn(), saveProgramHeaderAction: vi.fn(),
  submitMiperAction: vi.fn(), updateMiperHeaderAction: vi.fn(), uploadProgramEvidenceAction: vi.fn(),
  voidOccurrenceRecordAction: vi.fn(), withdrawOccurrenceEvidenceAction: vi.fn(),
}))

// El detalle de la actividad y sus acciones son de otro módulo: aquí sólo importa que el árbol los monte.
vi.mock("./program-activity-view", () => ({ ProgramActivityView: ({ action }: { action: { id: string } }) => <p>detalle {action.id}</p> }))
vi.mock("./program-actions", () => ({ loadProgramActionDetailAction: vi.fn() }))
vi.mock("./history-actions", () => ({ loadMiperHistoryPageAction: vi.fn() }))
vi.mock("./position-actions", () => ({ mapRiskPositionAction: vi.fn() }))

import { MiperWorkspaceView } from "./miper-workspace"

const header: MiperHeaderSnapshot = {
  period: 2026, iperCode: "RE-04", elaboratedOn: "2026-10-01", updatedOn: null, companyName: "Chome", companyRut: "1-9", companyAddress: "Calle 1",
  companyCommune: "Panguipulli", economicActivity: "Servicios", adherentNumber: null, worksiteName: "Planta", siteRepresentativeUserId: null,
  siteRepresentativeName: "Ana", headcountTotal: 2, headcountMale: 1, headcountFemale: 1, headcountOther: 0, participationSummary: "Participación", consultationEvidenceReference: "Acta",
}
const entry = (overrides: Partial<MiperEntrySnapshot> = {}): MiperEntrySnapshot => ({
  id: "e1", rowNumber: 1, activity: "Transporte", task: "Carga", position: "Conductor", location: "Planta", exposedFemale: 0, exposedMale: 2, exposedOther: 0,
  riskFactorId: "f1", riskFactor: "Mecánico", isRoutine: true, hazard: "Peligro 1", risk: "Choque", probableDamage: "Fracturas",
  probability: 2, consequence: 4, magnitude: 8, classification: "important", controlledStatus: "no", controls: [], ...overrides,
})
const editMode: WorkspaceMode = { canEdit: true, canReviewTechnical: false, canApproveLegal: false, canObserve: false, canRespond: false, isSubmitter: false, canExecuteProgram: false, readOnlyReason: null }
/** Lo que `getMiperWorkspace` entrega para un borrador nunca aprobado: todo «agregado» contra nada. */
const allAdded: SnapshotDiff = { headerFields: [], entries: [{ kind: "added", entryId: "e1", rowNumber: 1, fields: [] }], hasChanges: true }
const NO_PROGRESS = { done: 0, late: 0, pending: 0, overdue: 0, failed: 0, planned: 0, ratio: null }
/** Un `ProgramWorkspace` mínimo: sin programa creado, sin actividades. */
const programOf = (overrides: Partial<ProgramWorkspace> = {}): ProgramWorkspace => ({ program: null, actions: [], proposals: null, progress: NO_PROGRESS, processes: [], ...overrides })

function workspaceOf(overrides: Partial<MiperWorkspace> = {}): MiperWorkspace {
  return {
    matrix: { id: "m1", version: 1, status: "draft", reviewState: "none", isLegacy: false, worksiteId: "ws1", worksiteName: "Planta", period: 2026 },
    label: "Borrador", snapshot: { header, entries: [entry()] }, entryVersions: { e1: 1 }, residualLevels: {}, controlVersions: {}, versions: [],
    lastVersionSnapshot: null, openRound: null, reviewDiff: null, reviewBaselineSnapshot: null, pendingDiff: allAdded,
    observations: [], completeness: [],
    prefill: { companyName: "Chome", companyRut: "1-9", companyAddress: "Calle 1", economicActivity: "Servicios", adherentNumber: "", companyCommune: "Panguipulli", worksiteName: "Planta", siteRepresentativeUserId: null, siteRepresentativeName: "Ana", headcount: { total: 2, male: 1, female: 1, other: 0, unrecorded: 0 } },
    riskFactors: [{ id: "f1", name: "Mecánico", isActive: true }],
    dictionaries: { activities: [], tasks: [], positions: [], locations: [], hazards: [], risks: [], damages: [], measures: [] },
    responsibleOptions: [], siblingMatrices: [], program: null, controlActionLinks: [],
    ...overrides,
  } as unknown as MiperWorkspace
}

function show(query: string, workspace = workspaceOf(), mode = editMode, program = programOf(), coverage: MiperCoverageData | null = null) {
  nav.query = query
  return render(<ShellHeaderProvider><MiperWorkspaceView workspace={workspace} history={{ events: [], nextCursor: null }} mode={mode} userId="u1" program={program} coverage={coverage} /></ShellHeaderProvider>)
}

/** Lo que `getMiperCoverageData` entrega para la faena del ejemplo: un cargo sin evaluar y ningún factor del art. 7 con filas. */
function coverageOf(overrides: Partial<MiperCoverageData["clocks"]> = {}): MiperCoverageData {
  const factors = [{ id: "f-erg", code: "ergonomico" }, { id: "f-psi", code: "psicosocial" }]
  return {
    coverage: computeMiperCoverage({
      roster: [{ workerPositionId: "wp1", name: "Administrativo", headcount: 2 }], coveredPositionIds: new Set(), catalog: factors.map((factor) => ({ ...factor, isActive: true })),
      factorIdsWithRows: new Set(), entries: [{ activity: "Transporte", task: "Carga", position: "Conductor" }], incidents: [], period: 2026,
    }),
    positions: {
      positions: [{ riskPositionId: "rp1", name: "Conductor", riskCount: 1, workerPositionId: null, workerPositionName: null, mappedBy: null, headcount: 0 }],
      roster: [{ workerPositionId: "wp1", name: "Administrativo", headcount: 2, covered: false }], options: [{ id: "wp1", name: "Administrativo" }], coveredPositionIds: [],
    },
    clocks: { reviewDueAt: null, programDueAt: null, triggers: [], ...overrides },
    factors, incidentDetailHidden: false,
  }
}

const TASK = `tarea=${taskKeyOf({ activity: "Transporte", task: "Carga" })}`

afterEach(() => {
  nav.query = ""
  sessionStorage.clear()
})

describe("MiperWorkspaceView — marcas de cambio (A2, fila 3)", () => {
  it("sin línea base (borrador nunca aprobado) la estructura no dice «modificado»", () => {
    show("")
    expect(screen.queryByText(/modificado/)).toBeNull()
  })
  it("sin línea base la tarea no marca «Nueva»", () => {
    show(TASK)
    expect(screen.queryByText("Nueva", { exact: true })).toBeNull()
  })
  it("con una versión aprobada como línea base, las marcas vuelven", () => {
    show(TASK, workspaceOf({ lastVersionSnapshot: { header, entries: [] } }))
    expect(screen.getByText("Nueva", { exact: true })).toBeTruthy()
  })
})

describe("MiperWorkspaceView — render completo (A2, fila 16)", () => {
  it("en la raíz: título, tarjeta «Siguiente paso», pestañas, buscador y estructura", () => {
    show("")
    expect(screen.getByRole("heading", { level: 1, name: "MIPER · Planta 2026" })).toBeTruthy()
    expect(screen.getByText("Faltan datos en 1 riesgo")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Continuar completando" }).getAttribute("href")).toBe("/prevencion/miper/m1?fila=e1")
    expect(screen.getByRole("tab", { name: "Riesgos", selected: true })).toBeTruthy()
    expect(screen.getByLabelText("Buscar en la matriz")).toBeTruthy()
    // La actividad es h3 bajo «Por actividades y tareas» (h2), y su nombre es sólo el rótulo.
    expect(screen.getByRole("heading", { level: 3, name: "Transporte" })).toBeTruthy()
  })

  it("con ?tarea= muestra la tarea y la tarjeta no (va sólo en la raíz)", () => {
    show(TASK)
    expect(screen.getByRole("heading", { level: 2, name: "Carga" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 3, name: "Peligros identificados (1)" })).toBeTruthy()
    expect(screen.queryByText("Faltan datos en 1 riesgo")).toBeNull()
  })

  it("con ?fila=&paso= abre el editor del riesgo en ese paso", () => {
    show("fila=e1&paso=evaluacion")
    expect(screen.getByRole("heading", { level: 2, name: "Peligro 1" })).toBeTruthy()
    expect(screen.getByRole("tab", { name: /Evaluación/, selected: true })).toBeTruthy()
  })

  it("una tarea que ya no existe lo dice y ofrece volver a la matriz", () => {
    show("tarea=zzz")
    expect(screen.getByText("Esta tarea ya no existe")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Volver a la matriz" }).getAttribute("href")).toBe("/prevencion/miper/m1")
  })

  it("con ?ficha=1 abre la «Ficha del documento»", () => {
    show("ficha=1")
    expect(screen.getByRole("dialog", { name: "Ficha del documento" })).toBeTruthy()
  })

  it("el motivo de solo lectura acompaña también al editor (alcance «everywhere»)", () => {
    const reason = "Esta MIPER fue reemplazada por la de otro período: se conserva como historia."
    show("fila=e1", workspaceOf(), { ...editMode, canEdit: false, readOnlyReason: reason })
    expect(screen.getByText(reason)).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Más acciones/ })).toBeNull()
  })
})

describe("MiperWorkspaceView — filtro por celda P × C (CHART-007)", () => {
  // P4 × C2 y P2 × C4 valen 8 y son «Importante»: la clasificación no las separa, la celda sí.
  const two = () => workspaceOf({
    snapshot: { header, entries: [
      entry({ id: "e1", rowNumber: 1, task: "Carga", probability: 4, consequence: 2, magnitude: 8 }),
      entry({ id: "e2", rowNumber: 2, task: "Descarga", probability: 2, consequence: 4, magnitude: 8 }),
    ] },
    entryVersions: { e1: 1, e2: 1 },
  })

  it("?celda= deja sólo los riesgos de esa pareja, con su chip", () => {
    show("celda=P4xC2", two())
    expect(screen.getByText("Carga")).toBeTruthy()
    expect(screen.queryByText("Descarga")).toBeNull()
    expect(screen.getByRole("button", { name: "Eliminar filtro Celda" })).toBeTruthy()
  })

  it("la clasificación sola sigue abarcando las dos celdas", () => {
    show("clasificacion=important", two())
    expect(screen.getByText("Carga")).toBeTruthy()
    expect(screen.getByText("Descarga")).toBeTruthy()
  })
})

describe("MiperWorkspaceView — marcas del revisor y de lo publicado (A2, Task 3)", () => {
  const reviewerMode: WorkspaceMode = { ...editMode, canEdit: false, canReviewTechnical: true }
  const round = { id: "r1", stage: "technical", roundNumber: 1, openedAt: null, submittedByUserId: "u2", submittedAt: "2026-10-01T10:00:00Z", snapshot: { header, entries: [entry()] } }
  const changed = entry({ hazard: "Peligro cambiado" })
  const modifiedDiff: SnapshotDiff = { headerFields: [], entries: [{ kind: "modified", entryId: "e1", rowNumber: 1, fields: [] }], hasChanges: true }
  const reviewing = (overrides: Partial<MiperWorkspace> = {}) => workspaceOf({
    matrix: { id: "m1", version: 2, status: "in_review", reviewState: "technical", isLegacy: false, worksiteId: "ws1", worksiteName: "Planta", period: 2026 },
    snapshot: { header, entries: [changed] }, openRound: round, reviewDiff: modifiedDiff, ...overrides,
  } as unknown as Partial<MiperWorkspace>)

  it("el revisor, con la foto de la ronda anterior como línea base, ve «Modificada» en el riesgo cambiado", () => {
    show(TASK, reviewing({ reviewBaselineSnapshot: { header, entries: [entry()] } }), reviewerMode)
    expect(screen.getByText("Modificada", { exact: true })).toBeTruthy()
  })

  it("el revisor sin línea base no ve «Nueva» ni «Modificada»", () => {
    show(TASK, reviewing({ reviewBaselineSnapshot: null }), reviewerMode)
    expect(screen.queryByText("Nueva", { exact: true })).toBeNull()
    expect(screen.queryByText("Modificada", { exact: true })).toBeNull()
  })

  it("una MIPER publicada con versión sellada y cambios pendientes marca «Modificada»", () => {
    show(TASK, workspaceOf({
      matrix: { id: "m1", version: 3, status: "published", reviewState: "none", isLegacy: false, worksiteId: "ws1", worksiteName: "Planta", period: 2026 },
      snapshot: { header, entries: [changed] }, lastVersionSnapshot: { header, entries: [entry()] }, pendingDiff: modifiedDiff,
    } as unknown as Partial<MiperWorkspace>))
    expect(screen.getByText("Modificada", { exact: true })).toBeTruthy()
  })
})

describe("MiperWorkspaceView — plurales del aviso Intolerable", () => {
  const intolerable = (id: string, n: number) => entry({ id, rowNumber: n, classification: "intolerable" })
  it("uno: singular", () => {
    show("tab=resumen", workspaceOf({ snapshot: { header, entries: [intolerable("e1", 1)] } } as unknown as Partial<MiperWorkspace>))
    // Título exacto: `toContain("1 riesgo Intolerable")` también aceptaría «1 riesgo Intolerables».
    expect(within(screen.getByRole("alert")).getByText("1 riesgo Intolerable", { exact: true })).toBeTruthy()
    expect(screen.getByRole("alert").textContent).not.toContain("(s)")
  })
  it("varios: plural", () => {
    show("tab=resumen", workspaceOf({ snapshot: { header, entries: [intolerable("e1", 1), intolerable("e2", 2)] } } as unknown as Partial<MiperWorkspace>))
    expect(within(screen.getByRole("alert")).getByText("2 riesgos Intolerables", { exact: true })).toBeTruthy()
  })
  it("conserva la advertencia al editar el riesgo Intolerable y no la repite en uno distinto", () => {
    const data = workspaceOf({ snapshot: { header, entries: [intolerable("e1", 1), entry({ id: "e2", rowNumber: 2, classification: "moderate" })] } } as unknown as Partial<MiperWorkspace>)
    const current = show("tab=matriz&fila=e1&paso=evaluacion", data)
    expect(within(screen.getByRole("alert")).getByText("Riesgo Intolerable", { exact: true })).toBeTruthy()
    current.unmount()
    show("tab=matriz&fila=e2&paso=evaluacion", data)
    expect(screen.queryByRole("alert")).toBeNull()
  })
})

describe("MiperWorkspaceView — plural de observaciones por responder", () => {
  const obs = (id: string) => ({ id, entryId: null, status: "open", body: "Revisar", authorName: "Rev", responderName: null, createdAt: "2026-10-01T10:00:00Z", respondedAt: null, response: null }) as unknown as MiperWorkspace["observations"][number]
  const responder: WorkspaceMode = { ...editMode, canRespond: true }
  it.each([[1, "Tienes 1 observación por responder"], [2, "Tienes 2 observaciones por responder"]])("%i abiertas", (n, text) => {
    show("tab=revision", workspaceOf({ observations: Array.from({ length: n }, (_, i) => obs(`o${i}`)) }), responder)
    expect(screen.getByText(text)).toBeTruthy()
  })
})

describe("MiperWorkspaceView — pestaña Resumen (Fase B)", () => {
  it("la matriz sigue siendo la pestaña por defecto; Resumen va primero en la tira", () => {
    show("")
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Inicio", "Riesgos", "Plan de medidas", "Revisión", "Historial"])
    expect(screen.getByRole("tab", { name: "Inicio", selected: false })).toBeTruthy()
    expect(screen.getByRole("tab", { name: "Riesgos", selected: true })).toBeTruthy()
  })

  it("con ?tab=resumen muestra las cuatro cifras y la completitud por actividad", () => {
    show("tab=resumen")
    expect(screen.getByRole("tab", { name: "Inicio", selected: true })).toBeTruthy()
    expect(screen.getByText("Datos completos")).toBeTruthy()
    expect(screen.getByRole("progressbar", { name: /^Transporte: / })).toBeTruthy()
  })

  it("Inicio: el acceso a datos pendientes limpia filtros y no se confunde con completos", () => {
    show("tab=resumen&buscar=x")
    expect(screen.getByText("Faltan datos en 1 riesgo")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Continuar completando" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ver riesgos con datos pendientes" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ver riesgos con datos pendientes" }).getAttribute("href")).toBe("/prevencion/miper/m1?completitud=pendientes")
  })
})

describe("MiperWorkspaceView — programa por props (Fase E)", () => {
  it("el Resumen muestra el avance de program.progress", () => {
    show("tab=resumen", workspaceOf(), editMode, programOf({ progress: { done: 1, late: 0, pending: 1, overdue: 0, failed: 0, planned: 2, ratio: 0.5 } }))
    expect(screen.getByRole("link", { name: /^Avance del plan/ })).toHaveTextContent("50%")
  })

  it("con ?actividad= la pestaña activa es Programa", () => {
    const action = { id: "a1", actionNumber: 1, status: "active", occurrences: [], controls: [], progress: NO_PROGRESS } as unknown as ProgramWorkspace["actions"][number]
    const programHeader = { id: "p1", version: 1 } as unknown as NonNullable<ProgramWorkspace["program"]>
    show("actividad=a1", workspaceOf(), editMode, programOf({ program: programHeader, actions: [action] }))
    expect(screen.getByRole("tab", { name: "Plan de medidas", selected: true })).toBeTruthy()
    expect(screen.getByText("detalle a1")).toBeTruthy()
  })
})

describe("MiperWorkspaceView — «Elaboró» y «Cambiar de faena» (Fase B)", () => {
  const elaboro = () => screen.getByText(/^Elaboró /).textContent
  const round = { id: "r1", stage: "technical", roundNumber: 1, openedAt: null, submittedByUserId: "u2", submittedByName: "Ana Pérez", submittedAt: "2026-10-01T15:00:00.000Z", snapshot: { header, entries: [entry()] } }
  const version = { id: "v1", versionNumber: 1, approvedAt: "2026-09-01T00:00:00.000Z", changeSummary: "Emisión", approverName: "Legal", technicalReviewerName: "Jefa", elaboratedByName: "Luis Soto" }

  it("con una ronda abierta, «Elaboró» es quien la envió", () => {
    show("", workspaceOf({ openRound: round, versions: [version] } as unknown as Partial<MiperWorkspace>))
    expect(elaboro()).toContain("Ana Pérez")
  })

  it("con una ronda abierta sin nombre de quien la envió, no cae en el autor de la versión anterior (sería otra persona)", () => {
    show("", workspaceOf({ openRound: { ...round, submittedByName: null }, versions: [version] } as unknown as Partial<MiperWorkspace>))
    expect(screen.queryByText((_, node) => node?.tagName === "DT" && node.textContent?.trim() === "Elaboró")).toBeNull()
    expect(screen.queryByText(/Luis Soto/)).toBeNull()
  })

  it("sin ronda abierta, quien elaboró la última versión aprobada", () => {
    show("", workspaceOf({ versions: [version] } as unknown as Partial<MiperWorkspace>))
    expect(elaboro()).toContain("Luis Soto")
  })

  it("sin ronda ni versión aprobada no hay «Elaboró»", () => {
    show("")
    expect(screen.queryByText((_, node) => node?.tagName === "DT" && node.textContent?.trim() === "Elaboró")).toBeNull()
  })

  it("la cabecera ofrece «Cambiar de faena» sin pedir la lista al pintarse", () => {
    show("")
    expect(screen.getByRole("button", { name: "Cambiar de faena" })).toBeTruthy()
    expect(listMiperWorksiteTargetsAction).not.toHaveBeenCalled()
  })

  it("«Cambiar de faena» marca «(actual)» la faena de ESTA MIPER aunque la principal de la faena sea otra (la vigente 2026 con un borrador 2027)", async () => {
    // La lista trae la MIPER principal de cada faena: la de Planta es el borrador 2027 (m2), no la que se mira (m1).
    listMiperWorksiteTargetsAction.mockResolvedValue({ ok: true, data: { targets: [
      { worksiteId: "ws1", worksiteName: "Planta", matrixId: "m2", period: 2027 },
      { worksiteId: "ws2", worksiteName: "Mina", matrixId: "m3", period: 2026 },
    ] } })
    show("", workspaceOf({ matrix: { id: "m1", version: 3, status: "published", reviewState: "none", isLegacy: false, worksiteId: "ws1", worksiteName: "Planta", period: 2026 } } as unknown as Partial<MiperWorkspace>))
    fireEvent.keyDown(screen.getByRole("button", { name: "Cambiar de faena" }), { key: "Enter" })
    // Sin período: «Planta · 2027 (actual)» nombraba el borrador 2027 estando en la vigente 2026.
    expect(await screen.findByRole("menuitem", { name: "Planta (actual)" })).toHaveAttribute("aria-disabled", "true")
    expect(screen.queryByRole("menuitem", { name: /2027 \(actual\)/ })).toBeNull()
    expect(screen.getByRole("menuitem", { name: "Mina · 2026" })).not.toHaveAttribute("aria-disabled")
  })
})


describe("MiperWorkspaceView — presentación explícita", () => {
  it("vista=resultados lista todos los riesgos sin fingir un filtro", () => {
    show("vista=resultados")
    expect(screen.getByRole("heading", { level: 2, name: "Lista de riesgos" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Lista de riesgos", pressed: true })).toBeTruthy()
    expect(screen.getByText("1 riesgo en toda la matriz")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Seleccionar riesgos" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Limpiar filtros" })).toBeNull()
  })
  it("el editor conserva contexto y retira las acciones y pestañas del documento", () => {
    show("fila=e1")
    expect(screen.queryByRole("tab", { name: "Inicio" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Nueva tarea" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Cambiar de faena" })).toBeNull()
  })
})

describe("MiperWorkspaceView — cobertura, puestos y relojes (RIE-01, RIE-02, RIE-09)", () => {
  it("Inicio trae «Cobertura de la MIPER» con lo que falta y, sin ella, la pantalla es la de antes", () => {
    show("tab=resumen", workspaceOf(), editMode, programOf(), coverageOf())
    expect(screen.getByRole("heading", { level: 2, name: "Cobertura de la MIPER" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Crear la tarea: Administrativo" })).toBeTruthy()
  })
  it("sin cobertura no hay tarjeta ni «Por puesto»", () => {
    show("tab=resumen")
    expect(screen.queryByText("Cobertura de la MIPER")).toBeNull()
    cleanup()
    show("vista=puesto")
    expect(screen.queryByRole("button", { name: "Por puesto" })).toBeNull()
  })
  it("«Crear la tarea» abre «Nueva tarea» con el cargo precargado", () => {
    show("tab=resumen", workspaceOf(), editMode, programOf(), coverageOf())
    fireEvent.click(screen.getByRole("button", { name: "Crear la tarea: Administrativo" }))
    const dialog = screen.getByRole("dialog", { name: "Nueva tarea" })
    expect((within(dialog).getByRole("combobox", { name: "Puesto de trabajo" }) as HTMLInputElement).value).toBe("Administrativo")
  })
  it("una MIPER en revisión ve la cobertura en solo lectura: sin «Crear la tarea»", () => {
    show("tab=resumen", workspaceOf(), { ...editMode, canEdit: false, canReviewTechnical: true }, programOf(), coverageOf())
    expect(screen.getByRole("heading", { level: 2, name: "Cobertura de la MIPER" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Crear la tarea/ })).toBeNull()
  })
  it("?vista=puesto abre la tercera presentación con el puesto, su cargo y los cargos sin evaluar", () => {
    show("vista=puesto", workspaceOf(), editMode, programOf(), coverageOf())
    expect(screen.getByRole("button", { name: "Por puesto", pressed: true })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 3, name: "Conductor" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 3, name: "Cargos de la nómina sin evaluar" })).toBeTruthy()
    expect(screen.queryByRole("heading", { level: 3, name: "Transporte" })).toBeNull()
  })
  it("el encabezado dice hasta cuándo está vigente y cuántos días quedan para actualizar el programa", () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-09T15:00:00.000Z"))
    try {
      show("", workspaceOf(), editMode, programOf(), coverageOf({ reviewDueAt: "2027-12-09", programDueAt: "2027-01-08" }))
      expect(screen.getByText(/Vigente hasta 09-12-2027 · Programa por actualizar antes del 08-01-2027 \(quedan 30 días\)/)).toBeTruthy()
    } finally { vi.useRealTimers() }
  })
  it("con un riesgo abierto el encabezado vuelve al rótulo del documento, sin relojes", () => {
    show("fila=e1", workspaceOf(), editMode, programOf(), coverageOf({ reviewDueAt: "2027-12-09" }))
    expect(screen.queryByText(/Vigente hasta/)).toBeNull()
  })
})
