// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { CatalogAdminRow } from "@/lib/services/mantencion/catalog-admin"

const actions = vi.hoisted(() => ({
  createCatalogEntryAction: vi.fn(),
  renameCatalogEntryAction: vi.fn(),
  setCatalogEntryActiveAction: vi.fn(),
  updateWorkshopAction: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/catalogos",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
// La cabecera vive en el contexto del shell; aquí sólo importa su título y sus acciones.
vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ title, actions: headerActions }: { title: string; actions?: React.ReactNode }) => <header><h1>{title}</h1>{headerActions}</header>,
}))
vi.mock("@/app/(app)/mantencion/catalogos/actions", () => actions)

import { CatalogsWorkbench, type CatalogCounts } from "./catalogs-workbench"

const COUNTS: CatalogCounts = { brands: 3, workshops: 0, drivers: 0, workTypes: 0, oils: 0 }
const ROWS: CatalogAdminRow[] = [
  { id: "b1", name: "Scania", isActive: true, usage: 12, usageText: "12 equipos · 2 reglas de pauta" },
  { id: "b2", name: "Kia", isActive: true, usage: 0, usageText: "" },
  { id: "b3", name: "Antigua", isActive: false, usage: 0, usageText: "" },
]

/** Cada fila se dibuja dos veces (tarjetas móviles y tabla): se trabaja con la tabla, que es la visible en escritorio. */
function tableRow(name: string) {
  const row = screen.getAllByText(name).map((node) => node.closest("tr")).find((tr) => tr !== null)
  if (!row) throw new Error(`Sin fila para ${name}`)
  return within(row)
}

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe("CatalogsWorkbench", () => {
  it("muestra las pestañas con su contador, el estado y los usos de cada fila", () => {
    render(<CatalogsWorkbench catalog="brands" rows={ROWS} counts={COUNTS} />)
    expect(screen.getByRole("heading", { name: "Catálogos: marcas, talleres, conductores, tipos y aceites" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Nueva marca" })).toBeTruthy()
    expect(screen.getByRole("link", { name: /^Marcas\s?3$/ }).getAttribute("aria-current")).toBe("page")
    expect(screen.getByRole("link", { name: /^Aceites\s?0$/ })).toBeTruthy()
    expect(tableRow("Scania").getByText("Activa")).toBeTruthy()
    expect(tableRow("Scania").getByText("12 equipos · 2 reglas de pauta")).toBeTruthy()
    expect(tableRow("Kia").getByText("Sin uso")).toBeTruthy()
    expect(tableRow("Antigua").getByText("Inactiva")).toBeTruthy()
    expect(tableRow("Antigua").getByRole("button", { name: "Activar «Antigua»" })).toBeTruthy()
  })

  it("el catálogo de aceites no muestra la columna de usos", () => {
    render(<CatalogsWorkbench catalog="oils" rows={[{ id: "o1", name: "15W-40", isActive: true, usage: null, usageText: "" }]} counts={COUNTS} />)
    expect(screen.queryByRole("columnheader", { name: /En uso/ })).toBeNull()
    expect(screen.getByRole("button", { name: "Nuevo aceite" })).toBeTruthy()
  })

  it("un catálogo vacío ofrece crear la primera entrada, sin repetir el botón de la cabecera", () => {
    render(<CatalogsWorkbench catalog="workshops" rows={[]} counts={COUNTS} />)
    expect(screen.getByText("Todavía no hay talleres")).toBeTruthy()
    expect(screen.getAllByRole("button", { name: "Nuevo taller" })).toHaveLength(1)
  })

  it("«Nueva marca» abre el diálogo y envía el nombre; un duplicado se muestra bajo el campo y no cierra", async () => {
    actions.createCatalogEntryAction.mockResolvedValue({ ok: false, field: "name", message: "Ya existe una marca llamada «Kia»." })
    render(<CatalogsWorkbench catalog="brands" rows={ROWS} counts={COUNTS} />)
    fireEvent.click(screen.getByRole("button", { name: "Nueva marca" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText(/Nombre de la marca/), { target: { value: "kia" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }))
    await waitFor(() => expect(actions.createCatalogEntryAction).toHaveBeenCalledWith({ catalog: "brands", name: "kia" }))
    expect(await within(dialog).findByText("Ya existe una marca llamada «Kia».")).toBeTruthy()
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("renombrar parte del nombre actual y manda el id", async () => {
    actions.renameCatalogEntryAction.mockResolvedValue({ ok: true, message: "Renombrada a «Scania AB».", data: { id: "b1", name: "Scania AB" } })
    render(<CatalogsWorkbench catalog="brands" rows={ROWS} counts={COUNTS} />)
    fireEvent.click(tableRow("Scania").getByRole("button", { name: "Renombrar «Scania»" }))
    const dialog = await screen.findByRole("dialog")
    const input = within(dialog).getByLabelText(/Nombre de la marca/) as HTMLInputElement
    expect(input.value).toBe("Scania")
    fireEvent.change(input, { target: { value: "Scania AB" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar nombre" }))
    await waitFor(() => expect(actions.renameCatalogEntryAction).toHaveBeenCalledWith({ catalog: "brands", id: "b1", name: "Scania AB" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("desactivar pide confirmación y explica que lo que ya la usa la conserva", async () => {
    actions.setCatalogEntryActiveAction.mockResolvedValue({ ok: true, data: { id: "b1", isActive: false } })
    render(<CatalogsWorkbench catalog="brands" rows={ROWS} counts={COUNTS} />)
    fireEvent.click(tableRow("Scania").getByRole("button", { name: "Desactivar «Scania»" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/Los equipos y las reglas de pauta que ya la usan la conservan/)).toBeTruthy()
    expect(actions.setCatalogEntryActiveAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar" }))
    await waitFor(() => expect(actions.setCatalogEntryActiveAction).toHaveBeenCalledWith({ catalog: "brands", id: "b1", active: false }))
  })

  it("activar una inactiva no pregunta", async () => {
    actions.setCatalogEntryActiveAction.mockResolvedValue({ ok: true, data: { id: "b3", isActive: true } })
    render(<CatalogsWorkbench catalog="brands" rows={ROWS} counts={COUNTS} />)
    fireEvent.click(tableRow("Antigua").getByRole("button", { name: "Activar «Antigua»" }))
    await waitFor(() => expect(actions.setCatalogEntryActiveAction).toHaveBeenCalledWith({ catalog: "brands", id: "b3", active: true }))
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("renombrar: el texto dice lo que cambia según el catálogo (UI-CAT-1)", () => {
  it("una marca cambia en las listas y en lo que la enlaza, y ya no promete «todo lo que ya la usa»", () => {
    render(<CatalogsWorkbench catalog="brands" rows={ROWS} counts={COUNTS} />)
    fireEvent.click(screen.getAllByRole("button", { name: "Renombrar «Scania»" })[0]!)
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText(/Cambia en las listas y en lo que enlaza a esta entrada; los documentos ya firmados conservan/)).toBeTruthy()
    expect(within(dialog).queryByText(/Cambia en todo lo que ya la usa/)).toBeNull()
  })

  it("un aceite sólo cambia lo que se elija de ahora en adelante", () => {
    render(<CatalogsWorkbench catalog="oils" rows={[{ id: "o1", name: "15W-40", isActive: true, usage: null, usageText: "" }]} counts={COUNTS} />)
    fireEvent.click(screen.getAllByRole("button", { name: "Renombrar «15W-40»" })[0]!)
    expect(within(screen.getByRole("dialog")).getByText(/Sólo cambia lo que se elija de ahora en adelante; los registros ya hechos conservan el nombre anterior\./)).toBeTruthy()
  })
})

// ── Talleres: tipo y faena (2026-12-17) ──────────────────────────────────────────────────────────────────────────────

const WORKSHOP_ROWS: CatalogAdminRow[] = [
  { id: "w1", name: "Taller Cholguán", isActive: true, usage: 3, usageText: "2 OT · 1 registro", kind: "interno", worksiteId: "ws-ch", worksiteName: "Cholguán" },
  { id: "w2", name: "Taller Suelto", isActive: true, usage: 0, usageText: "", kind: "interno", worksiteId: null, worksiteName: null },
  { id: "w3", name: "Maestranza Melo", isActive: true, usage: 0, usageText: "", kind: "externo", worksiteId: null, worksiteName: null },
  { id: "w4", name: "Taller Antiguo", isActive: false, usage: 0, usageText: "", kind: "interno", worksiteId: "ws-bio", worksiteName: "Biodiversa" },
]
const WORKSITES = [{ id: "ws-ch", name: "Cholguán" }, { id: "ws-bio", name: "Biodiversa" }, { id: "ws-flor", name: "Flor del Laja" }]
const WORKSHOP_COUNTS: CatalogCounts = { brands: 3, workshops: 4, drivers: 0, workTypes: 0, oils: 0 }

function renderWorkshops(rows: CatalogAdminRow[] = WORKSHOP_ROWS) {
  return render(<CatalogsWorkbench catalog="workshops" rows={rows} counts={WORKSHOP_COUNTS} worksites={WORKSITES} />)
}
/** Elige una opción de un OptionSelect (Radix): abre el combobox por su nombre y pulsa la opción, que vive en un portal. */
function choose(dialog: HTMLElement, field: string, option: string) {
  fireEvent.click(within(dialog).getByRole("combobox", { name: new RegExp(`^${field}`) }))
  fireEvent.click(screen.getByRole("option", { name: option }))
}

describe("talleres: la tabla", () => {
  it("la pestaña Talleres cuenta todos los talleres y la tabla trae Nombre, Tipo, Faena, Estado, En uso y Acciones, en ese orden", () => {
    renderWorkshops()
    // El contador sale de `counts` (la página suma propios y externos, activos e inactivos).
    expect(screen.getByRole("link", { name: /^Talleres\s?4$/ })).toBeTruthy()
    const headers = screen.getAllByRole("columnheader").map((node) => node.textContent?.trim())
    expect(headers).toEqual(["Nombre", "Tipo", "Faena", "Estado", "En uso", "Acciones"])
  })

  it("dice «Propio» o «Externo» y, para el propio, su faena; el suelto dice «Sin faena» y el externo «—»", () => {
    renderWorkshops()
    const own = tableRow("Taller Cholguán")
    expect(own.getByText("Propio")).toBeTruthy()
    expect(own.getByText("Cholguán")).toBeTruthy()
    expect(own.getByText("2 OT · 1 registro")).toBeTruthy()
    const loose = tableRow("Taller Suelto")
    expect(loose.getByText("Propio")).toBeTruthy()
    expect(loose.getByText("Sin faena")).toBeTruthy()
    const external = tableRow("Maestranza Melo")
    expect(external.getByText("Externo")).toBeTruthy()
    expect(external.getByText("—")).toBeTruthy()
    expect(tableRow("Taller Antiguo").getByText("Inactiva")).toBeTruthy()
    expect(tableRow("Taller Antiguo").getByText("Biodiversa")).toBeTruthy()
  })

  it("un propio cuya faena cerró muestra su faena con la marca «Faena cerrada»; los demás no la llevan", () => {
    renderWorkshops([
      ...WORKSHOP_ROWS,
      { id: "w5", name: "Taller Pacífico", isActive: true, usage: 1, usageText: "1 OT", kind: "interno", worksiteId: "ws-pac", worksiteName: "Pacífico", worksiteIsActive: false },
    ])
    const closed = tableRow("Taller Pacífico")
    expect(closed.getByText("Pacífico")).toBeTruthy()
    expect(closed.getByText("Faena cerrada")).toBeTruthy()
    expect(closed.getByText("Activa")).toBeTruthy()
    for (const name of ["Taller Cholguán", "Taller Suelto", "Maestranza Melo", "Taller Antiguo"]) {
      expect(tableRow(name).queryByText("Faena cerrada")).toBeNull()
    }
  })

  it("la fila de un taller ofrece «Editar» (no «Renombrar») y conserva Desactivar / Activar", () => {
    renderWorkshops()
    expect(tableRow("Taller Cholguán").getByRole("button", { name: "Editar «Taller Cholguán»" })).toBeTruthy()
    expect(tableRow("Taller Cholguán").queryByRole("button", { name: /Renombrar/ })).toBeNull()
    expect(tableRow("Taller Cholguán").getByRole("button", { name: "Desactivar «Taller Cholguán»" })).toBeTruthy()
    expect(tableRow("Taller Antiguo").getByRole("button", { name: "Activar «Taller Antiguo»" })).toBeTruthy()
  })

  it("los otros catálogos conservan «Renombrar» y no ganan columnas de tipo ni faena", () => {
    render(<CatalogsWorkbench catalog="brands" rows={ROWS} counts={COUNTS} worksites={WORKSITES} />)
    expect(screen.getAllByRole("columnheader").map((node) => node.textContent?.trim())).toEqual(["Nombre", "Estado", "En uso", "Acciones"])
    expect(tableRow("Scania").getByRole("button", { name: "Renombrar «Scania»" })).toBeTruthy()
    expect(tableRow("Scania").queryByRole("button", { name: /Editar/ })).toBeNull()
  })

  it("el catálogo de talleres vacío dice qué son y ofrece crear el primero", () => {
    renderWorkshops([])
    expect(screen.getByText("Todavía no hay talleres")).toBeTruthy()
    expect(screen.getByText(/Los talleres propios y externos que agregues/)).toBeTruthy()
    expect(screen.getAllByRole("button", { name: "Nuevo taller" })).toHaveLength(1)
  })
})

describe("talleres: el diálogo «Nuevo taller»", () => {
  it("parte sin tipo ni faena elegidos y muestra primero «Tipo» y luego «Nombre del taller»; «Faena» sólo con Propio", async () => {
    renderWorkshops()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo taller" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByRole("heading", { name: "Nuevo taller" })).toBeTruthy()
    // Los nombres accesibles son los rótulos exactos (la E2E los usa tal cual).
    const kind = within(dialog).getByRole("combobox", { name: "Tipo" })
    expect(kind.textContent).toBe("Elige el tipo")
    expect(within(dialog).getByRole("textbox", { name: "Nombre del taller" })).toBeTruthy()
    expect(within(dialog).queryByRole("combobox", { name: /^Faena/ })).toBeNull()
    const labels = Array.from(dialog.querySelectorAll("label")).map((node) => node.textContent?.replace("*", "").trim())
    expect(labels).toEqual(["Tipo", "Nombre del taller"])
    expect((within(dialog).getByLabelText(/Nombre del taller/) as HTMLInputElement).placeholder).toBe("Ej: Taller Cholguán")
    expect(within(dialog).getByRole("button", { name: "Agregar" })).toBeTruthy()

    fireEvent.click(kind)
    expect(screen.getAllByRole("option").map((node) => node.textContent)).toEqual(["Propio", "Externo"])
  })

  it("al elegir Propio aparece «Faena» (entre Tipo y el nombre), sin valor por defecto, con las faenas activas y «Sin faena (taller suelto)»", async () => {
    renderWorkshops()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo taller" }))
    const dialog = await screen.findByRole("dialog")
    choose(dialog, "Tipo", "Propio")
    const worksite = await within(dialog).findByRole("combobox", { name: "Faena" })
    expect(worksite.textContent).toBe("Elige la faena")
    const labels = Array.from(dialog.querySelectorAll("label")).map((node) => node.textContent?.replace("*", "").trim())
    expect(labels).toEqual(["Tipo", "Faena", "Nombre del taller"])
    fireEvent.click(worksite)
    expect(screen.getAllByRole("option").map((node) => node.textContent)).toEqual(["Sin faena (taller suelto)", "Cholguán", "Biodiversa", "Flor del Laja"])
  })

  it("un propio con faena envía tipo, faena y nombre, y cierra al guardarse", async () => {
    actions.createCatalogEntryAction.mockResolvedValue({ ok: true, message: "Agregado «Taller Cholguán».", data: { id: "w9", name: "Taller Cholguán", reactivated: false } })
    renderWorkshops()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo taller" }))
    const dialog = await screen.findByRole("dialog")
    choose(dialog, "Tipo", "Propio")
    choose(dialog, "Faena", "Cholguán")
    fireEvent.change(within(dialog).getByLabelText(/Nombre del taller/), { target: { value: "Taller Cholguán" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }))
    await waitFor(() => expect(actions.createCatalogEntryAction).toHaveBeenCalledWith({ catalog: "workshops", name: "Taller Cholguán", kind: "interno", worksiteId: "ws-ch" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("«Sin faena (taller suelto)» es una elección: envía worksiteId null", async () => {
    actions.createCatalogEntryAction.mockResolvedValue({ ok: true, data: { id: "w9", name: "Taller Biodiversa", reactivated: false } })
    renderWorkshops()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo taller" }))
    const dialog = await screen.findByRole("dialog")
    choose(dialog, "Tipo", "Propio")
    choose(dialog, "Faena", "Sin faena (taller suelto)")
    fireEvent.change(within(dialog).getByLabelText(/Nombre del taller/), { target: { value: "Taller Biodiversa" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }))
    await waitFor(() => expect(actions.createCatalogEntryAction).toHaveBeenCalledWith({ catalog: "workshops", name: "Taller Biodiversa", kind: "interno", worksiteId: null }))
  })

  it("un externo no pide faena y envía worksiteId null aunque antes se hubiera elegido una", async () => {
    actions.createCatalogEntryAction.mockResolvedValue({ ok: true, data: { id: "w9", name: "Salfa", reactivated: false } })
    renderWorkshops()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo taller" }))
    const dialog = await screen.findByRole("dialog")
    choose(dialog, "Tipo", "Propio")
    choose(dialog, "Faena", "Biodiversa")
    choose(dialog, "Tipo", "Externo")
    expect(within(dialog).queryByRole("combobox", { name: /^Faena/ })).toBeNull()
    fireEvent.change(within(dialog).getByLabelText(/Nombre del taller/), { target: { value: "Salfa" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }))
    await waitFor(() => expect(actions.createCatalogEntryAction).toHaveBeenCalledWith({ catalog: "workshops", name: "Salfa", kind: "externo", worksiteId: null }))
  })

  it("no envía sin elegir el tipo, ni un propio sin elegir la faena: dice qué falta bajo cada campo", async () => {
    renderWorkshops()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo taller" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText(/Nombre del taller/), { target: { value: "Taller X" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }))
    expect(await within(dialog).findByText("Elige si el taller es propio o externo.")).toBeTruthy()
    choose(dialog, "Tipo", "Propio")
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }))
    expect(await within(dialog).findByText(/Elige la faena del taller o «Sin faena \(taller suelto\)»\./)).toBeTruthy()
    expect(actions.createCatalogEntryAction).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("el error del servidor sale bajo SU campo: nombre repetido, faena inactiva y tipo", async () => {
    renderWorkshops()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo taller" }))
    const dialog = await screen.findByRole("dialog")
    choose(dialog, "Tipo", "Propio")
    choose(dialog, "Faena", "Cholguán")
    fireEvent.change(within(dialog).getByLabelText(/Nombre del taller/), { target: { value: "Maestranza Melo" } })

    actions.createCatalogEntryAction.mockResolvedValueOnce({ ok: false, field: "name", message: "Ya existe un taller externo llamado «Maestranza Melo». Usa otro nombre." })
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }))
    const nameError = await within(dialog).findByText("Ya existe un taller externo llamado «Maestranza Melo». Usa otro nombre.")
    expect(nameError.id).toBe("catalog-entry-name-error")

    // El error se pinta antes de que termine la transición de `useOperation`: el botón dice «Guardando…» un instante más.
    // Se espera a que vuelva a «Agregar» antes del siguiente envío (con la suite completa en paralelo se notaba).
    actions.createCatalogEntryAction.mockResolvedValueOnce({ ok: false, field: "worksiteId", message: "La faena «Cholguán» está inactiva: elige una faena activa o deja el taller sin faena." })
    fireEvent.click(await within(dialog).findByRole("button", { name: "Agregar" }))
    const worksiteError = await within(dialog).findByText(/La faena «Cholguán» está inactiva/)
    expect(worksiteError.id).toBe("workshop-worksite-error")
    expect(within(dialog).queryByText(/Ya existe un taller externo/)).toBeNull()

    actions.createCatalogEntryAction.mockResolvedValueOnce({ ok: false, field: "kind", message: "Elige si el taller es propio o externo." })
    fireEvent.click(await within(dialog).findByRole("button", { name: "Agregar" }))
    const kindError = await within(dialog).findByText("Elige si el taller es propio o externo.")
    expect(kindError.id).toBe("workshop-kind-error")
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("un error sin campo (sin permiso, sin conexión) se muestra bajo el nombre", async () => {
    actions.createCatalogEntryAction.mockResolvedValue({ ok: false, message: "Los catálogos son comunes a todas las faenas: sólo la jefatura que ve todas puede cambiarlos." })
    renderWorkshops()
    fireEvent.click(screen.getByRole("button", { name: "Nuevo taller" }))
    const dialog = await screen.findByRole("dialog")
    choose(dialog, "Tipo", "Externo")
    fireEvent.change(within(dialog).getByLabelText(/Nombre del taller/), { target: { value: "Salfa" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Agregar" }))
    expect((await within(dialog).findByText(/sólo la jefatura que ve todas/)).id).toBe("catalog-entry-name-error")
  })
})

describe("talleres: el diálogo «Editar taller»", () => {
  it("abre con Nombre, Tipo y Faena del taller, y manda el id con los tres al guardar", async () => {
    actions.updateWorkshopAction.mockResolvedValue({ ok: true, message: "«Taller Cholguán Norte» actualizado.", data: { id: "w2", name: "Taller Cholguán Norte", kind: "interno", worksiteId: "ws-bio" } })
    renderWorkshops()
    fireEvent.click(tableRow("Taller Suelto").getByRole("button", { name: "Editar «Taller Suelto»" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByRole("heading", { name: "Editar taller" })).toBeTruthy()
    const labels = Array.from(dialog.querySelectorAll("label")).map((node) => node.textContent?.replace("*", "").trim())
    expect(labels).toEqual(["Nombre del taller", "Tipo", "Faena"])
    expect((within(dialog).getByLabelText(/Nombre del taller/) as HTMLInputElement).value).toBe("Taller Suelto")
    expect(within(dialog).getByRole("combobox", { name: /^Tipo/ }).textContent).toBe("Propio")
    expect(within(dialog).getByRole("combobox", { name: /^Faena/ }).textContent).toBe("Sin faena (taller suelto)")

    choose(dialog, "Faena", "Biodiversa")
    fireEvent.change(within(dialog).getByLabelText(/Nombre del taller/), { target: { value: "Taller Cholguán Norte" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.updateWorkshopAction).toHaveBeenCalledWith({ id: "w2", name: "Taller Cholguán Norte", kind: "interno", worksiteId: "ws-bio" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(actions.renameCatalogEntryAction).not.toHaveBeenCalled()
  })

  it("el tipo se puede cambiar sin uso: un externo pasa a propio y debe elegir faena", async () => {
    actions.updateWorkshopAction.mockResolvedValue({ ok: true, data: { id: "w3", name: "Maestranza Melo", kind: "interno", worksiteId: null } })
    renderWorkshops()
    fireEvent.click(tableRow("Maestranza Melo").getByRole("button", { name: "Editar «Maestranza Melo»" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).queryByRole("combobox", { name: /^Faena/ })).toBeNull()
    const kind = within(dialog).getByRole("combobox", { name: /^Tipo/ })
    expect(kind.getAttribute("aria-disabled")).not.toBe("true")
    expect((kind as HTMLButtonElement).disabled).toBe(false)
    expect(within(dialog).queryByText("El tipo no cambia: el taller ya tiene uso.")).toBeNull()
    choose(dialog, "Tipo", "Propio")
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    expect(await within(dialog).findByText(/Elige la faena del taller o «Sin faena \(taller suelto\)»\./)).toBeTruthy()
    expect(actions.updateWorkshopAction).not.toHaveBeenCalled()
    choose(dialog, "Faena", "Sin faena (taller suelto)")
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.updateWorkshopAction).toHaveBeenCalledWith({ id: "w3", name: "Maestranza Melo", kind: "interno", worksiteId: null }))
  })

  it("con uso el tipo queda deshabilitado con su ayuda, y la edición manda el tipo actual", async () => {
    actions.updateWorkshopAction.mockResolvedValue({ ok: true, data: { id: "w1", name: "Taller Cholguán", kind: "interno", worksiteId: "ws-flor" } })
    renderWorkshops()
    fireEvent.click(tableRow("Taller Cholguán").getByRole("button", { name: "Editar «Taller Cholguán»" }))
    const dialog = await screen.findByRole("dialog")
    const kind = within(dialog).getByRole("combobox", { name: /^Tipo/ }) as HTMLButtonElement
    expect(kind.disabled).toBe(true)
    expect(kind.textContent).toBe("Propio")
    expect(within(dialog).getByText("El tipo no cambia: el taller ya tiene uso.")).toBeTruthy()
    expect(within(dialog).getByRole("combobox", { name: /^Faena/ }).textContent).toBe("Cholguán")
    choose(dialog, "Faena", "Flor del Laja")
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(actions.updateWorkshopAction).toHaveBeenCalledWith({ id: "w1", name: "Taller Cholguán", kind: "interno", worksiteId: "ws-flor" }))
  })

  it("si la faena del taller ya no está entre las activas, se ofrece marcada como inactiva en vez de perder lo elegido", async () => {
    renderWorkshops([{ id: "w5", name: "Taller Pacífico", isActive: true, usage: 0, usageText: "", kind: "interno", worksiteId: "ws-pac", worksiteName: "Pacífico" }])
    fireEvent.click(tableRow("Taller Pacífico").getByRole("button", { name: "Editar «Taller Pacífico»" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByRole("combobox", { name: /^Faena/ }).textContent).toBe("Pacífico (inactiva)")
  })

  it("el error del servidor (tipo con uso, nombre repetido) sale bajo su campo", async () => {
    renderWorkshops()
    fireEvent.click(tableRow("Taller Suelto").getByRole("button", { name: "Editar «Taller Suelto»" }))
    const dialog = await screen.findByRole("dialog")
    actions.updateWorkshopAction.mockResolvedValueOnce({ ok: false, field: "name", message: "Ya existe un taller llamado «Maestranza Melo»." })
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar cambios" }))
    expect((await within(dialog).findByText("Ya existe un taller llamado «Maestranza Melo».")).id).toBe("catalog-entry-name-error")
    actions.updateWorkshopAction.mockResolvedValueOnce({ ok: false, field: "kind", message: "El tipo no cambia: el taller ya tiene uso." })
    // El error se pinta antes de que el botón deje «Guardando…»: en una máquina lenta (CI) hay que esperar a que vuelva.
    fireEvent.click(await within(dialog).findByRole("button", { name: "Guardar cambios" }))
    expect((await within(dialog).findByText("El tipo no cambia: el taller ya tiene uso.")).id).toBe("workshop-kind-error")
  })

  it("renombrar sigue funcionando por la acción de siempre en los demás catálogos", async () => {
    actions.renameCatalogEntryAction.mockResolvedValue({ ok: true, data: { id: "b1", name: "Scania AB" } })
    render(<CatalogsWorkbench catalog="brands" rows={ROWS} counts={COUNTS} worksites={WORKSITES} />)
    fireEvent.click(tableRow("Scania").getByRole("button", { name: "Renombrar «Scania»" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).queryByRole("combobox")).toBeNull()
    fireEvent.change(within(dialog).getByLabelText(/Nombre de la marca/), { target: { value: "Scania AB" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar nombre" }))
    await waitFor(() => expect(actions.renameCatalogEntryAction).toHaveBeenCalledWith({ catalog: "brands", id: "b1", name: "Scania AB" }))
  })
})
