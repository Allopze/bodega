// @vitest-environment jsdom
/**
 * UIUX-128: paginar es `router.replace` con `scroll: false`, no un cambio de
 * `window.location` que recarga el documento; y las cifras de vencidos del
 * inventario de emergencia llevan a donde se ven los equipos.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resolvePagination } from "@/lib/pagination"

let search = ""
const replace = vi.fn()
vi.mock("next/navigation", () => ({
  usePathname: () => "/prevencion/emergencias",
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
}))
const { EmergencyList } = await import("./emergency-list")

const COUNTS = {
  totalPlans: 120,
  approvedPlans: 100,
  draftPlans: 20,
  totalDrills: 4,
  completedDrills: 3,
  needsImprovementDrills: 1,
  totalResources: 40,
  resourcesExpired: 6,
  resourcesOverdueInspection: 3,
  resourcesOutOfService: 2,
}

function renderList(props: Partial<Parameters<typeof EmergencyList>[0]> = {}) {
  return render(
    <EmergencyList
      plans={[]}
      drills={[]}
      worksites={[]}
      canManage={false}
      plansPagination={resolvePagination({ pageParam: "1", totalItems: 120, pageSize: 50 })}
      tab="plans"
      quickFilter="all"
      counts={COUNTS}
      {...props}
    />,
  )
}

beforeEach(() => {
  search = ""
  replace.mockClear()
})
afterEach(cleanup)

describe("emergencias — paginar no recarga la página", () => {
  it("la página siguiente se resuelve con `router.replace` y conserva el resto de los parámetros", () => {
    search = "tab=plans&vista=approved"
    renderList()

    fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }))

    expect(replace).toHaveBeenCalledWith("/prevencion/emergencias?tab=plans&vista=approved&page=2", { scroll: false })
  })

  it("volver a la primera página quita `page` en vez de escribir `page=1`", () => {
    search = "page=2"
    renderList({ plansPagination: resolvePagination({ pageParam: "2", totalItems: 120, pageSize: 50 }) })

    fireEvent.click(screen.getByRole("button", { name: "Página anterior" }))

    expect(replace).toHaveBeenCalledWith("/prevencion/emergencias", { scroll: false })
  })
})

describe("emergencias — el inventario vencido lleva a los equipos", () => {
  it("«Vencidos» e «Inspección atrasada» enlazan a la bandeja de atención requerida", () => {
    renderList()

    expect(screen.getByRole("link", { name: "6" }).getAttribute("href")).toBe("/prevencion#prevencion-attention")
    expect(screen.getByRole("link", { name: "3" }).getAttribute("href")).toBe("/prevencion#prevencion-attention")
  })

  it("«Equipos» y «Fuera de servicio» quedan como dato, sin enlace", () => {
    renderList()

    expect(screen.queryByRole("link", { name: "40" })).toBeNull()
    expect(screen.queryByRole("link", { name: "2" })).toBeNull()
  })
})
