// @vitest-environment jsdom
import type { ReactNode } from "react"
import { describe, it, expect, afterEach, vi } from "vitest"
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))

// Las server actions no se pueden importar en jsdom; la vista sólo las pasa
// como `action` de un <form>, así que basta con stubs.
vi.mock("@/app/(app)/admin/taxonomia-sst/actions", () => ({
  setDocumentCategoryStatusAction: vi.fn(),
  setDocumentTypeStatusAction: vi.fn(),
  createDocumentCategoryAction: vi.fn(),
  updateDocumentCategoryAction: vi.fn(),
  createDocumentTypeAction: vi.fn(),
  updateDocumentTypeAction: vi.fn(),
  seedDefaultDocumentCategoriesAction: vi.fn(),
}))

// «Programa preventivo» (componente compartido, con sus propias pruebas): aquí se afirma qué instrumento recibe.
vi.mock("@/components/prevention/pdtp-links/programa-preventivo-section", () => ({
  ProgramaPreventivoSection: (props: { instrument: unknown; instrumentLabel: string; kindLabel: string; catalogEditor?: ReactNode }) => (
    <section aria-label="Programa preventivo" data-instrument={JSON.stringify(props.instrument)} data-kind={props.kindLabel}>
      <p>{props.instrumentLabel}</p>
      {props.catalogEditor}
    </section>
  ),
}))

import { TaxonomyView } from "./taxonomy-list"
import { ShellHeaderProvider } from "@/components/layout/header-context"

// El control de densidad sólo aparece desde 8 filas (DENSITY_MIN_ROWS), así
// que el fixture trae las 10 categorías reales de la taxonomía base.
const CATEGORIES = [
  ...Array.from({ length: 9 }, (_, i) => ({
    slug: `cat-${i}`,
    name: `Categoría ${i}`,
    description: `Descripción ${i}`,
    sortOrder: i,
    isActive: true,
  })),
  { slug: "obsoleta", name: "Categoría retirada", description: "Ya no se usa.", sortOrder: 9, isActive: false },
]
CATEGORIES[0] = { slug: "gestion-preventiva", name: "Gestión preventiva", description: "Política, MIPER.", sortOrder: 0, isActive: true }

const TYPES = [
  {
    id: "t1", categorySlug: "gestion-preventiva", code: "POL", name: "Política", description: "",
    defaultConfidentiality: "internal_public", defaultValidityMonths: null, requiresApproval: true,
    requiresAcknowledgment: false, pdtpActivityNumbers: null, pdtpAcknowledgmentActivityNumbers: null, isActive: true,
  },
  {
    id: "t2", categorySlug: "gestion-preventiva", code: "PTS", name: "Procedimiento de trabajo seguro", description: "",
    defaultConfidentiality: "internal_public", defaultValidityMonths: 12, requiresApproval: true,
    requiresAcknowledgment: true, pdtpActivityNumbers: [4], pdtpAcknowledgmentActivityNumbers: null, isActive: false,
  },
  {
    id: "t3", categorySlug: "gestion-preventiva", code: "DIF", name: "Comunicado", description: "",
    defaultConfidentiality: "internal_public", defaultValidityMonths: null, requiresApproval: true,
    requiresAcknowledgment: true, pdtpActivityNumbers: [43], pdtpAcknowledgmentActivityNumbers: [36],
    pdtpCatalogActivityIds: ["cat-43"], pdtpAcknowledgmentCatalogActivityIds: ["cat-36"], isActive: true,
  },
]

const CATALOG_ACTIVITIES = [
  { id: "cat-43", code: "PDT-043-REVISAR-PROCEDIMIENTOS", title: "Revisar procedimientos de trabajo seguro", description: "Revisión anual", status: "active" as const },
  { id: "cat-36", code: "PDT-036-DIFUNDIR-MATRIZ", title: "Difundir la matriz de riesgos MIPER", description: "Difusión por acuse", status: "active" as const },
]

function renderView() {
  return render(
    <ShellHeaderProvider>
      <TaxonomyView
        categories={CATEGORIES}
        activeSlug="gestion-preventiva"
        categoryOptions={CATEGORIES.map((c) => ({ slug: c.slug, name: c.name }))}
        types={TYPES}
        catalogActivities={CATALOG_ACTIVITIES}
      />
    </ShellHeaderProvider>,
  )
}

describe("TaxonomyView", () => {
  afterEach(cleanup)

  it("no gasta una columna Estado en repetir que todo está activo", () => {
    renderView()
    expect(screen.queryAllByRole("columnheader", { name: /Estado/ })).toHaveLength(0)
    // Las activas no llevan badge; sólo las retiradas se marcan. (jsdom
    // renderiza a la vez la tabla y las tarjetas móviles: de ahí el plural.)
    expect(screen.queryAllByText("Activa")).toHaveLength(0)
    expect(screen.queryAllByText("Activo")).toHaveLength(0)
    expect(screen.getAllByText("Inactiva").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Inactivo").length).toBeGreaterThan(0)
  })

  it("da a cada tabla su propio buscador rotulado, sin depender del de la shell", () => {
    renderView()
    expect(screen.getByPlaceholderText("Buscar categorías...")).toBeVisible()
    expect(screen.getByPlaceholderText("Buscar tipos...")).toBeVisible()
  })

  it("ofrece la densidad una sola vez para las dos tablas", () => {
    renderView()
    expect(screen.getAllByRole("group", { name: "Densidad de la tabla" })).toHaveLength(1)
  })

  it("pone 'Nuevo tipo de documento' junto a la tabla de tipos, no en el header de la página", () => {
    renderView()
    const typesPanel = screen.getByRole("region", { name: /Tipos/ })
    expect(within(typesPanel).getByRole("button", { name: "Nuevo tipo de documento" })).toBeVisible()
  })

  it("junta editar y desactivar de cada fila en un menú con nombre, no en íconos sueltos", () => {
    renderView()
    // jsdom monta a la vez la tabla y las tarjetas móviles: de ahí `getAll`.
    expect(screen.getAllByRole("button", { name: "Acciones de categoría Gestión preventiva" }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole("button", { name: "Acciones de tipo de documento Política" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: /^Desactivar / })).toBeNull()
  })

  it("concuerda los contadores en singular y plural", () => {
    renderView()
    const typesPanel = screen.getByRole("region", { name: /Tipos/ })
    expect(within(typesPanel).getByText("3 tipos")).toBeInTheDocument()
    expect(screen.getByText("10 categorías")).toBeInTheDocument()
  })

  /*
   * Desde que el tipo se cablea por identidad, el número es un snapshot que el
   * admin no debe leer como configuración vigente: al primer guardado desde el
   * formulario nuevo queda vacío mientras la acreditación sigue andando por el
   * binding. La columna tiene que mostrar la identidad cableada.
   */
  it("muestra la identidad cableada en las columnas PDTP, no el número histórico", () => {
    renderView()
    const typesPanel = screen.getByRole("region", { name: /Tipos/ })
    expect(within(typesPanel).getAllByText(/PDT-043-REVISAR-PROCEDIMIENTOS/).length).toBeGreaterThan(0)
    expect(within(typesPanel).getAllByText(/PDT-036-DIFUNDIR-MATRIZ/).length).toBeGreaterThan(0)
    expect(within(typesPanel).queryByText("N°43")).toBeNull()
  })

  it("sigue mostrando el número cuando el tipo todavía no tiene identidad cableada", () => {
    renderView()
    const typesPanel = screen.getByRole("region", { name: /Tipos/ })
    expect(within(typesPanel).getAllByText("N°4").length).toBeGreaterThan(0)
  })

  it("emite una celda por columna declarada en ambas tablas", () => {
    // DataTable oculta columnas por posición (`tbody td:nth-child`), así que
    // una fila que emita menos celdas que columnas corre los valores bajo el
    // encabezado equivocado. El propio DataTable avisa en desarrollo; aquí se
    // exige que no tenga nada que avisar.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    renderView()
    expect(warn.mock.calls.filter(([msg]) => String(msg).includes("[DataTable]"))).toEqual([])
    warn.mockRestore()
  })

  it("las acreditaciones por actividad dejaron de estar ocultas: una sola columna «Acreditación general», a la vista", () => {
    renderView()
    const typesPanel = screen.getByRole("region", { name: /Tipos/ })
    expect(within(typesPanel).getAllByRole("columnheader").some((header) => header.textContent?.includes("Acreditación general"))).toBe(true)
    // Ya no hay dos columnas separadas ni escondidas.
    expect(within(typesPanel).queryAllByRole("columnheader", { name: /PDTP al publicar|PDTP por acuse/ })).toHaveLength(0)
  })

  it("publicar y acuse se leen juntos en una celda, una línea por hecho, y un tipo sin nada no muestra líneas", () => {
    renderView()
    const typesPanel = screen.getByRole("region", { name: /Tipos/ })
    const table = within(within(typesPanel).getByRole("table"))
    const row = table.getByText("Comunicado").closest("tr")!
    expect(within(row).getByText(/Al publicar:/)).toBeTruthy()
    expect(within(row).getByText(/Por acuse:/)).toBeTruthy()
    const empty = table.getByText("Política").closest("tr")!
    expect(within(empty).queryByText(/Al publicar:/)).toBeNull()
    expect(within(empty).queryByText(/Por acuse:/)).toBeNull()
  })

  describe("«Programa preventivo» de un tipo", () => {
    const openMenu = (name: string) => fireEvent.pointerDown(screen.getAllByRole("button", { name: `Acciones de tipo de documento ${name}` })[0]!, { button: 0, ctrlKey: false })

    it("el menú de cada fila lo ofrece, entre «Editar» y «Desactivar»", async () => {
      renderView()
      openMenu("Comunicado")
      const items = (await screen.findAllByRole("menuitem")).map((item) => item.textContent)
      expect(items).toEqual(["Editar", "Programa preventivo", "Desactivar"])
    })

    it("abre el panel del tipo: el instrumento es el tipo y su hecho, publicar", async () => {
      renderView()
      openMenu("Comunicado")
      fireEvent.click(await screen.findByRole("menuitem", { name: "Programa preventivo" }))
      const sheet = await screen.findByRole("dialog", { name: "Comunicado" })
      const section = within(sheet).getByRole("region", { name: "Programa preventivo" })
      expect(JSON.parse(section.getAttribute("data-instrument")!)).toEqual({ sourceType: "documento", sourceId: "t3", eventType: "publish" })
      expect(section.getAttribute("data-kind")).toBe("Tipo de documento")
      expect(within(section).getByText("DIF · Comunicado")).toBeTruthy()
    })

    it("el panel tiene descripción: Radix no avisa «Missing Description or aria-describedby»", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      renderView()
      openMenu("Comunicado")
      fireEvent.click(await screen.findByRole("menuitem", { name: "Programa preventivo" }))
      const sheet = await screen.findByRole("dialog", { name: "Comunicado" })
      expect(document.getElementById(sheet.getAttribute("aria-describedby")!)).toBeTruthy()
      expect(warn.mock.calls.filter(([message]) => String(message).includes("Missing `Description`"))).toEqual([])
      warn.mockRestore()
    })

    it("«Por acuse de recibo» cambia al hecho del acuse sin cerrar el panel", async () => {
      renderView()
      openMenu("Comunicado")
      fireEvent.click(await screen.findByRole("menuitem", { name: "Programa preventivo" }))
      const sheet = await screen.findByRole("dialog", { name: "Comunicado" })
      fireEvent.click(within(sheet).getByRole("button", { name: "Por acuse de recibo" }))
      const section = within(sheet).getByRole("region", { name: "Programa preventivo" })
      expect(JSON.parse(section.getAttribute("data-instrument")!)).toEqual({ sourceType: "documento", sourceId: "t3", eventType: "acknowledge" })
      expect(section.getAttribute("data-kind")).toBe("Tipo de documento (acuse)")
    })

    it("«Editar acreditación general» pasa del panel al formulario del tipo, que conserva sus selectores", async () => {
      renderView()
      openMenu("Comunicado")
      fireEvent.click(await screen.findByRole("menuitem", { name: "Programa preventivo" }))
      const sheet = await screen.findByRole("dialog", { name: "Comunicado" })
      fireEvent.click(within(sheet).getByRole("button", { name: "Editar acreditación general" }))
      const form = await screen.findByRole("dialog", { name: "Editar tipo de documento" })
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Comunicado" })).toBeNull())
      // Los selectores de siempre (el vínculo general de catálogo) siguen en el formulario.
      expect(within(form).getByText("Actividades del programa preventivo al publicar")).toBeTruthy()
      expect(within(form).getByText("Actividades del programa preventivo por acuse de recibo")).toBeTruthy()
      expect(within(form).getByText(/usa «Programa preventivo» en el menú del tipo/)).toBeTruthy()
    })
  })
})
