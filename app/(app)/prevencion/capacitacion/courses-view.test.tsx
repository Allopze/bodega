// @vitest-environment jsdom
/**
 * La vista «Cursos» de /prevencion/capacitacion: lista de cursos del año con su
 * origen, sus sesiones y cómo cuentan en el programa preventivo; la ficha y el
 * alta se abren por URL (`?curso=`, `?nuevo=1`) y se cierran sin perder el resto.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { CourseListItem } from "./training-view"

let search = "vista=cursos&year=2026"
const replace = vi.fn()
const detailAction = vi.fn()
const createAction = vi.fn()
const setActive = vi.fn()
const toastSuccess = vi.fn()

vi.mock("next/navigation", () => ({
  usePathname: () => "/prevencion/capacitacion",
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("./actions", () => ({
  createTrainingCourseAction: (...args: unknown[]) => createAction(...args),
  setTrainingCourseActiveAction: (...args: unknown[]) => setActive(...args),
  annulCourseAttendeeAction: vi.fn(),
  annulCourseSessionAction: vi.fn(),
}))
vi.mock("./course-detail-actions", () => ({ getTrainingCourseDetailAction: (...args: unknown[]) => detailAction(...args) }))
vi.mock("@/components/prevention/pdtp-links/programa-preventivo-section", () => ({
  ProgramaPreventivoSection: (props: { instrument: unknown; instrumentLabel: string; kindLabel: string }) => (
    <section aria-label="Programa preventivo" data-instrument={JSON.stringify(props.instrument)} data-kind={props.kindLabel}>{props.instrumentLabel}</section>
  ),
}))
vi.mock("@/lib/toast", () => ({ toast: { success: (...a: unknown[]) => toastSuccess(...a), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

const { CoursesView } = await import("./courses-view")

const course = (over: Partial<CourseListItem> = {}): CourseListItem => ({
  id: "ptci-1",
  code: "CAP-12",
  title: "Trabajo en altura",
  itemType: "course",
  audience: "Todo el personal",
  origin: "catalog",
  isActive: true,
  sessionCount: 4,
  linkCount: 2,
  ...over,
})

type ViewProps = React.ComponentProps<typeof CoursesView>
function renderView(over: Partial<ViewProps> = {}) {
  const props: ViewProps = {
    courses: [
      course(),
      course({ id: "ptci-2", code: "CUR-001", title: "Primeros auxilios", origin: "user", sessionCount: 0, linkCount: 0 }),
      course({ id: "ptci-3", code: "CUR-002", title: "Manejo defensivo", origin: "user", isActive: false, sessionCount: 1, linkCount: 1 }),
    ],
    hasMore: false,
    page: 1,
    year: 2026,
    search: "",
    years: [2026],
    canRecord: true,
    loadError: null,
    ...over,
  }
  return render(<CoursesView {...props} />)
}

/** La tabla y las tarjetas móviles conviven en el DOM: la tabla es una sola. */
const table = () => within(screen.getByRole("table"))
const rowOf = (title: string) => table().getByRole("link", { name: title }).closest("tr")!

beforeEach(() => {
  search = "vista=cursos&year=2026"
  detailAction.mockResolvedValue({ ok: false, message: "sin detalle" })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("lista de cursos", () => {
  it("cada curso dice su código, de dónde vino, cuántas sesiones tiene y cómo cuenta en el programa preventivo", () => {
    renderView()
    const first = within(rowOf("Trabajo en altura"))
    expect(first.getByText("CAP-12")).toBeTruthy()
    expect(first.getByText(/Del programa anual/)).toBeTruthy()
    expect(first.getByText("2 actividades vinculadas")).toBeTruthy()
    expect(first.getByText("4")).toBeTruthy()

    const second = within(rowOf("Primeros auxilios"))
    expect(second.getByText(/Creado en la plataforma/)).toBeTruthy()
    expect(second.getByText("Sin vincular")).toBeTruthy()
  })

  it("un curso sin vincular ofrece la acción que lo resuelve, y la ficha se abre por URL conservando el resto", () => {
    renderView()
    const link = within(rowOf("Primeros auxilios")).getByRole("link", { name: "Vincular actividad a CUR-001" })
    const href = new URL(link.getAttribute("href")!, "http://x")
    expect(href.pathname).toBe("/prevencion/capacitacion")
    expect(href.searchParams.get("curso")).toBe("ptci-2")
    expect(href.searchParams.get("vista")).toBe("cursos")
    expect(href.searchParams.get("year")).toBe("2026")
  })

  it("quien sólo consulta ve «Sin vincular» sin acción para vincular", () => {
    renderView({ canRecord: false })
    expect(within(rowOf("Primeros auxilios")).getByText("Sin vincular")).toBeTruthy()
    expect(screen.queryByRole("link", { name: /Vincular actividad a/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Acciones de curso/ })).toBeNull()
  })

  it("quien registra capacitación pero no administra el programa preventivo ve el estado sin una acción que terminaría en «Pídeselo a …»", () => {
    renderView({ canRecord: true, canLink: false })
    expect(within(rowOf("Primeros auxilios")).getByText("Sin vincular")).toBeTruthy()
    expect(screen.queryByRole("link", { name: /Vincular actividad a/ })).toBeNull()
    // Sigue pudiendo crear cursos y activar los suyos.
    expect(within(rowOf("Primeros auxilios")).getByRole("button", { name: "Acciones de curso CUR-001" })).toBeTruthy()
  })

  it("sólo se marca lo que se aparta de lo normal: un curso inactivo", () => {
    renderView()
    expect(within(rowOf("Manejo defensivo")).getByText("Inactivo")).toBeTruthy()
    expect(within(rowOf("Trabajo en altura")).queryByText("Activo")).toBeNull()
    expect(within(rowOf("Trabajo en altura")).queryByText("Inactivo")).toBeNull()
  })

  it("activar y desactivar existe sólo para los cursos creados en la plataforma", () => {
    renderView()
    expect(within(rowOf("Trabajo en altura")).queryByRole("button", { name: /^Acciones de curso/ })).toBeNull()
    expect(within(rowOf("Primeros auxilios")).getByRole("button", { name: "Acciones de curso CUR-001" })).toBeTruthy()
  })

  it("desactivar pide confirmar y explica la consecuencia; activar es inmediato", async () => {
    setActive.mockResolvedValue({ ok: true, message: "Curso desactivado." })
    renderView()
    fireEvent.pointerDown(within(rowOf("Primeros auxilios")).getByRole("button", { name: "Acciones de curso CUR-001" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Desactivar" }))
    const dialog = await screen.findByRole("dialog", { name: "Desactivar CUR-001" })
    expect(within(dialog).getByText(/quedan pendientes de habilitación/)).toBeTruthy()
    expect(setActive).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar curso" }))
    await waitFor(() => expect(setActive).toHaveBeenCalledWith({ id: "ptci-2", active: false }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Curso desactivado."))

    setActive.mockResolvedValue({ ok: true, message: "Curso activado." })
    fireEvent.pointerDown(within(rowOf("Manejo defensivo")).getByRole("button", { name: "Acciones de curso CUR-002" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Activar" }))
    await waitFor(() => expect(setActive).toHaveBeenLastCalledWith({ id: "ptci-3", active: true }))
  })

  it("el buscador es el de la lista (la ruta oculta el de la cabecera) y está rotulado", () => {
    renderView()
    expect(screen.getByRole("searchbox", { name: "Buscar curso por código o nombre" })).toBeTruthy()
  })
})

describe("tarjetas móviles (TB6)", () => {
  // Los títulos del programa anual llegan a 283 caracteres. Con la columna implícita del `grid` (`auto`) uno solo,
  // de una línea (`truncate`), fijaba el ancho mínimo de la columna: cada tarjeta medía 1.642 px a 390 px y
  // «Programa preventivo» y su acción quedaban fuera de la pantalla (H3 del recorrido 2026-12-21). jsdom no mide
  // la caja, así que se guarda la causa: la columna es `minmax(0, 1fr)` y cada `li` puede encogerse.
  const LONG_TITLE = "Realizar Charlas de Seguridad para reforzar las conductas seguras. ".repeat(4).trim()

  function mobileList(container: HTMLElement) {
    const list = container.querySelector<HTMLUListElement>("ul[class~='md:hidden']")
    if (!list) throw new Error("no se encontró la lista móvil")
    return list
  }

  it("la columna de la lista móvil es minmax(0, 1fr) y cada tarjeta puede encogerse: un título larguísimo no la ensancha", () => {
    const { container } = renderView({ courses: [course({ id: "c-long", title: LONG_TITLE }), course()] })
    const list = mobileList(container)
    expect(LONG_TITLE.length).toBeGreaterThan(250)
    expect(list.className).toContain("grid-cols-1")
    const items = within(list).getAllByRole("listitem")
    expect(items).toHaveLength(2)
    for (const item of items) expect(item.className).toContain("min-w-0")
    for (const card of within(list).getAllByRole("article")) expect(card.className).toContain("min-w-0")
  })

  it("la tabla no está dentro de la lista móvil y sólo se muestra desde `md`: la tarjeta no arrastra su ancho", () => {
    const { container } = renderView({ courses: [course({ id: "c-long", title: LONG_TITLE })] })
    expect(mobileList(container).querySelector("table")).toBeNull()
    const region = screen.getByRole("table").closest("[data-table-scroll]")!
    expect(region.className).toContain("hidden")
    expect(region.className).toContain("md:block")
    expect(region.className).toContain("overflow-x-auto")
  })

  it("el título pasa a dos líneas en vez de cortarse en una: las charlas del programa anual sólo se distinguen al final", () => {
    const { container } = renderView({ courses: [course({ id: "c-long", title: LONG_TITLE })] })
    const title = within(mobileList(container)).getByRole("link", { name: LONG_TITLE })
    // El enlace ya no es hijo directo del encabezado (`[&>a]:truncate` lo cortaría en una línea).
    expect(title.parentElement!.tagName).toBe("SPAN")
    expect(title.parentElement!.className).toContain("line-clamp-2")
    expect(title.parentElement!.className).toContain("whitespace-normal")
  })

  it("la tarjeta dice las sesiones junto a la identidad y deja un solo dato: el programa preventivo", () => {
    const { container } = renderView()
    const card = within(mobileList(container)).getAllByRole("article")[0]!
    expect(within(card).getByText(/4 sesiones/)).toBeTruthy()
    expect(card.querySelectorAll("dt")).toHaveLength(1)
  })

  it("cada tarjeta lleva la identidad, el estado del vínculo con su acción y a lo más dos datos", () => {
    const { container } = renderView()
    const cards = within(mobileList(container)).getAllByRole("article")
    expect(cards).toHaveLength(3)
    for (const card of cards) {
      expect(card.querySelectorAll("dt").length).toBeLessThanOrEqual(2)
      expect(within(card).getByRole("heading", { level: 2 })).toBeTruthy()
      expect(within(card).getByText(/Programa preventivo/)).toBeTruthy()
    }
    const unlinked = cards.find((card) => within(card).queryByText("Primeros auxilios"))!
    expect(within(unlinked).getByText("Sin vincular")).toBeTruthy()
    expect(within(unlinked).getByRole("link", { name: "Vincular actividad a CUR-001" })).toBeTruthy()
  })
})

describe("vacíos y errores", () => {
  it("sin cursos en el año: explica, y la acción real abre el alta por URL", () => {
    renderView({ courses: [] })
    expect(screen.getByRole("heading", { name: "Aún no hay cursos en 2026" })).toBeTruthy()
    const cta = screen.getByRole("link", { name: "Nuevo curso" })
    expect(new URL(cta.getAttribute("href")!, "http://x").searchParams.get("nuevo")).toBe("1")
  })

  it("quien no puede crear ve el vacío sin botón", () => {
    renderView({ courses: [], canRecord: false })
    expect(screen.queryByRole("link", { name: "Nuevo curso" })).toBeNull()
  })

  it("una búsqueda sin resultados lo dice y ofrece limpiarla", () => {
    search = "vista=cursos&year=2026&q=zzz"
    renderView({ courses: [], search: "zzz" })
    expect(screen.getByRole("heading", { name: "Sin coincidencias" })).toBeTruthy()
    const clear = screen.getByRole("link", { name: "Limpiar búsqueda" })
    expect(new URL(clear.getAttribute("href")!, "http://x").searchParams.has("q")).toBe(false)
  })

  it("si el servidor no pudo armar la lista lo dice, en vez de mostrar un vacío falso", () => {
    renderView({ courses: [], loadError: "No tienes permisos para realizar esta acción" })
    expect(screen.getByText("No se pudo cargar la lista de cursos")).toBeTruthy()
    expect(screen.getByText("No tienes permisos para realizar esta acción")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: /Aún no hay cursos/ })).toBeNull()
  })
})

describe("paginación", () => {
  it("sin más páginas no hay paginación; con más, «Siguiente» sube la página y conserva la búsqueda", () => {
    const { unmount } = renderView()
    expect(screen.queryByRole("navigation", { name: "Paginación de cursos" })).toBeNull()
    unmount()

    search = "vista=cursos&year=2026&q=alt"
    renderView({ hasMore: true, search: "alt" })
    const nav = screen.getByRole("navigation", { name: "Paginación de cursos" })
    const next = within(nav).getByRole("link", { name: "Siguiente" })
    const params = new URL(next.getAttribute("href")!, "http://x").searchParams
    expect(params.get("page")).toBe("2")
    expect(params.get("q")).toBe("alt")
    expect(within(nav).getByRole("button", { name: "Anterior" })).toHaveProperty("disabled", true)
  })

  it("en la página 2 «Anterior» vuelve a la primera quitando `page`", () => {
    search = "vista=cursos&year=2026&page=2"
    renderView({ page: 2 })
    const prev = within(screen.getByRole("navigation", { name: "Paginación de cursos" })).getByRole("link", { name: "Anterior" })
    expect(new URL(prev.getAttribute("href")!, "http://x").searchParams.has("page")).toBe(false)
  })
})

describe("accesibilidad de los paneles", () => {
  it("«Nuevo curso» y la ficha tienen descripción: Radix no avisa «Missing Description or aria-describedby»", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    search = "vista=cursos&year=2026&nuevo=1"
    detailAction.mockResolvedValue({ ok: false, message: "sin detalle" })
    const { unmount } = renderView()
    const dialog = await screen.findByRole("dialog", { name: "Nuevo curso" })
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy()
    expect(document.getElementById(dialog.getAttribute("aria-describedby")!)).toBeTruthy()
    unmount()
    cleanup()
    search = "vista=cursos&year=2026&curso=ptci-2"
    renderView()
    const sheet = await screen.findByRole("dialog")
    expect(document.getElementById(sheet.getAttribute("aria-describedby")!)).toBeTruthy()
    expect(warn.mock.calls.filter(([message]) => String(message).includes("Missing `Description`"))).toEqual([])
    warn.mockRestore()
  })
})

describe("ficha y alta por URL", () => {
  it("?curso= abre la ficha de ese curso con su programa preventivo listo para vincular", async () => {
    search = "vista=cursos&year=2026&curso=ptci-2"
    detailAction.mockResolvedValue({
      ok: true,
      data: {
        id: "ptci-2", code: "CUR-001", title: "Primeros auxilios", itemType: "course", audience: "Todo el personal", origin: "user",
        isActive: true, catalogVersion: "programa-capacitacion-2026-v1", year: 2026, sessions: [], sessionsTruncated: false,
      },
    })
    renderView()
    expect(detailAction).toHaveBeenCalledWith("ptci-2")
    const dialog = await screen.findByRole("dialog", { name: /Primeros auxilios/ })
    const section = await within(dialog).findByRole("region", { name: "Programa preventivo" })
    expect(JSON.parse(section.getAttribute("data-instrument")!)).toEqual({ sourceType: "capacitacion_ocurrencia", sourceId: "ptci-2", eventType: "close" })
    expect(section.getAttribute("data-kind")).toBe("Curso")
    expect(section.textContent).toBe("CUR-001 · Primeros auxilios")
  })

  it("un clic en el curso abre su ficha al instante (sin esperar a la URL) y la URL queda con el curso", async () => {
    renderView()
    fireEvent.click(table().getByRole("link", { name: "Primeros auxilios" }))
    expect(await screen.findByRole("dialog", { name: /Cargando|Curso|Primeros/ })).toBeTruthy()
    expect(detailAction).toHaveBeenCalledWith("ptci-2")
    const [href, options] = replace.mock.calls[0]!
    expect(new URL(href as string, "http://x").searchParams.get("curso")).toBe("ptci-2")
    expect(options).toEqual({ scroll: false })
  })

  it("con Ctrl o Cmd el enlace de la ficha se deja al navegador (nueva pestaña): no se abre aquí", () => {
    renderView()
    fireEvent.click(table().getByRole("link", { name: "Primeros auxilios" }), { ctrlKey: true })
    fireEvent.click(table().getByRole("link", { name: "Primeros auxilios" }), { metaKey: true })
    expect(detailAction).not.toHaveBeenCalled()
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("«Nuevo curso» del vacío abre el alta al instante", async () => {
    renderView({ courses: [] })
    fireEvent.click(screen.getByRole("link", { name: "Nuevo curso" }))
    expect(await screen.findByRole("dialog", { name: "Nuevo curso" })).toBeTruthy()
  })

  it("cerrar la ficha quita sólo `curso` de la URL (replace, sin mover el scroll)", async () => {
    search = "vista=cursos&year=2026&page=2&curso=ptci-2"
    detailAction.mockResolvedValue({ ok: false, message: "No encontrado" })
    renderView({ page: 2 })
    const dialog = await screen.findByRole("dialog")
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Cerrar" })[0]!)
    await waitFor(() => expect(replace).toHaveBeenCalled())
    const [href, options] = replace.mock.calls.at(-1)!
    const params = new URL(href as string, "http://x").searchParams
    expect(params.has("curso")).toBe(false)
    expect(params.get("page")).toBe("2")
    expect(params.get("vista")).toBe("cursos")
    expect(options).toEqual({ scroll: false })
  })

  it("?curso=vencen no es un curso: es el parámetro del control anual y no abre ninguna ficha", () => {
    search = "vista=cursos&curso=vencen"
    renderView()
    expect(detailAction).not.toHaveBeenCalled()
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("?nuevo=1 abre «Nuevo curso»", async () => {
    search = "vista=cursos&year=2026&nuevo=1"
    renderView()
    expect(await screen.findByRole("dialog", { name: "Nuevo curso" })).toBeTruthy()
  })

  it("?nuevo=1 sin permiso de registrar no abre el alta", () => {
    search = "vista=cursos&year=2026&nuevo=1"
    renderView({ canRecord: false })
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("al crear el curso se abre su ficha: `nuevo` sale de la URL, `curso` entra y `volver` se conserva", async () => {
    search = "vista=cursos&year=2026&nuevo=1&volver=%2Fprevencion%2Fpdtp%2Fp-1%2Fhabilitacion"
    createAction.mockResolvedValue({ ok: true, message: "Curso CUR-003 creado.", data: { id: "ptci-9", code: "CUR-003" } })
    renderView()
    const dialog = await screen.findByRole("dialog", { name: "Nuevo curso" })
    fireEvent.change(within(dialog).getByLabelText(/Nombre del curso/), { target: { value: "Trabajo en espacios confinados" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear curso" }))

    await waitFor(() => expect(createAction).toHaveBeenCalledWith({ title: "Trabajo en espacios confinados", audience: "Todo el personal", year: 2026, active: true }))
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
    const [href, options] = replace.mock.calls[0]!
    const params = new URL(href as string, "http://x").searchParams
    expect(params.get("curso")).toBe("ptci-9")
    expect(params.has("nuevo")).toBe(false)
    expect(params.get("volver")).toBe("/prevencion/pdtp/p-1/habilitacion")
    expect(options).toEqual({ scroll: false })
    expect(toastSuccess).toHaveBeenCalledWith("Curso CUR-003 creado.")
  })

  it("con ?volver= válido la vista ofrece «Volver al programa preventivo»; con uno externo, nada", () => {
    search = "vista=cursos&year=2026&volver=%2Fprevencion%2Fpdtp%2Fp-1%2Feditar"
    const { unmount } = renderView()
    const back = screen.getByRole("link", { name: "Volver al programa preventivo" })
    expect(back.getAttribute("href")).toBe("/prevencion/pdtp/p-1/editar")
    unmount()

    search = "vista=cursos&year=2026&volver=https%3A%2F%2Fejemplo.cl"
    renderView()
    expect(screen.queryByRole("link", { name: "Volver al programa preventivo" })).toBeNull()
  })
})
