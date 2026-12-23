/**
 * Dos contratos de la página:
 *
 * - «Ver datos» del calendario de cumplimiento ofrece Excel sólo a quien puede exportar capacitación
 *   (`prevention:training:export`): ver el calendario no da la descarga.
 * - UX-01: la lista se pagina y se filtra en el servidor. Lo que la URL dice
 *   (`estado`, `q`, `page`, `faena`, `mes`) es lo que llega a la consulta, y las
 *   celdas del calendario aterrizan en «Todas», no en una pestaña que puede estar vacía.
 * - `?vista=cursos` es otra lectura del módulo: la lista de cursos del año
 *   (paginada y buscada en el servidor), sin tocar el calendario ni la lista de
 *   actividades. Sin `vista`, la página es la de siempre.
 */
import type { ReactNode } from "react"
import { isValidElement } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Button } from "@/components/ui/button"

const session = vi.hoisted(() => ({ permissions: ["prevention:training:view"] as string[] }))
const listPage = vi.hoisted(() => vi.fn())
const listSlots = vi.hoisted(() => vi.fn())
const listCourses = vi.hoisted(() => vi.fn())
const listWorksites = vi.hoisted(() => vi.fn())
const emptyCounts = { all: 0, pending: 0, completed: 0, not_completed: 0, not_applicable: 0 }

vi.mock("next/navigation", () => ({ redirect: (href: string) => { throw new Error(`redirect:${href}`) } }))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: async () => ({ user: { id: "u-1", permissions: session.permissions } }),
  can: (current: { user?: { permissions?: string[] } } | null, permission: string) => Boolean(current?.user?.permissions?.includes(permission)),
}))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "some", ids: ["ws-1"] }) }))
vi.mock("@/lib/services/prevention-training-occurrences", () => ({
  resolveTrainingOccurrenceYear: async () => 2026,
  listTrainingOccurrencesPage: listPage,
  listTrainingOccurrenceWorksites: listWorksites,
  listTrainingComplianceSlots: listSlots,
}))
vi.mock("@/lib/services/prevention-program-slots", () => ({
  resolveProgramActivationPeriods: async (ids: string[]) => new Map(ids.map((id) => [id, null])),
}))
// El resto del módulo es lógica pura que el calendario sí usa: sólo se fija «hoy».
vi.mock("@/lib/services/pdtp/period", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/pdtp/period")>()),
  currentPdtpPeriod: () => ({ year: 2026, month: 11, week: 1 }),
}))
vi.mock("@/components/prevention/program-compliance-section", () => ({ ProgramComplianceSection: () => null }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))
vi.mock("@/components/ui/export-button", () => ({ ExportLink: () => null }))
vi.mock("./training-occurrence-list", () => ({ TrainingOccurrenceList: () => null }))
vi.mock("./course-gaps-section", () => ({ CourseGapsSection: () => null }))
vi.mock("./course-register-dialog", () => ({ CourseRegisterDialog: () => null }))
vi.mock("./courses-view", () => ({ CoursesView: () => null }))
vi.mock("./actions", () => ({ listTrainingCoursesAction: listCourses }))
vi.mock("@/components/prevention/pdtp-scheduled-activity-panel-server", () => ({ PdtpScheduledActivityPanelServer: () => null }))

import CapacitacionPage from "./page"
import { ProgramComplianceSection } from "@/components/prevention/program-compliance-section"
import { TrainingOccurrenceList } from "./training-occurrence-list"
import { CourseGapsSection } from "./course-gaps-section"
import { CourseRegisterDialog } from "./course-register-dialog"
import { CoursesView } from "./courses-view"
import { TrainingViewSwitch } from "./training-view-switch"
import { PageHeader } from "@/components/ui/page-header"

beforeEach(() => {
  listWorksites.mockReset()
  listWorksites.mockResolvedValue([{ id: "ws-1", name: "Faena Uno", isActive: true }, { id: "ws-9", name: "Faena cerrada", isActive: false }])
  listCourses.mockReset()
  listCourses.mockResolvedValue({ ok: true, data: { items: [], page: 1, hasMore: false } })
  listPage.mockReset()
  listPage.mockResolvedValue({ rows: [], total: 0, counts: emptyCounts })
  listSlots.mockReset()
  listSlots.mockResolvedValue([])
})
afterEach(() => { session.permissions = ["prevention:training:view"] })

function findElement(node: ReactNode, type: unknown): { props: Record<string, unknown> } | null {
  if (!isValidElement(node)) return null
  if (node.type === type) return node as unknown as { props: Record<string, unknown> }
  const children = (node.props as { children?: ReactNode }).children
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = findElement(child as ReactNode, type)
    if (found) return found
  }
  return null
}

async function calendarSection() {
  const tree = await CapacitacionPage({ searchParams: Promise.resolve({}) })
  const section = findElement(tree, ProgramComplianceSection)
  if (!section) throw new Error("no se encontró el calendario de cumplimiento")
  return section
}

describe("/prevencion/capacitacion · «Ver datos» → Excel", () => {
  it("quien sólo puede ver no recibe la descarga", async () => {
    expect((await calendarSection()).props.excel).toBeUndefined()
  })

  it("con `prevention:training:export` el calendario ofrece Excel con ese permiso", async () => {
    session.permissions = ["prevention:training:view", "prevention:training:export"]
    expect((await calendarSection()).props.excel).toEqual({ permission: "prevention:training:export" })
  })
})

type PageParams = Record<string, string | string[] | undefined>

async function listProps(params: PageParams = {}) {
  const tree = await CapacitacionPage({ searchParams: Promise.resolve(params) })
  const list = findElement(tree, TrainingOccurrenceList)
  if (!list) throw new Error("no se encontró la lista de capacitación")
  return list.props
}

async function redirectedTo(params: PageParams) {
  try {
    await CapacitacionPage({ searchParams: Promise.resolve(params) })
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  return null
}

describe("/prevencion/capacitacion · el contrato de la URL", () => {
  it("sin `estado` la vista es «Pendientes» de todo el año, 25 por página", async () => {
    await listProps()
    expect(listPage).toHaveBeenCalledTimes(1)
    expect(listPage.mock.calls[0]![1]).toMatchObject({
      year: 2026,
      status: "pending",
      limit: 25,
      offset: 0,
      month: null,
      worksiteId: undefined,
      includeInactiveWorksites: false,
      search: undefined,
    })
  })

  it.each([
    ["hecha", "completed"],
    ["no_hecha", "not_completed"],
    ["no_aplica", "not_applicable"],
    ["todas", "all"],
    ["", "pending"],
  ])("`estado=%s` pide el estado %s", async (estado, status) => {
    await listProps({ estado })
    expect(listPage.mock.calls[0]![1].status).toBe(status)
  })

  it("un `estado` desconocido se normaliza a la URL sin `estado` (y sin `page`), conservando lo demás", async () => {
    expect(await redirectedTo({ estado: "pendiente", faena: "ws-1", year: "2026", page: "3" }))
      .toBe("redirect:/prevencion/capacitacion?faena=ws-1&year=2026")
    expect(await redirectedTo({ estado: "pendiente" })).toBe("redirect:/prevencion/capacitacion")
    expect(listPage).not.toHaveBeenCalled()
  })

  it("`q`, `faena`, `mes` y `page` llegan a la consulta (faena elegida incluye las inactivas)", async () => {
    await listProps({ estado: "todas", q: "  extintor ", faena: "ws-1", mes: "4", page: "3" })
    expect(listPage.mock.calls[0]![1]).toMatchObject({
      status: "all",
      search: "extintor",
      worksiteId: "ws-1",
      includeInactiveWorksites: true,
      month: 4,
      offset: 50,
      limit: 25,
    })
  })

  it("una página fuera de rango se vuelve a pedir acotada a la última", async () => {
    listPage
      .mockResolvedValueOnce({ rows: [], total: 30, counts: { ...emptyCounts, pending: 30, all: 30 } })
      .mockResolvedValueOnce({ rows: [], total: 30, counts: { ...emptyCounts, pending: 30, all: 30 } })
    await listProps({ page: "9" })
    expect(listPage).toHaveBeenCalledTimes(2)
    expect(listPage.mock.calls[0]![1].offset).toBe(200)
    // 30 filas a 25 por página son dos páginas: la última empieza en 25.
    expect(listPage.mock.calls[1]![1].offset).toBe(25)
  })

  it("un número de página absurdo no llega a la base como offset", async () => {
    await listProps({ page: "99999999999999999999" })
    expect(listPage.mock.calls[0]![1].offset).toBeLessThanOrEqual(10_000 * 25)
  })

  it("el calendario manda a «Todas» con faena y mes; quitar el filtro conserva faena y año", async () => {
    session.permissions = ["prevention:training:view"]
    const tree = await CapacitacionPage({ searchParams: Promise.resolve({ faena: "ws-1", estado: "hecha", q: "x", mes: "3", page: "2" }) })
    const section = findElement(tree, ProgramComplianceSection)!
    const hrefFor = section.props.hrefFor as (rowId: string, month: number) => string
    expect(hrefFor("ws-2", 5)).toBe("/prevencion/capacitacion?faena=ws-2&year=2026&mes=5&estado=todas")
    expect(section.props.clearHref).toBe("/prevencion/capacitacion?faena=ws-1&year=2026")
    expect(section.props.selected).toEqual({ rowId: "ws-1", month: 3 })
  })

  it("sin faena no hay celda seleccionada aunque venga `mes`", async () => {
    const tree = await CapacitacionPage({ searchParams: Promise.resolve({ mes: "3" }) })
    expect(findElement(tree, ProgramComplianceSection)!.props.selected).toBeNull()
  })

  it("la lista recibe los contadores del servidor, el rótulo legible del programa y la paginación armada", async () => {
    listPage.mockResolvedValue({ rows: [], total: 40, counts: { all: 90, pending: 40, completed: 30, not_completed: 15, not_applicable: 5 } })
    const props = await listProps({ faena: "ws-1" })
    expect(props.counts).toEqual({ all: 90, pending: 40, completed: 30, not_completed: 15, not_applicable: 5 })
    expect(props.programLabel).toBe("Programa anual 2026 · versión 1")
    expect(props.clearFiltersHref).toBe("/prevencion/capacitacion?faena=ws-1&year=2026")
    expect(props.showAllHref).toBe("/prevencion/capacitacion?faena=ws-1&year=2026&estado=todas")
    expect(isValidElement(props.pagination)).toBe(true)
    // La pantalla tiene dos listas paginadas (las actividades y «personas sin
    // curso»): el landmark de la lista se nombra para no repetir «Paginación».
    expect((props.pagination as { props: { ariaLabel?: string } }).props.ariaLabel).toBe("Paginación de actividades")
  })

  it("`hasProgram` lo decide el alcance completo, no la página: una página vacía con casillas sigue siendo «hay programa»", async () => {
    expect((await listProps()).hasProgram).toBe(false)

    listSlots.mockResolvedValue([
      { worksiteId: "ws-1", worksiteName: "Faena Uno", scheduledMonth: 3, scheduledWeek: 2, status: "pending" },
    ])
    // La página sale vacía (el filtro no deja nada) y aun así el programa existe.
    expect((await listProps({ estado: "hecha" })).hasProgram).toBe(true)
  })

  it("al calendario le llega la activación POR faena, la misma que usa la lista", async () => {
    listSlots.mockResolvedValue([
      { worksiteId: "ws-1", worksiteName: "Faena Uno", scheduledMonth: 3, scheduledWeek: 2, status: "pending" },
    ])
    const props = await listProps()
    expect(props.activationByWorksite).toEqual({ "ws-1": null })
  })
})

describe("/prevencion/capacitacion · personas sin curso del art. 16", () => {
  it("monta la tabla con el alcance de la sesión, la faena de la URL y el permiso de exportar", async () => {
    session.permissions = ["prevention:training:view", "prevention:training:export"]
    const tree = await CapacitacionPage({ searchParams: Promise.resolve({ faena: "ws-1", curso: "vencen" }) })
    const section = findElement(tree, CourseGapsSection)
    expect(section?.props).toMatchObject({
      worksiteId: "ws-1",
      canExport: true,
      access: { userId: "u-1", scope: { mode: "some", ids: ["ws-1"] } },
      params: { faena: "ws-1", curso: "vencen" },
    })
  })

  it("quien sólo puede ver no recibe la exportación", async () => {
    const tree = await CapacitacionPage({ searchParams: Promise.resolve({}) })
    expect(findElement(tree, CourseGapsSection)?.props.canExport).toBe(false)
  })
})

describe("/prevencion/capacitacion · las dos vistas", () => {
  it("el control anual (por defecto) ofrece el selector de vista con «Control anual» activo y el año", async () => {
    const tree = await CapacitacionPage({ searchParams: Promise.resolve({}) })
    expect(findElement(tree, TrainingViewSwitch)?.props).toEqual({ view: "control", year: 2026 })
    expect(listCourses).not.toHaveBeenCalled()
  })

  it("`vista=control` explícito es lo mismo que no pasar nada", async () => {
    await listProps({ vista: "control" })
    expect(listPage).toHaveBeenCalledTimes(1)
    expect(listCourses).not.toHaveBeenCalled()
  })

  it("el botón de registrar sesión del control anual conserva su nombre y recibe el año de los cursos", async () => {
    session.permissions = ["prevention:training:view", "prevention:training:record"]
    const tree = await CapacitacionPage({ searchParams: Promise.resolve({ faena: "ws-1" }) })
    const header = findElement(tree, PageHeader)!
    const dialog = findElement(header.props.actions as ReactNode, CourseRegisterDialog)!
    expect(dialog.props.year).toBe(2026)
    expect(dialog.props.triggerLabel).toBeUndefined()
  })

  async function coursesTree(params: PageParams = { vista: "cursos" }) {
    return CapacitacionPage({ searchParams: Promise.resolve(params) })
  }

  it("`vista=cursos` no consulta el calendario ni la lista de actividades: sólo los cursos del año", async () => {
    await coursesTree()
    expect(listCourses).toHaveBeenCalledWith({ year: 2026, query: undefined, page: 1 })
    expect(listPage).not.toHaveBeenCalled()
    expect(listSlots).not.toHaveBeenCalled()
  })

  it("la búsqueda y la página de la URL llegan a la consulta; la lista recibe lo que el servidor devolvió", async () => {
    session.permissions = ["prevention:training:view", "prevention:training:record"]
    const items = [{ id: "c-1", code: "CUR-001", title: "Primeros auxilios", itemType: "course", audience: "Todo el personal", origin: "user", isActive: true, sessionCount: 2, linkCount: 0 }]
    listCourses.mockResolvedValue({ ok: true, data: { items, page: 3, hasMore: true } })
    const tree = await coursesTree({ vista: "cursos", q: "  auxilios ", page: "3" })
    expect(listCourses).toHaveBeenCalledWith({ year: 2026, query: "auxilios", page: 3 })
    expect(findElement(tree, CoursesView)?.props).toMatchObject({
      courses: items,
      hasMore: true,
      page: 3,
      year: 2026,
      search: "auxilios",
      canRecord: true,
      loadError: null,
      years: expect.arrayContaining([2026]),
    })
  })

  it("el selector de vista marca «Cursos»", async () => {
    expect(findElement(await coursesTree(), TrainingViewSwitch)?.props).toEqual({ view: "cursos", year: 2026 })
  })

  it("con permiso de registrar, «Nuevo curso» abre el alta por URL y «Registrar sesión» queda al lado", async () => {
    session.permissions = ["prevention:training:view", "prevention:training:record"]
    const tree = await coursesTree({ vista: "cursos", faena: "ws-1", q: "alt" })
    const actions = findElement(tree, PageHeader)!.props.actions as ReactNode
    const newCourse = findElement(actions, Button)!
    const link = (newCourse.props.children as { props: { href: string; children: string } })
    expect(link.props.children).toBe("Nuevo curso")
    const params = new URL(link.props.href, "http://x").searchParams
    expect(params.get("nuevo")).toBe("1")
    expect(params.get("vista")).toBe("cursos")
    expect(params.get("q")).toBe("alt")
    const dialog = findElement(actions, CourseRegisterDialog)!
    expect(dialog.props).toMatchObject({ year: 2026, triggerLabel: "Registrar sesión", defaultWorksiteId: "ws-1" })
    // Sólo faenas activas.
    expect(dialog.props.worksites).toEqual([{ id: "ws-1", name: "Faena Uno" }])
  })

  it("quien sólo consulta no recibe acciones de alta", async () => {
    const tree = await coursesTree()
    expect(findElement(tree, PageHeader)!.props.actions).toBeUndefined()
    expect(findElement(tree, CoursesView)!.props.canRecord).toBe(false)
    expect(listWorksites).not.toHaveBeenCalled()
  })

  it("vincular exige registrar capacitación Y administrar el programa preventivo: sólo con los dos se ofrece la acción", async () => {
    session.permissions = ["prevention:training:view", "prevention:training:record"]
    expect(findElement(await coursesTree(), CoursesView)!.props).toMatchObject({ canRecord: true, canLink: false })
    session.permissions = ["prevention:training:view", "prevention:training:record", "prevention:pdtp:program:manage"]
    expect(findElement(await coursesTree(), CoursesView)!.props).toMatchObject({ canRecord: true, canLink: true })
    session.permissions = ["prevention:training:view", "prevention:pdtp:program:manage"]
    expect(findElement(await coursesTree(), CoursesView)!.props).toMatchObject({ canRecord: false, canLink: false })
  })

  it("si el servidor no entrega la lista, la vista lo dice (no un vacío falso)", async () => {
    listCourses.mockResolvedValue({ ok: false, message: "No tienes permisos para realizar esta acción" })
    const props = findElement(await coursesTree(), CoursesView)!.props
    expect(props.courses).toEqual([])
    expect(props.loadError).toBe("No tienes permisos para realizar esta acción")
  })

  it("una página fuera de rango vuelve a la primera conservando la búsqueda", async () => {
    listCourses.mockResolvedValue({ ok: true, data: { items: [], page: 9, hasMore: false } })
    await expect(coursesTree({ vista: "cursos", q: "alt", page: "9" })).rejects.toThrow("redirect:/prevencion/capacitacion?vista=cursos&q=alt")
  })

  it("una página 1 vacía no redirige: es «no hay cursos»", async () => {
    await expect(coursesTree({ vista: "cursos" })).resolves.toBeTruthy()
  })

  it("un `estado` desconocido no redirige en la vista de cursos (no le corresponde)", async () => {
    await expect(coursesTree({ vista: "cursos", estado: "pendiente" })).resolves.toBeTruthy()
  })
})
