// @vitest-environment jsdom
import type * as React from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { portalStepsFor, type PortalPermissions } from "@/lib/client-portal/next-step"
import type { ClientOverview } from "@/lib/services/client-portal/overview"
import { OverviewTable } from "./overview-table"

const params = vi.hoisted(() => ({ value: "" }))
const actions = vi.hoisted(() => ({ resend: vi.fn() }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mandantes",
  useSearchParams: () => new URLSearchParams(params.value),
}))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}))
vi.mock("../actions", () => ({ invitePersonAction: vi.fn(), resendInvitationAction: actions.resend }))

afterEach(() => { cleanup(); vi.clearAllMocks(); params.value = "" })

const NO_EQUIPMENT = { todos: 0, taller: 0, documentos: 0, preventiva: 0 }
const ANA = { userId: "u-ana", name: "Ana Soto", status: "activa" as const, lastVisitAt: "2026-12-30T12:00:00Z" }
const expired = (name: string) => ({ userId: `u-${name}`, name, status: "vencida" as const, lastVisitAt: null })
const client = (name: string, over: Partial<ClientOverview> = {}): ClientOverview => ({
  id: name, name, rut: "1-9", isActive: true,
  contracts: [{ id: `k-${name}`, name: "Residuos", worksiteId: "ws-1", worksiteName: "Cholguán" }],
  equipment: { ...NO_EQUIPMENT, todos: 3 }, people: [ANA],
  lastReport: { id: "r-1", title: "Informe de diciembre", publishedAt: "2026-12-28T12:00:00Z", openings: [] },
  blocks: ["equipos", "documentos", "mantencion", "informes"], reachesAll: true,
  ...over,
})
const EMPTY = { equipment: NO_EQUIPMENT, people: [], lastReport: null }
const CLIENTS = [
  client("En orden"),
  client("Sin definir", { ...EMPTY, blocks: [] }),
  client("Sin equipos", EMPTY),
  client("Sin faena", { ...EMPTY, contracts: [{ id: "k-t", name: "Transversal", worksiteId: null, worksiteName: null }] }),
  client("Sin gente", { people: [], lastReport: null }),
  client("Con invitación vencida", { people: [expired("Beto Lara")] }),
  client("Sin informes", { lastReport: null }),
  client("Terminado", { ...EMPTY, contracts: [] }),
]

const ADMIN: PortalPermissions = { contracts: true, assign: true, invite: true, configure: true }
const NOBODY: PortalPermissions = { contracts: false, assign: false, invite: false, configure: false }
function show(can: PortalPermissions, { clients = CLIENTS, scoped = false } = {}) {
  render(<OverviewTable clients={clients.map((item) => ({ ...item, steps: portalStepsFor(item, can) }))} scoped={scoped} actionable={Object.values(can).some(Boolean)} />)
  // La tarjeta del teléfono también está en el DOM.
  return within(screen.getByRole("table", { name: "Mandantes" }))
}
const row = (table: ReturnType<typeof show>, name: string) => within(table.getByRole("link", { name }).closest("tr")!)
const names = (table: ReturnType<typeof show>) => table.getAllByRole("row").slice(1).map((item) => within(item).getAllByRole("link")[0]!.textContent)
/** Lo que se puede hacer en cada fila, en el orden en que se ve. */
const steps = (table: ReturnType<typeof show>) => [...table.queryAllByRole("button"), ...table.queryAllByRole("link")]
  .map((node) => node.getAttribute("aria-label")).filter((label) => label?.includes(": "))

describe("la portada de Mandantes", () => {
  it("cada fila lleva a lo más un botón: el de lo primero que falta y puede hacer quien mira", () => {
    const table = show(ADMIN)
    expect(steps(table).sort()).toEqual([
      "Asignar equipos: Sin equipos", "Crear contrato en la faena: Sin faena", "Elegir qué ve: Sin definir", "Invitar al portal: Sin gente", "Reenviar invitación: Beto Lara",
    ])
    expect(table.getByRole("link", { name: "Asignar equipos: Sin equipos" }).getAttribute("href")).toBe("/admin/faenas/ws-1")
    expect(table.getByRole("link", { name: "Elegir qué ve: Sin definir" }).getAttribute("href")).toBe("/admin/portal-mandantes?mandante=Sin definir")
  })

  it("lo que resuelve quien mira va primero, y lo terminado al final", () => {
    expect(names(show(ADMIN))).toEqual(["Sin definir", "Sin equipos", "Sin faena", "Sin gente", "Con invitación vencida", "En orden", "Sin informes", "Terminado"])
  })

  it("quien sólo consulta no ve el filtro ni botones, sino quién hace cada cosa", () => {
    const table = show(NOBODY)
    expect(screen.queryByRole("link", { name: /Requiere tu atención/ })).toBeNull()
    expect(steps(table)).toEqual([])
    expect(row(table, "Sin equipos").getByText("Los asigna un administrador de la plataforma")).toBeTruthy()
    expect(row(table, "Sin faena").getByText("Lo corrige un administrador de la plataforma")).toBeTruthy()
    expect(row(table, "Sin gente").getByText("Los invita la jefatura")).toBeTruthy()
    expect(row(table, "Con invitación vencida").getByText("La reenvía la jefatura")).toBeTruthy()
    expect(row(table, "Sin definir").getByText("Lo define la jefatura")).toBeTruthy()
    // No tener informes no es una falta: el portal sirve con lo que la plataforma ya sabe.
    expect(row(table, "Sin informes").getByText("Ninguno todavía")).toBeTruthy()
  })

  it("dice qué ve cada uno con el nombre de sus secciones, y de sus equipos sólo lo que de verdad ve", () => {
    const expiredDocs = { ...NO_EQUIPMENT, todos: 3, documentos: 1 }
    const table = show(ADMIN, { clients: [client("Con todo", { equipment: expiredDocs }), client("Con cifras", { equipment: expiredDocs, blocks: ["uso", "accidentes"] }), client("Sin equipo alguno", { blocks: ["dotacion"] })] })
    expect(row(table, "Con todo").getByText("Equipos, Informes")).toBeTruthy()
    expect(row(table, "Con todo").getByText("3 equipos, 1 con documentos vencidos")).toBeTruthy()
    expect(row(table, "Con cifras").getByText("Disponibilidad y uso, Seguridad")).toBeTruthy()
    expect(row(table, "Con cifras").getByText("3 equipos")).toBeTruthy()
    expect(row(table, "Sin equipo alguno").queryByText(/equipos/)).toBeNull()
  })

  it("el administrador de contrato define lo que ve un mandante suyo", () => {
    const table = show({ ...NOBODY, configure: true }, { scoped: true })
    expect(steps(table)).toEqual(["Elegir qué ve: Sin definir"])
    expect(table.getByText("La reenvía la jefatura")).toBeTruthy()
    expect(screen.getByRole("link", { name: /^Requiere tu atención ?1$/ })).toBeTruthy()
  })

  it("a quien ve sólo sus faenas no le dice que el mandante no tiene nada: no lo sabe", () => {
    const table = show({ ...NOBODY, configure: true }, { scoped: true })
    expect(row(table, "Sin equipos").getByText("Ningún equipo en tus faenas")).toBeTruthy()
    expect(row(table, "Sin informes").getByText("Ninguno en tus faenas")).toBeTruthy()
    expect(table.queryByText("Ninguno todavía")).toBeNull()
  })

  it("«Requiere tu atención» deja sólo las filas con botón", () => {
    params.value = "atencion=1"
    expect(names(show(ADMIN))).toEqual(["Sin definir", "Sin equipos", "Sin faena", "Sin gente", "Con invitación vencida"])
  })

  it("no da por adentro a quien todavía no puede entrar", () => {
    const pending = row(show(ADMIN), "Con invitación vencida")
    expect(pending.getByText("Nadie todavía")).toBeTruthy()
    expect(pending.getByText("La invitación de Beto Lara venció")).toBeTruthy()
  })

  it("mientras reenvía una invitación no deja reenviar otra: la segunda ventana taparía el enlace de la primera", () => {
    actions.resend.mockReturnValue(new Promise(() => undefined))
    const table = show(ADMIN, { clients: [client("Uno", { people: [expired("Beto Lara")] }), client("Dos", { people: [expired("Ceci Mora")] })] })
    fireEvent.click(table.getByRole("button", { name: "Reenviar invitación: Beto Lara" }))
    expect((table.getByRole("button", { name: "Reenviar invitación: Ceci Mora" }) as HTMLButtonElement).disabled).toBe(true)
    expect(actions.resend).toHaveBeenCalledExactlyOnceWith("u-Beto Lara")
  })
})
