// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"

/**
 * Atajos de folio de la paleta de comandos (auditoría de encontrabilidad 2026-11-26): `OT-`, `MP-`, `MC-` y `NP-`
 * saltan a `/mantencion/ir?folio=…`, que resuelve el folio en el servidor. Se ofrecen sólo a quien ve la lista
 * correspondiente en el menú (los destinos que la paleta ya filtra por permiso y por módulos habilitados).
 * Además encuentra equipos por su código o patente (Ka-140) entre las fichas que la persona puede abrir.
 */

const push = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

import { CommandPalette, codeShortcutsFor } from "./command-palette"
import { consumePendingOpen, requestOpenCommandPalette } from "./command-palette-events"

const EQUIPOS = [
  {
    id: "v-ka-140",
    label: "KA-140",
    code: "KA-140",
    plate: "RZDR-45",
    description: "Camión · Scania P 410 B",
    worksiteName: "Biodiversa",
    retired: false,
  },
]

const fetchMock = vi.fn()

function conQuery(ui: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
}

function sessionWith(permissions: string[]): Session {
  return {
    expires: "2030-01-01T00:00:00.000Z",
    user: { id: "u-1", name: "Prueba", email: "prueba@test.cl", roles: [], permissions, worksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true, isGlobal: true },
  }
}

const OT = ["mant:ot:view_worksite"]
const REGISTROS = ["mant:records:view_worksite"]
const NOTAS = ["mant:np:view_worksite"]

/** Abre la paleta como lo hace el botón «Ir a…» y deja el cuadro de búsqueda a mano. */
async function abrir(session: Session, props: { enabledModuleIds?: string[]; disabledSubmoduleHrefs?: string[] } = {}) {
  render(conQuery(<CommandPalette session={session} {...props} />))
  act(() => { requestOpenCommandPalette() })
  return screen.findByRole("combobox", { name: "Buscar páginas" })
}

const escribir = (input: HTMLElement, texto: string) => fireEvent.change(input, { target: { value: texto } })
/** La fila resultado de la paleta: su nombre accesible trae también el contexto («Control operacional · Mantención»). */
const opcion = (nombre: string | RegExp) =>
  screen.queryByRole("option", { name: typeof nombre === "string" ? new RegExp(nombre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : nombre })
/** El clic va al botón de la fila: la opción es el contenedor que anuncia el lector de pantalla. */
const pulsar = (fila: HTMLElement) => fireEvent.click(within(fila).getByRole("button"))

beforeEach(() => {
  // jsdom no trae `scrollIntoView`; la paleta lo usa para seguir la fila resaltada.
  Element.prototype.scrollIntoView = vi.fn()
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ vehicles: EQUIPOS }) })
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  cleanup()
  consumePendingOpen()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe("atajos de folio de Mantención", () => {
  it.each([
    ["ot-bio-0001", OT, "Abrir la orden de trabajo OT-BIO-0001", "/mantencion/ir?folio=OT-BIO-0001"],
    ["MP-STF-0147", REGISTROS, "Abrir el registro firmado MP-STF-0147", "/mantencion/ir?folio=MP-STF-0147"],
    ["mc-stf-0002", REGISTROS, "Abrir el registro firmado MC-STF-0002", "/mantencion/ir?folio=MC-STF-0002"],
    ["np-2026-0007", NOTAS, "Abrir la nota de pedido NP-2026-0007", "/mantencion/ir?folio=NP-2026-0007"],
  ])("«%s» ofrece saltar al folio, en mayúsculas, a quien ve su lista", async (escrito, permisos, rotulo, destino) => {
    const input = await abrir(sessionWith(permisos))
    escribir(input, `  ${escrito}  `)
    const salto = opcion(rotulo)
    expect(salto).toBeTruthy()
    // Dice dónde está: el área y el grupo del menú.
    expect(salto!.textContent).toContain("Control operacional · Mantención")
    pulsar(salto!)
    expect(push).toHaveBeenCalledWith(destino, { transitionTypes: ["navegar"] })
  })

  it("Enter sobre el atajo (primera fila) abre el folio, sin tocar el ratón", async () => {
    const input = await abrir(sessionWith(OT))
    escribir(input, "OT-BIO-0001")
    fireEvent.keyDown(input, { key: "Enter" })
    expect(push).toHaveBeenCalledWith("/mantencion/ir?folio=OT-BIO-0001", { transitionTypes: ["navegar"] })
  })

  it("cada atajo se ofrece sólo a quien ve la lista correspondiente", async () => {
    const input = await abrir(sessionWith(OT))
    escribir(input, "MP-STF-0147")
    expect(opcion(/Abrir el registro firmado/)).toBeNull()
    escribir(input, "NP-2026-0007")
    expect(opcion(/Abrir la nota de pedido/)).toBeNull()
    escribir(input, "OT-BIO-0001")
    expect(opcion(/Abrir la orden de trabajo/)).toBeTruthy()
  })

  it("quien no ve nada de Mantención no recibe ningún atajo de folio, pero conserva los de Solicitudes y Compras", async () => {
    const input = await abrir(sessionWith([]))
    for (const folio of ["OT-BIO-0001", "MP-STF-0147", "MC-STF-0002", "NP-2026-0007"]) {
      escribir(input, folio)
      expect(opcion(/Abrir (la|el) /), folio).toBeNull()
    }
    escribir(input, "SOL-2026-0001")
    expect(opcion('Buscar "SOL-2026-0001" en Solicitudes')).toBeTruthy()
    escribir(input, "OC-2026-0001")
    expect(opcion('Buscar "OC-2026-0001" en Compras')).toBeTruthy()
  })

  it("un submódulo apagado por interruptor no ofrece su atajo aunque la persona tenga el permiso", async () => {
    const input = await abrir(sessionWith([...OT, ...REGISTROS]), { disabledSubmoduleHrefs: ["/mantencion/ot"] })
    escribir(input, "OT-BIO-0001")
    expect(opcion(/Abrir la orden de trabajo/)).toBeNull()
    escribir(input, "MP-STF-0147")
    expect(opcion(/Abrir el registro firmado/)).toBeTruthy()
  })

  it("un módulo apagado tampoco ofrece el atajo", async () => {
    const input = await abrir(sessionWith(OT), { enabledModuleIds: ["flota"] })
    escribir(input, "OT-BIO-0001")
    expect(opcion(/Abrir la orden de trabajo/)).toBeNull()
  })

  it("sin el guion y algo después, «ot» o «np» son pedazos de palabras y no un folio", async () => {
    const input = await abrir(sessionWith([...OT, ...NOTAS, ...REGISTROS]))
    for (const texto of ["ot", "OT-", "mp", "np", "mc-", "otros", "npm"]) {
      escribir(input, texto)
      expect(opcion(/Abrir (la|el) /), texto).toBeNull()
    }
  })

  it("«Ir a…» sigue encontrando las páginas del menú por su nombre", async () => {
    const input = await abrir(sessionWith(OT))
    escribir(input, "órdenes")
    const salto = opcion(/Órdenes de trabajo/)
    expect(salto).toBeTruthy()
    pulsar(salto!)
    expect(push).toHaveBeenCalledWith("/mantencion/ot", { transitionTypes: ["navegar"] })
  })

  it("el cuadro de búsqueda cuenta qué folios entiende", async () => {
    const input = await abrir(sessionWith(OT))
    const pista = input.getAttribute("placeholder") ?? ""
    for (const prefijo of ["SOL-", "OC-", "OT-", "MP-", "MC-", "NP-"]) expect(pista).toContain(prefijo)
  })
})

// UIUX-52: el resaltado era un `data-active` que ningún lector de pantalla veía.
describe("la paleta anuncia el resultado activo", () => {
  it("el buscador es un combobox que apunta al listbox y a la opción activa", async () => {
    const input = await abrir(sessionWith(OT))

    expect(input).toHaveAttribute("role", "combobox")
    expect(input).toHaveAttribute("aria-expanded", "true")
    const listbox = screen.getByRole("listbox", { name: "Resultados" })
    expect(input).toHaveAttribute("aria-controls", listbox.id)

    const activa = document.getElementById(input.getAttribute("aria-activedescendant")!)!
    expect(activa).toHaveAttribute("role", "option")
    expect(activa).toHaveAttribute("aria-selected", "true")

    fireEvent.keyDown(input, { key: "ArrowDown" })
    const siguiente = document.getElementById(input.getAttribute("aria-activedescendant")!)!
    expect(siguiente).not.toBe(activa)
    expect(siguiente).toHaveAttribute("aria-selected", "true")
    expect(activa).toHaveAttribute("aria-selected", "false")
  })

  it("anuncia cuántos resultados hay y avisa cuando no hay ninguno", async () => {
    const input = await abrir(sessionWith(OT))
    expect(screen.getByRole("status")).toHaveTextContent(/^\d+ resultados?\.$/)

    escribir(input, "zzzzqq")
    expect(screen.getByRole("status")).toHaveTextContent("Sin resultados para “zzzzqq”.")
    expect(input).toHaveAttribute("aria-expanded", "false")
    expect(input).not.toHaveAttribute("aria-activedescendant")
  })
})

describe("codeShortcutsFor", () => {
  const destinos = (...hrefs: string[]) => hrefs.map((href) => ({ href }))

  it("sin el destino del menú no hay atajo; con él, uno por folio", () => {
    expect(codeShortcutsFor("OT-BIO-0001", destinos("/dashboard"))).toEqual([])
    const [atajo, ...otros] = codeShortcutsFor("ot-bio-0001", destinos("/mantencion/ot"))
    expect(otros).toEqual([])
    expect(atajo).toMatchObject({ href: "/mantencion/ir?folio=OT-BIO-0001", label: "Abrir la orden de trabajo OT-BIO-0001", areaLabel: "Control operacional", groupLabel: "Mantención" })
  })

  it("el folio viaja codificado y sin espacios a los lados", () => {
    const [atajo] = codeShortcutsFor("  np-2026/0007 ", destinos("/mantencion/notas-pedido"))
    expect(atajo?.href).toBe("/mantencion/ir?folio=NP-2026%2F0007")
  })

  it("Solicitudes y Compras se ofrecen a todos, como antes", () => {
    expect(codeShortcutsFor("SOL-1", []).map((atajo) => atajo.areaLabel)).toEqual(["Adquisiciones"])
    expect(codeShortcutsFor("OC-1", []).map((atajo) => atajo.areaLabel)).toEqual(["Adquisiciones"])
  })
})

describe("abrir la paleta desde fuera", () => {
  it("el evento del botón «Ir a…» abre la paleta", async () => {
    render(conQuery(<CommandPalette session={sessionWith([])} />))
    expect(screen.queryByRole("combobox", { name: "Buscar páginas" })).toBeNull()
    act(() => { requestOpenCommandPalette() })
    expect(await screen.findByRole("combobox", { name: "Buscar páginas" })).toBeTruthy()
  })

  it("una petición hecha antes de que cargara la paleta (React.lazy) se atiende al montarse", async () => {
    requestOpenCommandPalette()
    render(conQuery(<CommandPalette session={sessionWith([])} />))
    expect(await screen.findByRole("combobox", { name: "Buscar páginas" })).toBeTruthy()
    // Ya atendida: no queda pendiente para abrirla otra vez.
    expect(consumePendingOpen()).toBe(false)
  })

  it("Ctrl+K sigue abriéndola", async () => {
    render(conQuery(<CommandPalette session={sessionWith([])} />))
    fireEvent.keyDown(window, { key: "k", ctrlKey: true })
    expect(await screen.findByRole("combobox", { name: "Buscar páginas" })).toBeTruthy()
  })
})

describe("equipos en «Ir a…»", () => {
  const FLOTA = ["flota:view"]

  it("con permiso de Flota, «ka 140» ofrece KA-140 primero, con su descripción y su faena, y Enter abre su ficha", async () => {
    const input = await abrir(sessionWith(FLOTA))
    escribir(input, "ka 140")
    await vi.waitFor(() => expect(opcion(/KA-140/)).toBeTruthy())

    const fila = opcion(/KA-140/)!
    expect(screen.getAllByRole("option")[0]).toBe(fila)
    expect(fila.textContent).toContain("Camión · Scania P 410 B")
    expect(fila.textContent).toContain("RZDR-45")
    expect(fila.textContent).toContain("Biodiversa")
    expect(fila.querySelector(".font-mono")).toBeTruthy()

    fireEvent.keyDown(input, { key: "Enter" })
    expect(push).toHaveBeenCalledWith("/flota/v-ka-140", { transitionTypes: ["navegar"] })
  })

  it("sin permiso de ninguna de las tres áreas no se pide nada al servidor", async () => {
    const input = await abrir(sessionWith([]))
    escribir(input, "KA-140")
    await act(async () => {})
    expect(fetchMock).not.toHaveBeenCalled()
    expect(opcion(/KA-140/)).toBeNull()
  })

  it("«cargas» no lista equipos aunque la consulta ya trajo KA-140", async () => {
    const input = await abrir(sessionWith(FLOTA))
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    await act(async () => {})
    escribir(input, "cargas")
    expect(opcion(/KA-140/)).toBeNull()
  })

  it("mientras carga dice «Buscando equipos…»", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}))
    const input = await abrir(sessionWith(FLOTA))
    escribir(input, "KA-140")
    expect(screen.getByRole("status")).toHaveTextContent("Buscando equipos…")
  })

  it("si falla la consulta lo dice y los atajos de folio siguen funcionando", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: "caída" }) })
    const input = await abrir(sessionWith([...FLOTA, ...OT]))

    escribir(input, "KA-140")
    expect(await screen.findByText("No se pudo buscar equipos. Inténtalo de nuevo.")).toBeTruthy()

    escribir(input, "OT-BIO-0001")
    const salto = opcion(/Abrir la orden de trabajo/)
    expect(salto).toBeTruthy()
    fireEvent.keyDown(input, { key: "Enter" })
    expect(push).toHaveBeenCalledWith("/mantencion/ir?folio=OT-BIO-0001", { transitionTypes: ["navegar"] })
  })
})
