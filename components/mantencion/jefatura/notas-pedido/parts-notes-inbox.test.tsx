// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { noteRow } from "./notas-pedido-fixtures"
import {
  ageText, buildPartsNotesTabs, chargesText, defaultInboxTab, exportParamsOf, inboxHref, INBOX_TAB_LABELS, lineActionsCoveredByHeader, lineProgress, NOTE_FILTER_PARAMS, NOTE_STATUS_TEXT, parsePartsNotesQuery, parsePartsNoteFilters, parseQty, pendingLinesText, stageMeta, STATUSES_BY_TAB, isStaleNoteMessage,
} from "./parts-notes-format"

// jsdom no implementa `scrollIntoView`, que Radix Select llama al abrir la lista.
Element.prototype.scrollIntoView = function scrollIntoView() {}

// La bandeja lee la URL con `StageTabs` y `DataTable`; el filtro de faena escribe en ella.
const navigation = vi.hoisted(() => ({ replace: vi.fn(), search: "estado=por_revisar" }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mantencion/notas-pedido",
  useSearchParams: () => new URLSearchParams(navigation.search),
}))

const { PartsNotesTable } = await import("./parts-notes-table")
const { PartsNotesFilters } = await import("./parts-notes-filters")
const { StageTabs } = await import("@/components/ui/stage-tabs")

describe("quien aprueba y no resuelve (NP-2)", () => {
  const counts = { por_aprobar: 3, por_revisar: 1, en_compra: 0, en_recepcion: 0, cerradas: 0 }
  it("abre en «Por aprobar» y esa pestaña sólo existe para él", () => {
    expect(defaultInboxTab({ canManage: false, canPurchase: false, approverOnly: true })).toBe("por_aprobar")
    expect(defaultInboxTab({ canManage: true, canPurchase: false })).toBe("por_revisar")
    expect(parsePartsNotesQuery({ estado: "por_aprobar" }, false, "por_aprobar", true).tab).toBe("por_aprobar")
    expect(parsePartsNotesQuery({ estado: "por_aprobar" }, true, "por_revisar", false)).toMatchObject({ tab: "por_revisar", explicitTab: false })
    expect(buildPartsNotesTabs(counts, null, "por_aprobar", true)[0]).toMatchObject({ value: "por_aprobar", label: "Por aprobar", count: 3 })
    expect(buildPartsNotesTabs(counts, null).map((tab) => tab.value)).not.toContain("por_aprobar")
  })
})

beforeEach(() => { navigation.replace.mockClear(); navigation.search = "estado=por_revisar" })
afterEach(cleanup)

describe("pestañas y filtros de la bandeja", () => {
  it("sin estado rige «Pendientes» (o la que se pida) y la URL no marcada pide redirigir; «Por conciliar» sólo con manage", () => {
    expect(parsePartsNotesQuery({}, true)).toMatchObject({ tab: "por_revisar", explicitTab: false, page: 1 })
    expect(parsePartsNotesQuery({}, false, "en_compra")).toMatchObject({ tab: "en_compra", explicitTab: false })
    expect(parsePartsNotesQuery({ estado: "cerradas", faena: "ws-2", q: " KA-135 ", pagina: "3" }, false))
      .toEqual({ tab: "cerradas", explicitTab: true, worksiteId: "ws-2", q: "KA-135", page: 3 })
    expect(parsePartsNotesQuery({ estado: "en_recepcion" }, false)).toMatchObject({ tab: "en_recepcion", explicitTab: true })
    expect(parsePartsNotesQuery({ estado: "cerradas" }, false)).not.toHaveProperty("status")
    expect(parsePartsNotesQuery({ estado: "por_conciliar" }, true)).toMatchObject({ tab: "por_conciliar", explicitTab: true })
    // Sin permiso para conciliar, la pestaña no existe: se vuelve a la de por defecto.
    expect(parsePartsNotesQuery({ estado: "por_conciliar" }, false)).toMatchObject({ tab: "por_revisar", explicitTab: false })
    expect(parsePartsNotesQuery({ estado: "inventada", pagina: "-2" }, true)).toMatchObject({ tab: "por_revisar", explicitTab: false, page: 1 })
    // Nombres de propiedades del objeto no son pestañas.
    expect(parsePartsNotesQuery({ estado: "constructor" }, true)).toMatchObject({ tab: "por_revisar", explicitTab: false })
  })

  it("un enlace guardado con una pestaña de antes (pendientes, en_gestion) pide redirigir a la de hoy", () => {
    expect(parsePartsNotesQuery({ estado: "pendientes" }, true)).toMatchObject({ tab: "por_revisar", explicitTab: false })
    expect(parsePartsNotesQuery({ estado: "en_gestion", faena: "ws-2" }, false)).toMatchObject({ tab: "en_compra", explicitTab: false, worksiteId: "ws-2" })
  })

  it("la pestaña por defecto: quien sólo compra abre «En compra»; quien administra o sólo ve lo suyo, «Pendientes»", () => {
    expect(defaultInboxTab({ canManage: true, canPurchase: true })).toBe("por_revisar")
    expect(defaultInboxTab({ canManage: true, canPurchase: false })).toBe("por_revisar")
    expect(defaultInboxTab({ canManage: false, canPurchase: true })).toBe("en_compra")
    expect(defaultInboxTab({ canManage: false, canPurchase: false })).toBe("por_revisar")
  })

  it("Pendientes · En compra · En recepción · Cerradas con su conteo; «Por conciliar» sólo cuando se ofrece", () => {
    const counts = { por_aprobar: 0, por_revisar: 4, en_compra: 2, en_recepcion: 3, cerradas: 17 }
    expect(buildPartsNotesTabs(counts, null).map((tab) => [tab.value, tab.label, tab.count])).toEqual([
      ["por_revisar", "Pendientes", 4], ["en_compra", "En compra", 2], ["en_recepcion", "En recepción", 3], ["cerradas", "Cerradas", 17],
    ])
    const withConciliation = buildPartsNotesTabs(counts, 3)
    expect(withConciliation.map((tab) => tab.label)).toEqual(["Pendientes", "En compra", "En recepción", "Cerradas", "Por conciliar"])
    expect(withConciliation[4]).toMatchObject({ value: "por_conciliar", count: 3, countTone: "signal" })
    // El naranja es del trabajo de quien mira (por defecto, revisar): «Cerradas» no lo lleva.
    expect(withConciliation.map((tab) => tab.countTone)).toEqual(["signal", undefined, undefined, undefined, "signal"])
    // Quien sólo compra lleva el naranja en «En compra».
    expect(buildPartsNotesTabs(counts, null, "en_compra").map((tab) => tab.countTone)).toEqual([undefined, "signal", undefined, undefined])
    expect(INBOX_TAB_LABELS.por_conciliar).toBe("Por conciliar")
  })

  it("la cola de las notas por decidir se llama «Pendientes», que no es el rótulo de ningún estado (sus filas dicen «Enviada», «Aceptada», «En espera» o «En gestión»); la URL sigue siendo `por_revisar`", () => {
    expect(Object.values(NOTE_STATUS_TEXT).map((text) => text.toLowerCase())).not.toContain(INBOX_TAB_LABELS.por_revisar.toLowerCase())
    expect(INBOX_TAB_LABELS.por_revisar).toBe("Pendientes")
    expect(buildPartsNotesTabs({ por_aprobar: 0, por_revisar: 1, en_compra: 0, en_recepcion: 0, cerradas: 0 }, null)[0]).toMatchObject({ value: "por_revisar", label: "Pendientes" })
    expect(parsePartsNotesQuery({ estado: "por_revisar" }, false)).toMatchObject({ tab: "por_revisar", explicitTab: true })
  })

  it("con una sola línea pendiente la línea no repite lo que la cabecera ya ofrece; con varias, nada se cubre", () => {
    expect(lineActionsCoveredByHeader(1, ["aceptar", "en_espera", "rechazar", "anular"])).toEqual({ send: true, reject: true })
    // «Aceptar» sólo existe con la nota «enviada»: en una «aceptada» o «en gestión» la línea conserva «Enviar».
    expect(lineActionsCoveredByHeader(1, ["en_espera", "rechazar", "anular"])).toEqual({ send: false, reject: true })
    expect(lineActionsCoveredByHeader(1, ["rechazar", "anular"])).toEqual({ send: false, reject: true })
    expect(lineActionsCoveredByHeader(1, [])).toEqual({ send: false, reject: false })
    expect(lineActionsCoveredByHeader(2, ["aceptar", "en_espera", "rechazar", "anular"])).toEqual({ send: false, reject: false })
    expect(lineActionsCoveredByHeader(0, ["aceptar", "rechazar"])).toEqual({ send: false, reject: false })
  })

  it("las pestañas se pintan como enlaces con el conteo en el nombre y la activa marcada", () => {
    render(<StageTabs tabs={buildPartsNotesTabs({ por_aprobar: 0, por_revisar: 4, en_compra: 2, en_recepcion: 3, cerradas: 17 }, 3)} ariaLabel="Estado de las notas de pedido" pageParam="pagina" />)
    const nav = within(screen.getByRole("navigation", { name: "Estado de las notas de pedido" }))
    expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual(["Pendientes 4", "En compra 2", "En recepción 3", "Cerradas 17", "Por conciliar 3"])
    expect(nav.getByRole("link", { name: /^Pendientes\s*4$/ }).getAttribute("aria-current")).toBe("page")
    expect(nav.getByRole("link", { name: /^Cerradas\s*17$/ }).getAttribute("href")).toBe("/mantencion/notas-pedido?estado=cerradas")
  })

  it("los filtros de la URL: estado exacto, urgencia, fechas, solicitante, equipo y repuesto; un valor mal formado se ignora", () => {
    expect(parsePartsNoteFilters({
      faena: "ws-1", situacion: "en_espera", urgencia: "urgente", desde: "2026-11-01", hasta: "2026-11-27",
      solicitante: " Javier ", equipo: "KA-135", articulo: "filtro", q: "NP-1",
    })).toEqual({
      worksiteId: "ws-1", status: "en_espera", urgent: true, from: "2026-11-01", to: "2026-11-27",
      requester: "Javier", equipment: "KA-135", article: "filtro", q: "NP-1",
    })
    expect(parsePartsNoteFilters({ urgencia: "normal" })).toEqual({ urgent: false })
    // Estado que no existe, urgencia inventada, fecha con otro formato o inexistente: no llegan a la consulta.
    expect(parsePartsNoteFilters({ situacion: "inventado", urgencia: "tal", desde: "27-11-2026", hasta: "2026-02-30" })).toEqual({})
    // Un arreglo (parámetro repetido) toma el primero.
    expect(parsePartsNoteFilters({ equipo: ["KA-135", "KA-136"] })).toEqual({ equipment: "KA-135" })
  })

  it("el tramo de antigüedad y el atajo urgente=1 se leen de la URL; un tramo inventado se ignora", () => {
    for (const age of ["0-2", "3-6", "7-13", "14+"] as const) expect(parsePartsNoteFilters({ antiguedad: age })).toEqual({ age })
    // Un «+» sin codificar llega como espacio: «14 » (o «14») también es «14+».
    expect(parsePartsNoteFilters({ antiguedad: "14 " })).toEqual({ age: "14+" })
    expect(parsePartsNoteFilters({ antiguedad: "30" })).toEqual({})
    expect(parsePartsNoteFilters({ antiguedad: "3-6\"; drop" })).toEqual({})
    expect(parsePartsNoteFilters({ urgente: "1" })).toEqual({ urgent: true })
    expect(parsePartsNoteFilters({ urgente: "0" })).toEqual({})
    // La urgencia explícita manda sobre el atajo.
    expect(parsePartsNoteFilters({ urgencia: "normal", urgente: "1" })).toEqual({ urgent: false })
  })

  it("inboxHref conserva la pestaña y los filtros, descarta la página y codifica el «+» del tramo", () => {
    const raw = { estado: "en_compra", faena: "ws-2", pagina: "3", situacion: "aceptada" }
    expect(inboxHref("/mantencion/notas-pedido", raw, { antiguedad: "14+" })).toBe("/mantencion/notas-pedido?estado=en_compra&faena=ws-2&situacion=aceptada&antiguedad=14%2B")
    expect(inboxHref("/mantencion/notas-pedido", { ...raw, antiguedad: "14+" }, { antiguedad: null })).toBe("/mantencion/notas-pedido?estado=en_compra&faena=ws-2&situacion=aceptada")
    expect(inboxHref("/mantencion/notas-pedido", raw, { estado: "por_revisar", situacion: null, urgencia: "urgente" })).toBe("/mantencion/notas-pedido?estado=por_revisar&faena=ws-2&urgencia=urgente")
    expect(inboxHref("/mantencion/notas-pedido", {}, { antiguedad: null })).toBe("/mantencion/notas-pedido")
    // Lo que llega de la URL con el «+» codificado vuelve a ser el tramo.
    expect(parsePartsNoteFilters(Object.fromEntries(new URLSearchParams(inboxHref("/x", raw, { antiguedad: "14+" }).split("?")[1])))).toMatchObject({ age: "14+" })
  })

  it("los estados que ofrece cada pestaña son los que ella admite: «En compra» ninguno, «En recepción» sólo la recibida parcial", () => {
    expect(STATUSES_BY_TAB.por_revisar).toEqual(["enviada", "aceptada", "en_espera", "en_gestion"])
    expect(STATUSES_BY_TAB.en_compra).toEqual([])
    expect(STATUSES_BY_TAB.en_recepcion).toEqual(["recibida_parcial"])
    expect(STATUSES_BY_TAB.cerradas).toEqual(["cerrada", "rechazada", "anulada"])
    // Ningún estado se ofrece en dos pestañas (el estado `en_compra` se reparte entre dos por sus compras, y no se ofrece en ninguna).
    const all = Object.values(STATUSES_BY_TAB).flat()
    expect(new Set(all).size).toBe(all.length)
  })

  it("la exportación lleva la pestaña y los filtros de la URL (y nada más); en «Por conciliar» no lleva pestaña", () => {
    expect(exportParamsOf({ estado: "por_revisar", faena: "ws-2", situacion: "aceptada", antiguedad: "14+", pagina: "3", otro: "x" }, "por_revisar"))
      .toMatchObject({ estado: "por_revisar", faena: "ws-2", situacion: "aceptada", antiguedad: "14+" })
    // Un estado o una antigüedad que la pestaña no puede usar no viajan a la exportación (I1).
    const outsideTab = exportParamsOf({ estado: "cerradas", situacion: "aceptada", antiguedad: "14+", faena: "ws-2" }, "cerradas")
    expect(outsideTab.situacion).toBeUndefined()
    expect(outsideTab.antiguedad).toBeUndefined()
    expect(outsideTab.faena).toBe("ws-2")
    const params = exportParamsOf({ pagina: "3", otro: "x" }, "cerradas")
    expect(Object.keys(params)).toEqual(["estado", ...NOTE_FILTER_PARAMS])
    expect(exportParamsOf({}, "por_conciliar")).not.toHaveProperty("estado")
  })

  it("el cargo de una nota sin OT en una celda: los dos primeros y cuántos más", () => {
    expect(chargesText(["KA-135"])).toBe("KA-135")
    expect(chargesText(["KA-135", "Taller"])).toBe("KA-135, Taller")
    expect(chargesText(["KA-135", "Taller", "CR43-51-52", "GR-11"])).toBe("KA-135, Taller +2")
    expect(chargesText([])).toBe("")
  })

  it("el filtro de faena cambia la URL sin guardar la página y se ofrece sólo con más de una faena", () => {
    navigation.search = "estado=por_revisar&pagina=2"
    const worksites = [{ id: "ws-1", name: "Biodiversa" }, { id: "ws-2", name: "Santa Fe" }]
    const { rerender } = render(<PartsNotesFilters worksites={worksites} allWorksitesLabel="Todas las faenas" />)
    fireEvent.click(screen.getByRole("combobox", { name: "Filtrar por faena" }))
    fireEvent.click(screen.getByRole("option", { name: "Santa Fe" }))
    expect(navigation.replace).toHaveBeenCalledTimes(1)
    const [url, options] = navigation.replace.mock.calls[0]! as [string, { scroll: boolean }]
    expect(new URLSearchParams(url.split("?")[1])).toEqual(new URLSearchParams("estado=por_revisar&faena=ws-2"))
    expect(options).toEqual({ scroll: false })

    rerender(<PartsNotesFilters worksites={[worksites[0]!]} allWorksitesLabel="Todas las faenas" />)
    expect(screen.queryByRole("combobox", { name: "Filtrar por faena" })).toBeNull()
  })

  it("la barra ofrece búsqueda, faena, urgencia y un solo período de creación; estado y destino quedan en «Más filtros»", () => {
    render(<PartsNotesFilters worksites={[{ id: "ws-1", name: "Biodiversa" }, { id: "ws-2", name: "Santa Fe" }]} allWorksitesLabel="Todas las faenas" />)
    expect(screen.getByRole("searchbox", { name: /Buscar notas de pedido/ })).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Filtrar por faena" })).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Filtrar por urgencia" })).toBeTruthy()
    // SIM-NP-1: un `PeriodControl` de rango (como «Pedida» en OT), no dos calendarios sueltos.
    expect(screen.getByRole("group", { name: "Fecha de creación" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Creada desde/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /Creada hasta/ })).toBeNull()
    expect(screen.getByRole("button", { name: "Más filtros" })).toBeTruthy()
    // Los de «Más filtros» no están a la vista hasta abrir la hoja.
    expect(screen.queryByRole("combobox", { name: "Filtrar por estado" })).toBeNull()
  })

  it("«Más filtros» cuenta los activos, ofrece sólo los estados de la pestaña y escribe el estado exacto en la URL", () => {
    navigation.search = "estado=por_revisar&situacion=aceptada&destino=taller&pagina=2"
    render(<PartsNotesFilters worksites={[]} allWorksitesLabel="Todas las faenas" tab="por_revisar" />)
    expect(screen.getByRole("button", { name: "Más filtros (2 activos)" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Más filtros/ }))
    fireEvent.click(screen.getByRole("combobox", { name: "Filtrar por estado" }))
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Todos los estados de la pestaña", "Enviada", "Aceptada", "En espera", "En gestión"])
    fireEvent.click(screen.getByRole("option", { name: "En espera" }))
    const [url] = navigation.replace.mock.calls.at(-1)! as [string]
    expect(new URLSearchParams(url.split("?")[1])).toEqual(new URLSearchParams("estado=por_revisar&situacion=en_espera&destino=taller"))
  })

  it("en «En compra» no hay estado que afinar; en «En recepción» sólo la recibida parcial", () => {
    navigation.search = "estado=en_compra"
    const { unmount } = render(<PartsNotesFilters worksites={[]} allWorksitesLabel="Todas las faenas" tab="en_compra" />)
    fireEvent.click(screen.getByRole("button", { name: /Más filtros/ }))
    expect(screen.queryByRole("combobox", { name: "Filtrar por estado" })).toBeNull()
    // Solicitante, equipo y repuesto ya no tienen cuadro: los cubre la búsqueda (SIM-NP-1).
    for (const name of ["Filtrar por solicitante", "Filtrar por equipo", "Filtrar por repuesto"]) expect(screen.queryByRole("searchbox", { name })).toBeNull()
    expect(screen.getByRole("combobox", { name: "Filtrar por destino" })).toBeTruthy()
    unmount()
    cleanup()
    navigation.search = "estado=en_recepcion"
    render(<PartsNotesFilters worksites={[]} allWorksitesLabel="Todas las faenas" tab="en_recepcion" />)
    fireEvent.click(screen.getByRole("button", { name: /Más filtros/ }))
    fireEvent.click(screen.getByRole("combobox", { name: "Filtrar por estado" }))
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Todos los estados de la pestaña", "Llegó una parte"])
  })

  it("sólo los filtros sin control a la vista son pastilla (antigüedad, estado, equipo de un enlace viejo); «Limpiar filtros» los quita todos sin tocar la pestaña", () => {
    navigation.search = "estado=por_revisar&urgencia=urgente&antiguedad=14%2B&desde=2026-11-01&hasta=2026-11-05&situacion=aceptada&equipo=KA-135&q=NP-1"
    render(<PartsNotesFilters worksites={[]} allWorksitesLabel="Todas las faenas" />)
    for (const text of ["Antigüedad:", "Estado:", "Equipo:"]) expect(screen.getByText(text)).toBeTruthy()
    expect(screen.getByTitle("14 días o más")).toBeTruthy()
    expect(screen.getByTitle("Aceptada")).toBeTruthy()
    // Urgencia, fecha de creación y búsqueda se leen en su control de la barra: no se repiten como pastilla.
    for (const text of ["Urgencia:", "Creada:", "Búsqueda:"]) expect(screen.queryByText(text)).toBeNull()
    expect(screen.queryByTitle("Urgentes")).toBeNull()
    expect(screen.queryByTitle(/01-11-2026/)).toBeNull()
    expect(screen.getByRole("combobox", { name: "Filtrar por urgencia" }).textContent).toContain("Urgentes")
    expect(within(screen.getByRole("group", { name: "Fecha de creación" })).getByRole("button", { name: /Cambiar fecha de creación/ }).textContent).toMatch(/1.*nov/i)
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    const [url] = navigation.replace.mock.calls.at(-1)! as [string]
    expect(new URLSearchParams(url.split("?")[1])).toEqual(new URLSearchParams("estado=por_revisar"))
  })

  it("«?urgente=1» se ve como el filtro de urgencia en su selector, sin pastilla, y «Limpiar filtros» limpia los dos parámetros", () => {
    navigation.search = "estado=por_revisar&urgente=1"
    render(<PartsNotesFilters worksites={[]} allWorksitesLabel="Todas las faenas" />)
    expect(screen.getByRole("combobox", { name: "Filtrar por urgencia" }).textContent).toContain("Urgentes")
    expect(screen.queryByText("Urgencia:")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }))
    const [url] = navigation.replace.mock.calls.at(-1)! as [string]
    expect(new URLSearchParams(url.split("?")[1])).toEqual(new URLSearchParams("estado=por_revisar"))
  })

  it("en «Por conciliar» sólo se filtra por faena y por búsqueda (registro, OT o repuesto): ni urgencia ni fechas", () => {
    navigation.search = "estado=por_conciliar"
    const worksites = [{ id: "ws-1", name: "Biodiversa" }, { id: "ws-2", name: "Santa Fe" }]
    render(<PartsNotesFilters worksites={worksites} allWorksitesLabel="Todas las faenas" tab="por_conciliar" />)
    expect(screen.getByRole("combobox", { name: "Filtrar por faena" })).toBeTruthy()
    expect(screen.getByRole("searchbox", { name: /Buscar repuestos por conciliar/ })).toBeTruthy()
    expect(screen.queryByRole("combobox", { name: "Filtrar por urgencia" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Más filtros/ })).toBeNull()
  })
})

describe("textos de la fila", () => {
  it("«2 de 3» líneas pendientes y antigüedad en días civiles", () => {
    expect(pendingLinesText(2, 3)).toBe("2 de 3")
    const now = new Date("2026-11-26T15:00:00.000Z")
    expect(ageText("2026-11-26T09:00:00.000Z", now)).toBe("Hoy")
    expect(ageText("2026-11-25T09:00:00.000Z", now)).toBe("Ayer")
    expect(ageText("2026-11-21T09:00:00.000Z", now)).toBe("Hace 5 días")
  })

  it("la cadena de una línea dice dónde está: Pedido → En compra → Llegó 2/2 → Usado 1/2", () => {
    const base = { quantity: 2, arrived: 0, used: 0 }
    const text = (line: Parameters<typeof lineProgress>[0]) => lineProgress(line)!.map((step) => step.label).join(" → ")
    expect(text({ ...base, stage: "pedido" })).toBe("Pedido → En compra → Llegó → Usado")
    expect(text({ ...base, stage: "en_bodega", arrived: 2, used: 1 })).toBe("Pedido → En compra → Llegó 2/2 → Usado 1/2")
    expect(lineProgress({ ...base, stage: "en_bodega", arrived: 2, used: 1 })!.map((step) => step.state)).toEqual(["done", "done", "done", "current"])
    expect(lineProgress({ ...base, stage: "en_compra" })!.map((step) => step.state)).toEqual(["done", "current", "todo", "todo"])
    expect(lineProgress({ ...base, stage: "en_bodega", arrived: 2, used: 2 })!.every((step) => step.state === "done")).toBe(true)
    // Una línea rechazada no avanza.
    expect(lineProgress({ ...base, stage: "rechazado" })).toBeNull()
  })

  it("con llegada parcial el paso actual es «Llegó», aunque ya se haya usado lo que llegó (UI-NP-10: pidió 5, llegaron 2, usaron 2)", () => {
    const line = { quantity: 5, arrived: 2, used: 2, stage: "en_bodega" as const }
    const steps = lineProgress(line)!
    expect(steps.map((step) => step.label)).toEqual(["Pedido", "En compra", "Llegó 2/5", "Usado 2/2"])
    expect(steps.map((step) => step.state)).toEqual(["done", "done", "current", "todo"])
    // Sin OT no hay consumo: la cadena también se detiene en «Llegó», porque faltan 3.
    expect(lineProgress(line, { usage: false })!.map((step) => step.state)).toEqual(["done", "done", "current"])
  })

  it("una línea no está completa mientras falte algo por llegar, aunque lo que llegó esté usado", () => {
    const steps = lineProgress({ quantity: 5, arrived: 2, used: 2, stage: "en_bodega" })!
    expect(steps.every((step) => step.state === "done")).toBe(false)
  })

  it("con todo lo pedido llegado y usado, la cadena queda hecha; con todo llegado y sin usar, falta «Usado»", () => {
    expect(lineProgress({ quantity: 5, arrived: 5, used: 5, stage: "en_bodega" })!.every((step) => step.state === "done")).toBe(true)
    expect(lineProgress({ quantity: 5, arrived: 5, used: 2, stage: "en_bodega" })!.map((step) => step.state)).toEqual(["done", "done", "done", "current"])
    // Sin OT, llegar todo basta.
    expect(lineProgress({ quantity: 5, arrived: 5, used: 0, stage: "en_bodega" }, { usage: false })!.every((step) => step.state === "done")).toBe(true)
  })

  it("la etapa de una llegada parcial dice «Llegó una parte» (naranja, pendiente); completa, «Reservado»; sin OT, «En la faena»", () => {
    expect(stageMeta("en_bodega", true, true)).toEqual({ label: "Llegó una parte", variant: "signal" })
    expect(stageMeta("en_bodega", true)).toEqual({ label: "Reservado", variant: "success" })
    expect(stageMeta("en_bodega", false)).toEqual({ label: "En la faena", variant: "success" })
    expect(stageMeta("pedido", true, true)).toEqual({ label: "Pedido", variant: "signal" })
  })

  it("UI-NP-2: «1.500», «1,5» y «1.500,5» se leen igual en la bandeja, la reserva y la liberación", () => {
    expect(parseQty("1.500")).toBe(1500)
    expect(parseQty("1,5")).toBe(1.5)
    expect(parseQty("1.500,5")).toBe(1500.5)
    expect(parseQty("1.5")).toBe(1.5)
    // Una cantidad ilegible vale 0 y no pasa la validación.
    expect(parseQty("abc")).toBe(0)
    expect(parseQty("")).toBe(0)
  })
})

describe("PartsNotesTable", () => {
  const rows = [
    noteRow({ equipmentStopped: true }),
    noteRow({ id: "n2", code: "NP-2026-0002", status: "cerrada", equipmentStopped: true, pendingLines: [], totalLines: 1, workOrderId: "ot-2", workOrderFolio: "OT-BIO-0002" }),
    noteRow({ id: "n3", code: "NP-2026-0003", status: "anulada", pendingLines: [], totalLines: 2 }),
  ]
  const table = () => within(screen.getByRole("table", { name: "Notas de pedido" }))
  const cards = () => screen.getAllByRole("article")

  it("columnas: nota, equipo y OT, faena, pedida por, estado, desde cuándo está en él y líneas pendientes", () => {
    render(<PartsNotesTable rows={rows} />)
    expect(table().getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "Nota", "Equipo y OT", "Faena", "Pedida por", "Estado", "En este estado", "Líneas pendientes",
    ])
    const first = table().getAllByRole("row")[1]!
    expect(within(first).getByRole("link", { name: "NP-2026-0001" }).getAttribute("href")).toBe("/mantencion/notas-pedido/n1")
    expect(within(first).getByRole("link", { name: "Ver la OT OT-BIO-0001" }).getAttribute("href")).toBe("/mantencion/ot/ot-1")
    expect(first.textContent).toContain("KA-135")
    expect(first.textContent).toContain("RBYD-98")
    expect(first.textContent).toContain("Biodiversa")
    expect(first.textContent).toContain("Javier Roa")
    expect(first.textContent).toContain("2 de 3")
    expect(within(first).getByText("Enviada")).toBeTruthy()
  })

  it("«En este estado» cuenta desde el último evento (statusSince), no desde la creación; el título dice las dos fechas", () => {
    const now = Date.now()
    const day = 86_400_000
    render(<PartsNotesTable rows={[noteRow({ createdAt: new Date(now - 30 * day).toISOString(), statusSince: new Date(now - 2 * day).toISOString() })]} />)
    const cell = within(table().getAllByRole("row")[1]!).getByText("Hace 2 días")
    expect(cell.getAttribute("title")).toMatch(/En este estado desde el .* Creada el /)
  })

  it("una nota sin OT dice «Sin OT» y el cargo de sus líneas, sin enlace a una OT que no existe", () => {
    render(<PartsNotesTable rows={[noteRow({ id: "n9", code: "NP-2026-0009", workOrderId: null, workOrderFolio: null, equipmentCode: "", equipmentPlate: "", charges: ["KA-135", "Taller", "CR43-51-52"], externalRef: "CHOME-9" })]} />)
    const row = within(table().getAllByRole("row")[1]!)
    expect(row.getByText("Sin OT")).toBeTruthy()
    expect(row.getByText("Cargo: KA-135, Taller +1")).toBeTruthy()
    expect(row.getByText("CHOME-9")).toBeTruthy()
    expect(row.queryByRole("link", { name: /Ver la OT/ })).toBeNull()
    expect(row.getByRole("link", { name: "NP-2026-0009" }).getAttribute("href")).toBe("/mantencion/notas-pedido/n9")
    // También en la tarjeta del móvil.
    const card = within(cards()[0]!)
    expect(card.getByText("Sin OT")).toBeTruthy()
    expect(card.queryByRole("link", { name: /Ver la OT/ })).toBeNull()
  })

  it("«Urgente» sólo en una nota pendiente; si además el equipo está detenido, una sola marca", () => {
    render(<PartsNotesTable rows={[
      noteRow({ id: "a", code: "NP-A", urgent: true }),
      noteRow({ id: "b", code: "NP-B", urgent: true, equipmentStopped: true }),
      noteRow({ id: "c", code: "NP-C", urgent: true, status: "cerrada", pendingLines: [] }),
    ]} />)
    const bodyRows = table().getAllByRole("row").slice(1)
    expect(within(bodyRows[0]!).getByText("Urgente")).toBeTruthy()
    expect(within(bodyRows[1]!).getByText("Equipo detenido")).toBeTruthy()
    expect(within(bodyRows[1]!).queryByText("Urgente")).toBeNull()
    expect(within(bodyRows[2]!).queryByText("Urgente")).toBeNull()
  })

  it("los nueve estados se dicen en español con su insignia, nunca el valor crudo", () => {
    const statuses = ["enviada", "aceptada", "en_espera", "en_gestion", "en_compra", "recibida_parcial", "cerrada", "rechazada", "anulada"] as const
    render(<PartsNotesTable rows={statuses.map((status, index) => noteRow({ id: `n${index}`, code: `NP-${index}`, status }))} />)
    const labels = table().getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[4]!.textContent)
    expect(labels).toEqual(["Enviada", "Aceptada", "En espera", "En gestión", "En compra", "Llegó una parte", "Cerrada", "Rechazada", "Anulada"])
  })

  it("«Equipo detenido» sólo en una nota que sigue pendiente; una cerrada no lleva el naranja", () => {
    render(<PartsNotesTable rows={rows} />)
    const bodyRows = table().getAllByRole("row").slice(1)
    expect(within(bodyRows[0]!).getByText("Equipo detenido")).toBeTruthy()
    expect(within(bodyRows[1]!).queryByText("Equipo detenido")).toBeNull()
    // La anulada se distingue en texto dentro de «Cerradas».
    expect(within(bodyRows[2]!).getByText("Anulada")).toBeTruthy()
  })

  it("en el móvil cada nota es una tarjeta con sus datos y un enlace de 44 px a la nota", () => {
    render(<PartsNotesTable rows={rows} />)
    expect(cards()).toHaveLength(3)
    const first = within(cards()[0]!)
    expect(first.getByText("NP-2026-0001")).toBeTruthy()
    expect(first.getByText("Equipo detenido")).toBeTruthy()
    expect(first.getByText("2 de 3")).toBeTruthy()
    expect(first.getByText("Javier Roa")).toBeTruthy()
    expect(first.getByRole("link", { name: /OT-BIO-0001/ }).getAttribute("href")).toBe("/mantencion/ot/ot-1")
    expect(first.getByRole("link", { name: "Ver la nota NP-2026-0001" }).getAttribute("href")).toBe("/mantencion/notas-pedido/n1")
    expect(within(cards()[1]!).queryByText("Equipo detenido")).toBeNull()
  })
})

describe("qué mensaje del servidor refresca la pantalla (M4, UI-NP-32)", () => {
  it("un conflicto real (la línea o la nota ya no existen, ya no están pendientes, la acción ya no vale para el estado) sí", () => {
    expect(isStaleNoteMessage("Esa línea de la nota de pedido ya no existe.")).toBe(true)
    expect(isStaleNoteMessage("Una de las líneas ya no está pendiente en la nota NP-1.")).toBe(true)
    expect(isStaleNoteMessage("La nota NP-1 está cerrada: no se puede anular.")).toBe(true)
  })

  it("un motivo de negocio o de permiso no refresca: el texto «ya no» suelto ya no basta", () => {
    expect(isStaleNoteMessage("La nota está en espera: acéptala primero.")).toBe(false)
    expect(isStaleNoteMessage("Ese identificador de operación ya pertenece a otra persona.")).toBe(false)
    expect(isStaleNoteMessage("No tienes permiso para resolver notas de pedido.")).toBe(false)
    expect(isStaleNoteMessage(null)).toBe(false)
  })
})

