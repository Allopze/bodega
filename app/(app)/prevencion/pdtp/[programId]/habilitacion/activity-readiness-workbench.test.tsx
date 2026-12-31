// @vitest-environment jsdom
/**
 * El defecto que originó el rediseño, convertido en test: el panel anterior
 * mostraba veinte actividades, repetía la misma frase en las catorce filas de
 * un grupo y no ofrecía ninguna acción. En prueba de usabilidad el
 * prevencionista no pudo resolver ninguna.
 */

import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { ShellHeaderProvider, useSafeShellHeader } from "@/components/layout/header-context"

const mockReplace = vi.fn()
let mockSearchParams = new URLSearchParams()
vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
  usePathname: () => "/prevencion/pdtp/p-1/habilitacion",
  useRouter: () => ({ replace: mockReplace, push: vi.fn(), refresh: vi.fn() }),
}))

vi.mock("@/app/(app)/prevencion/inspecciones/actions", () => ({ remindTemplateApprovalAction: vi.fn() }))
vi.mock("@/app/(app)/prevencion/emergencias/actions", () => ({ remindEmergencyPlanApprovalAction: vi.fn() }))

import { ActivityReadinessWorkbench, type ReadinessInstrumentOption, type ReadinessRow } from "./activity-readiness-workbench"
import { READINESS_FORBIDDEN_JARGON } from "./readiness-copy"

const TEMPLATE_OPEN = { kind: "open", href: "/prevencion/inspecciones/plantillas?estado=draft&q=INS-014", label: "Abrir la plantilla" } as const
import { ResolveAction } from "./resolve-action"

function option(over: Partial<ReadinessInstrumentOption> = {}): ReadinessInstrumentOption {
  return { kind: "Plantilla", code: "INS-014", state: "En borrador", resolution: TEMPLATE_OPEN, ...over }
}

function row(over: Partial<ReadinessRow> = {}): ReadinessRow {
  return {
    activityId: `act-${over.n ?? 1}`,
    n: 1,
    activity: "Actividad",
    status: "instrument_required",
    blocks: false,
    reason: "motivo",
    instruments: [option()],
    worksiteNames: null,
    resolution: { kind: "none" },
    ...over,
  }
}

const COURSE_OPEN = { kind: "open", href: "/prevencion/capacitacion", label: "Abrir el control anual" } as const

/** Escribe en el buscador de la barra superior, que es el que filtra la bandeja. */
function TopBarSearch({ value }: { value: string }) {
  const { setSearchQuery } = useSafeShellHeader()
  React.useEffect(() => { setSearchQuery(value) }, [setSearchQuery, value])
  return null
}

/** Las dos filas gemelas del informe real: N°37 y N°38 con texto idéntico. */
const GEMELAS: ReadinessRow[] = [
  row({ n: 37, activity: "Realizar Charlas de Seguridad para reforzar las conductas seguras", instruments: [option({ kind: "Curso", code: "CAP-37", resolution: COURSE_OPEN })], reason: "Curso CAP-37 sin ninguna versión" }),
  row({ n: 38, activity: "Realizar Charlas de Seguridad para reforzar las conductas seguras", instruments: [option({ kind: "Curso", code: "CAP-38", resolution: COURSE_OPEN })], reason: "Curso CAP-38 v02 sin publicar" }),
]

afterEach(() => { cleanup(); mockSearchParams = new URLSearchParams(); mockReplace.mockClear() })

/* La bandeja renderiza la tabla y las tarjetas a la vez y deja que el CSS
 * esconda una (mismo patrón que `/pendientes`). En un navegador `display:none`
 * las saca del árbol de accesibilidad; en jsdom no hay CSS, así que las
 * consultas se acotan a la vista que se está afirmando. */
const table = () => within(screen.getByRole("table"))

describe("ActivityReadinessWorkbench", () => {
  it("dos filas del mismo grupo con instrumentos distintos muestran motivos distintos", () => {
    render(<ActivityReadinessWorkbench rows={GEMELAS} total={81} ready={67} />)
    expect(table().getByText("Curso CAP-37 sin ninguna versión")).toBeDefined()
    expect(table().getByText("Curso CAP-38 v02 sin publicar")).toBeDefined()
  })

  it("la explicación del grupo se muestra una sola vez para N filas", () => {
    render(<ActivityReadinessWorkbench rows={GEMELAS} total={81} ready={67} />)
    const blurb = screen.getAllByText(/La plantilla, el curso o el plan que las respalda existe/)
    expect(blurb).toHaveLength(1)
  })

  it("cada fila tiene una acción y un nombre accesible único", () => {
    render(<ActivityReadinessWorkbench rows={GEMELAS} total={81} ready={67} />)
    // El verbo visible se repite; el nombre accesible no. Con veinte filas, el
    // mismo `aria-label` en todas deja veinte enlaces indistinguibles.
    const labels = table().getAllByRole("link").map((link) => link.getAttribute("aria-label"))
    expect(labels).toHaveLength(2)
    expect(new Set(labels).size).toBe(labels.length)
    expect(labels[0]).toContain("N°37")
  })

  it("con dedo el verbo de la acción se ve sin tener que posar el cursor", () => {
    render(<ResolveAction resolution={{ kind: "open", href: "/x", label: "Abrir en el editor" }} activityLabel="N°1" />)
    expect(screen.getByText("Abrir en el editor").className).toContain("pointer-coarse:opacity-100")
  })

  it("los chips cuentan por vista y escriben la vista en la URL", () => {
    const rows = [
      row({ n: 1, blocks: true, status: "code_gap" }),
      row({ n: 2 }),
      row({ n: 3, status: "segregated_valid", blocks: false }),
    ]
    render(<ActivityReadinessWorkbench rows={rows} total={81} ready={78} />)

    const frenan = screen.getByRole("button", { name: /Frenan la firma/ })
    expect(within(frenan).getByText("1")).toBeDefined()
    expect(frenan.getAttribute("aria-pressed")).toBe("false")

    fireEvent.click(frenan)
    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining("vista=blocking"),
      expect.anything(),
    )
  })

  it("un chip en cero sigue siendo pulsable y explica el cero", () => {
    render(<ActivityReadinessWorkbench rows={[row({ n: 2 })]} total={81} ready={80} />)
    const frenan = screen.getByRole("button", { name: /Frenan la firma/ })
    expect(frenan.hasAttribute("disabled")).toBe(false)
    expect(within(frenan).getByTitle(/Sin actividades en esta vista/)).toBeDefined()
    expect(within(frenan).getByText("0")).toBeDefined()
    fireEvent.click(frenan)
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining("vista=blocking"), expect.anything())
  })

  it("nombre largo se recorta a dos líneas pero conserva el texto completo", () => {
    const largo = "Realizar Charlas de Seguridad para reforzar las conductas seguras. Estas charlas tienen como objetivo generar un espacio de diálogo entre la jefatura y el personal."
    render(<ActivityReadinessWorkbench rows={[row({ n: 37, activity: largo })]} total={81} ready={80} />)
    const cell = table().getByTitle(largo)
    expect(cell.className).toContain("line-clamp-2")
  })

  it("las faenas van al árbol de accesibilidad, no sólo al tooltip", () => {
    render(<ActivityReadinessWorkbench rows={[row({
      n: 84, instruments: [option({ kind: "Plan de emergencia", code: "Sin crear", state: "Sin crear" })],
      worksiteNames: ["Faena Norte", "Faena Sur", "Faena Centro"],
    })]} total={81} ready={80} />)
    expect(table().getByText("3 faenas")).toBeDefined()
    expect(table().getByText("Faena Norte, Faena Sur, Faena Centro")).toBeDefined()
  })

  it("ofrece pedir la aprobación a quien no puede firmar", () => {
    render(<ActivityReadinessWorkbench rows={[row({
      n: 24,
      instruments: [option({ resolution: { kind: "request", target: { kind: "template", templateId: "tpl-1" }, label: "Solicitar aprobación" } })],
    })]} total={81} ready={80} />)
    expect(table().getByRole("button", { name: "Solicitar aprobación" })).toBeDefined()
  })

  it("a quien no puede hacer nada le dice a quién pedírselo, sin un botón muerto", () => {
    render(<ActivityReadinessWorkbench rows={[row({
      n: 24,
      instruments: [option({ resolution: { kind: "blocked", askRoles: ["Jefatura de Prevención"], permissionLabel: "registrar inspecciones" } })],
    })]} total={81} ready={80} />)
    expect(table().getByText("Pídeselo a Jefatura de Prevención")).toBeDefined()
    // Un botón gris en una lista de triage se lee como "roto" y no dice qué hacer.
    expect(screen.queryByRole("button", { name: /Aprobar/ })).toBeNull()
  })

  it("anuncia el conteo visible para quien navega con lector de pantalla", () => {
    render(<ActivityReadinessWorkbench rows={GEMELAS} total={81} ready={67} />)
    expect(screen.getByRole("status").textContent).toBe("Mostrando 2 de 2 actividades.")
  })

  it("con filtros que no dejan nada, ofrece limpiarlos en vez de una lista vacía muda", () => {
    mockSearchParams = new URLSearchParams("faena=Faena%20Inexistente")
    render(<ActivityReadinessWorkbench rows={GEMELAS} total={81} ready={67} />)
    expect(screen.getByText("No hay actividades con estos filtros")).toBeDefined()
    // Hay dos salidas a propósito: la de la barra de filtros y la del propio
    // estado vacío, que es donde el usuario está mirando cuando se queda sin
    // resultados.
    expect(screen.getAllByRole("button", { name: /Limpiar filtros/ }).length).toBeGreaterThanOrEqual(1)
  })

  it("sin filas muestra el estado de éxito, no una tabla vacía", () => {
    render(<ActivityReadinessWorkbench rows={[]} total={81} ready={81} />)
    expect(screen.getByText("Todo listo")).toBeDefined()
  })

  it("no muestra jerga interna en ninguna parte", () => {
    const { container } = render(<ActivityReadinessWorkbench
      rows={[row({ n: 1, blocks: true, status: "code_gap" }), row({ n: 2 }), row({ n: 3, status: "segregated_valid" })]}
      total={81} ready={78}
    />)
    const text = (container.textContent ?? "").toLocaleLowerCase("es-CL")
    for (const term of READINESS_FORBIDDEN_JARGON) {
      expect(text, term).not.toContain(term)
    }
  })

  it("la tabla declara en su caption el orden que realmente aplica", () => {
    render(<ActivityReadinessWorkbench rows={GEMELAS} total={81} ready={67} />)
    expect(screen.getByText(/ordenadas por gravedad y número/i)).toBeDefined()
  })

  describe("varias alternativas en una misma fila (antes sólo se veía la primera)", () => {
    const ALTERNATIVAS = row({
      n: 63,
      activity: "Capacitar en el uso de extintores",
      instruments: [
        option({ kind: "Plantilla", code: "INS-014", state: "En borrador" }),
        option({ kind: "Actividad del catálogo", code: "CAP-63", state: "Dada de baja", resolution: COURSE_OPEN }),
      ],
      reason: "Plantilla y Actividad del catálogo: resolver cualquiera habilita la actividad",
    })

    it("muestra TODAS las alternativas y dice que basta una", () => {
      render(<ActivityReadinessWorkbench rows={[ALTERNATIVAS]} total={81} ready={80} />)
      expect(table().getByText("Basta resolver una:")).toBeDefined()
      expect(table().getByText("INS-014")).toBeDefined()
      expect(table().getByText("CAP-63")).toBeDefined()
      expect(table().getByText("Plantilla")).toBeDefined()
      expect(table().getByText("Actividad del catálogo")).toBeDefined()
    })

    it("cada alternativa trae su propia acción, con el verbo visible y un nombre accesible distinto", () => {
      render(<ActivityReadinessWorkbench rows={[ALTERNATIVAS]} total={81} ready={80} />)
      const links = table().getAllByRole("link")
      expect(links).toHaveLength(2)
      const names = links.map((link) => link.getAttribute("aria-label"))
      expect(new Set(names).size).toBe(2)
      expect(names[0]).toContain("Plantilla INS-014")
      expect(names[1]).toContain("Actividad del catálogo CAP-63")
      // Con una sola acción el verbo aparece al enfocar; con varias, una flecha sola no dice cuál es cuál.
      expect(table().getByText("Abrir la plantilla").className).not.toContain("opacity-0")
      expect(links[0]!.getAttribute("href")).toContain("/prevencion/inspecciones/plantillas")
      expect(links[1]!.getAttribute("href")).toBe("/prevencion/capacitacion")
    })

    it("el filtro de tipo considera todas las alternativas, no sólo la primera", () => {
      mockSearchParams = new URLSearchParams("tipo=Actividad%20del%20cat%C3%A1logo")
      render(<ActivityReadinessWorkbench rows={[ALTERNATIVAS, row({ n: 5, activity: "Otra" })]} total={81} ready={79} />)
      expect(table().getByText("Capacitar en el uso de extintores")).toBeDefined()
      expect(table().queryByText("Otra")).toBeNull()
    })

    it("el buscador encuentra la fila por el código de cualquier alternativa", () => {
      render(
        <ShellHeaderProvider>
          <TopBarSearch value="CAP-63" />
          <ActivityReadinessWorkbench rows={[ALTERNATIVAS, row({ n: 5, activity: "Otra", instruments: [option({ code: "INS-001" })] })]} total={81} ready={79} />
        </ShellHeaderProvider>,
      )
      expect(table().getByText("Capacitar en el uso de extintores")).toBeDefined()
      expect(table().queryByText("Otra")).toBeNull()
    })
  })

  describe("«Pendientes de vinculación» (link_required)", () => {
    const VINCULAR = row({
      n: 12,
      activity: "Capacitar a conductores",
      status: "link_required",
      instruments: [],
      reason: "Pendiente de vinculación: falta elegir un curso.",
      resolution: { kind: "open", href: "/prevencion/pdtp/p-1/habilitacion?pestana=actividades&actividad=act-12", label: "Vincular un instrumento" },
    })

    it("es un grupo propio, sin frenar la firma, con su explicación una sola vez", () => {
      render(<ActivityReadinessWorkbench rows={[VINCULAR, row({ n: 13, status: "link_required", instruments: [], activity: "Otra", reason: "falta", resolution: VINCULAR.resolution })]} total={81} ready={79} />)
      expect(screen.getAllByText("Pendientes de vinculación")).toHaveLength(1)
      expect(screen.getAllByText(/Se acreditan con un instrumento del submódulo/)).toHaveLength(1)
      // No es de la vista «Frenan la firma».
      const frenan = screen.getByRole("button", { name: /Frenan la firma/ })
      expect(within(frenan).getByText("0")).toBeDefined()
    })

    it("la acción lleva al Centro, sobre la actividad", () => {
      render(<ActivityReadinessWorkbench rows={[VINCULAR]} total={81} ready={80} />)
      const link = table().getByRole("link", { name: /Vincular un instrumento · N°12/ })
      expect(link.getAttribute("href")).toBe("/prevencion/pdtp/p-1/habilitacion?pestana=actividades&actividad=act-12")
    })

    it("se ordena antes que «Sin declarar» y que «Con el instrumento sin aprobar»", () => {
      render(<ActivityReadinessWorkbench
        rows={[
          row({ n: 1, status: "instrument_required" }),
          row({ n: 2, status: "config_required", instruments: [], reason: "x", resolution: { kind: "none" } }),
          row({ n: 3, status: "link_required", instruments: [], reason: "y", resolution: { kind: "none" } }),
        ]}
        total={81} ready={78}
      />)
      const headers = screen.getAllByRole("columnheader", { name: /Pendientes de vinculación|Sin declarar en la faena|Con el instrumento sin aprobar/ })
      expect(headers.map((header) => header.textContent)).toEqual([
        expect.stringContaining("Pendientes de vinculación"),
        expect.stringContaining("Sin declarar en la faena"),
        expect.stringContaining("Con el instrumento sin aprobar"),
      ])
    })
  })
})
