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
vi.mock("../actions", () => ({ invitePersonAction: vi.fn(), publishReportAction: vi.fn(), resendInvitationAction: actions.resend }))

afterEach(() => { cleanup(); vi.clearAllMocks(); params.value = "" })

const NO_EQUIPMENT = { todos: 0, taller: 0, documentos: 0, preventiva: 0 }
const ANA = { userId: "u-ana", name: "Ana Soto", status: "activa" as const, lastVisitAt: "2026-12-30T12:00:00Z" }
const expired = (name: string) => ({ userId: `u-${name}`, name, status: "vencida" as const, lastVisitAt: null })
const client = (name: string, over: Partial<ClientOverview> = {}): ClientOverview => ({
  id: name, name, rut: "1-9", isActive: true,
  contracts: [{ id: `k-${name}`, name: "Residuos", worksiteId: "ws-1", worksiteName: "Cholguán" }],
  equipment: { ...NO_EQUIPMENT, todos: 3 }, people: [ANA],
  lastReport: { id: "r-1", title: "Informe de diciembre", publishedAt: "2026-12-28T12:00:00Z", openings: [] },
  reportTargets: [{ value: "faena:ws-1", label: "Cholguán", worksiteId: "ws-1", contractId: null }],
  ...over,
})
const EMPTY = { equipment: NO_EQUIPMENT, people: [], lastReport: null }
const CLIENTS = [
  client("En orden"),
  client("Sin equipos", EMPTY),
  client("Sin faena", { ...EMPTY, contracts: [{ id: "k-t", name: "Transversal", worksiteId: null, worksiteName: null }] }),
  client("Sin gente", { people: [], lastReport: null }),
  client("Con invitación vencida", { people: [expired("Beto Lara")] }),
  client("Sin informes", { lastReport: null }),
  client("Terminado", { ...EMPTY, contracts: [] }),
]

const ADMIN: PortalPermissions = { contracts: true, assign: true, invite: true, publish: true }
const NOBODY: PortalPermissions = { contracts: false, assign: false, invite: false, publish: false }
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
      "Asignar equipos: Sin equipos", "Crear contrato en la faena: Sin faena", "Invitar al portal: Sin gente", "Reenviar invitación: Beto Lara", "Subir informe: Sin informes",
    ])
    expect(table.getByRole("link", { name: "Asignar equipos: Sin equipos" }).getAttribute("href")).toBe("/admin/faenas/ws-1")
  })

  it("lo que resuelve quien mira va primero, y lo terminado al final", () => {
    expect(names(show(ADMIN))).toEqual(["Sin equipos", "Sin faena", "Sin gente", "Con invitación vencida", "Sin informes", "En orden", "Terminado"])
  })

  it("quien sólo consulta no ve el filtro ni botones, sino quién hace cada cosa", () => {
    const table = show(NOBODY)
    expect(screen.queryByRole("link", { name: /Requiere tu atención/ })).toBeNull()
    expect(steps(table)).toEqual([])
    expect(row(table, "Sin equipos").getByText("Los asigna un administrador de la plataforma")).toBeTruthy()
    expect(row(table, "Sin faena").getByText("Lo corrige un administrador de la plataforma")).toBeTruthy()
    expect(row(table, "Sin gente").getByText("Los invita la jefatura")).toBeTruthy()
    expect(row(table, "Con invitación vencida").getByText("La reenvía la jefatura")).toBeTruthy()
    expect(row(table, "Sin informes").getByText("Lo sube el administrador de contrato")).toBeTruthy()
  })

  it("al administrador de contrato una invitación vencida, que no es suya, no le esconde el informe que sí le toca", () => {
    const table = show({ ...NOBODY, publish: true }, { clients: [client("Mixto", { people: [ANA, expired("Beto Lara")], lastReport: null })], scoped: true })
    expect(steps(table)).toEqual(["Subir informe: Mixto"])
    expect(table.getByText("La reenvía la jefatura")).toBeTruthy()
    expect(screen.getByRole("link", { name: /^Requiere tu atención ?1$/ })).toBeTruthy()
  })

  it("a quien ve sólo sus faenas no le dice que el mandante no tiene nada: no lo sabe", () => {
    const table = show({ ...NOBODY, publish: true }, { scoped: true })
    expect(row(table, "Sin equipos").getByText("Ningún equipo en tus faenas")).toBeTruthy()
    expect(row(table, "Sin informes").getByText("Ninguno en tus faenas")).toBeTruthy()
    expect(table.queryByText("Ninguno todavía")).toBeNull()
  })

  it("«Requiere tu atención» deja sólo las filas con botón", () => {
    params.value = "atencion=1"
    expect(names(show(ADMIN))).toEqual(["Sin equipos", "Sin faena", "Sin gente", "Con invitación vencida", "Sin informes"])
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
