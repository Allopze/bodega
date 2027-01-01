// @vitest-environment jsdom
import type * as React from "react"
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PortalPerson } from "@/lib/services/client-portal/access"
import { PeopleTable } from "./people-table"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/mandantes/c-1",
  useSearchParams: () => new URLSearchParams("vista=personas"),
}))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}))
vi.mock("../actions", () => ({ resendInvitationAction: vi.fn(), restoreAccessAction: vi.fn(), revokeAccessAction: vi.fn() }))

afterEach(cleanup)

const person = (name: string, status: PortalPerson["status"]): PortalPerson => ({ userId: name, name, email: `${name}@mandante.test`, jobTitle: null, status, lastVisitAt: null })
const PEOPLE = [person("Ana", "activa"), person("Beto", "vencida")]
function show(props: Partial<React.ComponentProps<typeof PeopleTable>> = {}) {
  render(<PeopleTable people={PEOPLE} canManage canInvite portalOpen clientName="Forestal S.A." {...props} />)
  return within(screen.getByRole("table"))
}

describe("las personas de un mandante", () => {
  it("la invitación vencida se reenvía desde la fila", () => {
    expect(show().getAllByRole("button", { name: /^Reenviar invitación/ }).map((button) => button.getAttribute("aria-label"))).toEqual(["Reenviar invitación: Beto"])
    expect(screen.getByRole("link", { name: /^Requiere tu atención ?1$/ })).toBeTruthy()
  })

  it("con el portal cerrado no se ofrece: el servidor la rechaza", () => {
    expect(show({ portalOpen: false, canInvite: false }).queryByRole("button", { name: /^Reenviar invitación/ })).toBeNull()
    expect(screen.queryByRole("link", { name: /Requiere tu atención/ })).toBeNull()
  })

  it("quien no da accesos no la ve", () => {
    expect(show({ canManage: false, canInvite: false }).queryByRole("button", { name: /^Reenviar invitación/ })).toBeNull()
  })

  it("vacía, habla del botón de arriba sólo si está", () => {
    show({ people: [] })
    expect(screen.getAllByText(/con el botón de arriba/).length).toBeGreaterThan(0)
    cleanup()
    show({ people: [], canInvite: false, portalOpen: false })
    expect(screen.queryByText(/con el botón de arriba/)).toBeNull()
  })
})
