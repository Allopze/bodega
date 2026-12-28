// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"
import { ABSENCE_TYPES } from "@/lib/hr/types"

vi.mock("@/lib/utils", async (original) => ({ ...await original<typeof import("@/lib/utils")>(), todayInChile: () => "2026-12-14" }))
vi.mock("next/navigation", async (original) => ({
  ...await original<typeof import("next/navigation")>(),
  useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/rrhh/ausencias", useSearchParams: () => new URLSearchParams(),
}))
const actions = vi.hoisted(() => ({ previewRegisteredAbsenceAction: vi.fn(), registerAbsenceAction: vi.fn(), searchAbsenceWorkersAction: vi.fn() }))
vi.mock("./actions", () => actions)

import { AbsencesHeader } from "./register-absence"

beforeEach(() => {
  vi.clearAllMocks()
  actions.previewRegisteredAbsenceAction.mockResolvedValue({ ok: false, message: "Vista previa" })
})

const open = () => render(
  <ShellHeaderProvider>
    <AbsencesHeader canManage canSeeHealth types={[...ABSENCE_TYPES]} initialWorker={{ workerId: "w-1", name: "Ana Rojas", hint: "Faena", source: "chome" }} />
  </ShellHeaderProvider>,
)
const select = (name: RegExp) => screen.getByRole("combobox", { name })
async function choose(field: RegExp, option: string) {
  fireEvent.click(select(field))
  fireEvent.click(screen.getByRole("option", { name: option }))
  // La lista devuelve el foco un instante después de cerrarse.
  await waitFor(() => expect(select(field)).toHaveFocus())
}
const lastPreview = () => actions.previewRegisteredAbsenceAction.mock.lastCall?.[0]

describe("registrar una ausencia", () => {
  it("la duración y el último día que da la ley no quedan puestos al pasar a otra cosa", async () => {
    open()
    await choose(/^Tipo/, "Permiso con goce de sueldo")
    await choose(/^Motivo/, "Vacunación en una campaña pública")
    expect(select(/^Duración/)).toHaveTextContent("Medio día")
    // De lo que es de salud no se guarda nada escrito.
    expect(screen.queryByLabelText(/Comentario/)).toBeNull()
    await choose(/^Tipo/, "Vacaciones")
    expect(select(/^Duración/)).toHaveTextContent("Días completos")

    await choose(/^Tipo/, "Permiso con goce de sueldo")
    fireEvent.click(screen.getByRole("button", { name: "Primer día" }))
    fireEvent.click(await screen.findByRole("button", { name: /^lunes, 21 de diciembre/ }))
    await choose(/^Motivo/, "Matrimonio o unión civil")
    // Cinco días hábiles desde el lunes 21, con Navidad en medio.
    await waitFor(() => expect(lastPreview()).toMatchObject({ legalKind: "matrimonio", unit: "dias", endsOn: "2026-12-28" }))

    await choose(/^Tipo/, "Vacaciones")
    expect(screen.getByRole("button", { name: "Último día" })).toBeInTheDocument()
  })

  it("de un permiso de ley se puede pasar a uno sin goce", async () => {
    open()
    await choose(/^Tipo/, "Permiso con goce de sueldo")
    await choose(/^Motivo/, "Matrimonio o unión civil")
    await choose(/^Tipo/, "Permiso sin goce de sueldo")
    expect(select(/^Tipo/)).toHaveTextContent("Permiso sin goce de sueldo")
    expect(select(/^Motivo/)).toHaveTextContent("Elige una opción")
  })
})
