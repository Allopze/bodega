// @vitest-environment jsdom
/**
 * `/compras?estado=emitidas` — la vista de destino de las cifras «OC emitidas»
 * (UIUX-08, ADQ-01).
 *
 * La bandeja de Compras sólo admite `draft`/`cancelled`, así que los seis
 * enlaces del tablero, Analítica y Reportes aterrizaban en una población que no
 * contenía las OC que la cifra cuenta. La corrección vive acá: una vista más de
 * la misma lista, con `issuedOrderPredicate` y la ventana del período.
 *
 * La página es un Server Component: se la renderiza con una base simulada que
 * registra a qué tabla y con qué predicado se pregunta, y se lee el DOM que
 * recibiría el usuario.
 */
import { render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PgDialect } from "drizzle-orm/pg-core"
import type { SQL } from "drizzle-orm"

type Row = Record<string, unknown>
type Call = { table: string; keys: string[]; where?: unknown; groupBy?: unknown }

const state = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; keys: string[]; where?: unknown; groupBy?: unknown }>,
  orders: [] as Array<Record<string, unknown>>,
  params: new URLSearchParams(),
  exportHref: null as string | null,
}))

/**
 * Responde según la tabla y las columnas pedidas. La bandeja y las tabs cuentan
 * con `groupBy(status)`; la lista y su paginador piden `id`/`code`/`total`.
 */
function rowsFor(call: Call): Row[] {
  const has = (key: string) => call.keys.includes(key)
  switch (call.table) {
    case "worksites": return []
    case "suppliers": return []
    case "purchase_orders":
      // La lista: la página pide las columnas de la fila.
      if (has("code") && has("worksiteId")) return state.orders
      // El total del paginador.
      if (call.keys.length === 1 && has("total")) return [{ total: state.orders.length }]
      // Los contadores por estado de las tabs.
      return []
    default: return []
  }
}

vi.mock("@/db", () => ({
  db: {
    select: (shape: Record<string, unknown>) => ({
      from: (table: Record<symbol, unknown>) => {
        const call: Call = { table: String(table[Symbol.for("drizzle:Name")]), keys: Object.keys(shape) }
        state.calls.push(call)
        const chain: Record<string, unknown> = {
          innerJoin: () => chain,
          where: (condition: unknown) => { call.where = condition; return chain },
          groupBy: (condition: unknown) => { call.groupBy = condition; return chain },
          orderBy: () => chain,
          limit: () => chain,
          offset: () => chain,
          then: (resolve: (rows: Row[]) => unknown, reject: (error: unknown) => unknown) =>
            Promise.resolve().then(() => rowsFor(call)).then(resolve, reject),
        }
        return chain
      },
    }),
  },
}))
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => { throw new Error("NEXT_REDIRECT") }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/compras",
  useSearchParams: () => state.params,
}))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: () => Promise.resolve({ user: { id: "u-1", permissions: [], isGlobal: true, worksiteIds: [] } }),
  can: () => false,
  isGlobalRole: () => true,
  visibleWorksiteIds: () => [],
}))
vi.mock("@/lib/auth/scope", () => ({ isGlobalRole: () => true, visibleWorksiteIds: () => [] }))
// Las dos secciones de la cola de solicitudes no son el objeto de esta prueba.
vi.mock("@/lib/services/purchasing", () => ({
  countPendingPurchaseItems: () => Promise.resolve(0),
  countPendingPurchaseRequests: () => Promise.resolve(0),
  listPendingPurchaseRequests: () => Promise.resolve([]),
}))
vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ actions }: { actions?: React.ReactNode }) => <>{actions}</>,
  Breadcrumbs: () => null,
}))
vi.mock("@/components/ui/page-container", () => ({
  PageContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock("@/components/ui/server-list-filters", () => ({
  ServerListFilters: () => null,
  hasServerListFilters: () => false,
}))
vi.mock("@/components/ui/server-pagination", () => ({
  // Se pinta un `<nav>` con el nombre recibido (y el genérico por omisión, como
  // el componente real) para poder leer el landmark que anuncia cada lista.
  ServerPagination: ({ ariaLabel }: { ariaLabel?: string }) => <nav aria-label={ariaLabel ?? "Paginación"} />,
}))
vi.mock("./compras-actions", () => ({
  ComprasActions: ({ exportHref }: { exportHref?: string | null }) => {
    state.exportHref = exportHref ?? null
    return null
  },
}))
vi.mock("@/components/ui/onboarding-hint", () => ({ OnboardingHint: () => null }))

import ComprasPage from "./page"

const dialect = new PgDialect()
const toSql = (condition: unknown) => condition ? dialect.sqlToQuery(condition as SQL) : { sql: "", params: [] as unknown[] }

/** El WHERE de la consulta de la lista de OC (la que pide las columnas de la fila). */
function listWhere() {
  const call = state.calls.find((entry) => entry.table === "purchase_orders" && entry.keys.includes("code") && entry.keys.includes("worksiteId"))
  if (!call) throw new Error("No se consultó la lista de OC")
  return toSql(call.where)
}

async function renderPage(params: Record<string, string> = {}) {
  state.params = new URLSearchParams(params)
  const tree = await ComprasPage({ searchParams: Promise.resolve(params) })
  return render(tree)
}

beforeEach(() => {
  state.calls.length = 0
  state.orders = []
  state.params = new URLSearchParams()
  state.exportHref = null
})

afterEach(() => { vi.clearAllMocks() })

describe("Compras · vista «Emitidas en el período» (UIUX-08)", () => {
  it("sin `estado=emitidas` la lista sigue siendo la bandeja: borradores y anuladas", async () => {
    await renderPage()
    const { params } = listWhere()

    expect(params).toEqual(expect.arrayContaining(["draft", "cancelled"]))
    expect(params).not.toContain("sent")
    expect(params).not.toContain("closed")
  })

  it("con `estado=emitidas` la lista deja de filtrar por borrador o anulada", async () => {
    await renderPage({ estado: "emitidas" })
    const { params } = listWhere()

    expect(params).not.toContain("draft")
    expect(params).not.toContain("cancelled")
    // Y usa la definición única de «OC emitida»: los seis estados activos.
    expect(params).toEqual(expect.arrayContaining([
      "sent", "partially_office_received", "office_received", "partially_received", "received", "closed",
    ]))
  })

  it("la vista aplica la ventana del período y el proveedor que trae el enlace", async () => {
    await renderPage({ estado: "emitidas", desde: "2026-11-04", hasta: "2026-12-03", proveedor: "sup-1", faena: "ws-1" })
    const { sql, params } = listWhere()

    // `hasta` inclusivo: el límite superior se convierte al día siguiente.
    expect(sql).toMatch(/"issued_at"/)
    expect(params).toEqual(expect.arrayContaining(["2026-11-04", "2026-12-04"]))
    expect(params).toContain("sup-1")
    expect(params).toContain("ws-1")
  })

  // M10: «Exportar Excel» bajaba otra población: el enlace no llevaba la vista
  // (se le quitaba `status`) y mandaba `desde/hasta`, que la ruta no lee.
  it("«Exportar Excel» lleva la vista, la ventana (`from`/`to`), la faena y el proveedor", async () => {
    await renderPage({ estado: "emitidas", desde: "2026-11-04", hasta: "2026-12-03", proveedor: "sup-1", faena: "ws-1" })

    expect(state.exportHref).not.toBeNull()
    const url = new URL(state.exportHref!, "http://x")
    expect(url.pathname).toBe("/api/reportes/export")
    expect(Object.fromEntries(url.searchParams)).toEqual({
      tipo: "compras", status: "emitidas", from: "2026-11-04", to: "2026-12-03", faena: "ws-1", proveedor: "sup-1",
    })
  })

  it("la vista se anuncia en pantalla con su propio título y su pestaña, no con las de la bandeja", async () => {
    await renderPage({ estado: "emitidas", desde: "2026-11-04", hasta: "2026-12-03" })

    expect(screen.getByRole("heading", { name: "OC emitidas en el período" })).toBeDefined()
    expect(screen.queryByRole("heading", { name: "Órdenes de compra generadas" })).toBeNull()
    // A5: la pestaña que cuenta es la de la vista; la salida a la bandeja no
    // anuncia un contador que no le corresponde.
    const tabs = screen.getByRole("navigation", { name: "Etapa de la orden de compra" })
    expect(tabs.textContent).toContain("Emitidas en el período")
    expect(tabs.textContent).toContain("Bandeja de Compras")
    expect(tabs.textContent).not.toContain("Borrador")
  })

  it("la vista no monta la cola de solicitudes sin OC: es otra pregunta", async () => {
    await renderPage({ estado: "emitidas", desde: "2026-11-04", hasta: "2026-12-03" })

    expect(document.body.textContent).not.toMatch(/esperan orden de compra|Solicitudes aprobadas/)
  })

  it("con la lista vacía el estado habla de la ventana y ofrece ampliarla, no de la bandeja", async () => {
    await renderPage({ estado: "emitidas", desde: "2026-11-04", hasta: "2026-12-03" })

    // `DataTable` pinta la tabla y la variante móvil: el estado aparece en las dos.
    expect(screen.getAllByText("Sin OC emitidas en este período").length).toBeGreaterThan(0)
    expect(screen.queryByText("Sin órdenes de compra")).toBeNull()
    const widen = screen.getAllByRole("link", { name: "Ver todas las emitidas" })[0]!
    // Sin período, pero con la vista abierta: es la salida de un vacío por
    // ventana y no la bandeja (que es otra población).
    expect(widen.getAttribute("href")).toBe("/compras?estado=emitidas")
  })
})

describe("Compras · los dos paginadores de la pantalla (a11y)", () => {
  // La bandeja tiene dos listas paginadas —la cola de solicitudes que esperan OC
  // y el registro de OC—, cada una con su propio parámetro (`pendientes` y
  // `page`). Dos `<nav aria-label="Paginación">` son el mismo landmark para quien
  // navega por regiones con un lector de pantalla, y tampoco se distinguen al
  // automatizar: cada uno lleva el nombre de su lista.
  it("cada lista nombra su paginador y ninguna queda con el «Paginación» por omisión", async () => {
    await renderPage()

    expect(screen.getByRole("navigation", { name: "Paginación de pendientes de orden de compra" })).toBeDefined()
    expect(screen.getByRole("navigation", { name: "Paginación de órdenes de compra" })).toBeDefined()
    expect(screen.queryAllByRole("navigation", { name: "Paginación" })).toHaveLength(0)
  })

  it("la vista de emitidas no monta la cola de solicitudes, así que su único paginador es el de las OC", async () => {
    await renderPage({ estado: "emitidas", desde: "2026-11-04", hasta: "2026-12-03" })

    expect(screen.queryByRole("navigation", { name: "Paginación de pendientes de orden de compra" })).toBeNull()
    expect(screen.getByRole("navigation", { name: "Paginación de órdenes de compra" })).toBeDefined()
  })
})
