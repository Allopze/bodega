// @vitest-environment jsdom

/**
 * UIUX-131: los siete `try … finally { setPending(false) }` del CGRD tampoco tenían
 * `catch`. Sin red la Server Action rechaza, `finally` re-habilitaba el botón y el diálogo
 * se quedaba mudo. Ahora la alerta de la página dice el motivo.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  createGrdMatrixDraftAction: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/prevencion/cgrd",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("./actions", () => ({
  addGrdMemberAction: vi.fn(),
  addGrdThreatAction: vi.fn(),
  annulGrdMeetingAction: vi.fn(),
  constituteGrdCommitteeAction: vi.fn(),
  createGrdMatrixDraftAction: mocks.createGrdMatrixDraftAction,
  designateGrdCoordinatorAction: vi.fn(),
  dissolveGrdCommitteeAction: vi.fn(),
  endGrdCoordinatorAction: vi.fn(),
  publishGrdMatrixAction: vi.fn(),
  recordGrdMeetingAction: vi.fn(),
  removeGrdMemberAction: vi.fn(),
  removeGrdThreatAction: vi.fn(),
  recordGrdMeetingSlotStatusAction: vi.fn(),
}))

import { ShellHeaderProvider } from "@/components/layout/header-context"
import { CgrdWorkbench } from "./cgrd-workbench"

function renderWorkbench() {
  return render(
    <ShellHeaderProvider>
      <CgrdWorkbench
        worksites={[{ id: "ws-1", name: "Faena Norte", code: "FN" }]}
        selectedWorksiteId="ws-1"
        committee={null}
        structure={null}
        members={[]}
        matrices={[]}
        latestMatrixThreats={[]}
        meetings={[]}
        meetingSlots={[]}
        slotYear={2026}
        selectedMonth={null}
        notApplicableSuggestion={null}
        activationPeriod={null}
        agreements={[]}
        workerCandidates={[]}
        canManageCommittee
        canEditMatrix
        canPublishMatrix
        canManageMeetings
      />
    </ShellHeaderProvider>,
  )
}

function createMatrixDraft() {
  fireEvent.click(screen.getByRole("button", { name: "Nueva versión" }))
  fireEvent.change(screen.getByRole("textbox", { name: /^Título/ }), { target: { value: "Matriz GRD Faena Norte" } })
  fireEvent.change(screen.getByRole("textbox", { name: /^Motivo de la revisión/ }), { target: { value: "Actualización anual de amenazas" } })
  fireEvent.click(screen.getByRole("button", { name: "Crear borrador" }))
}

beforeEach(() => { mocks.createGrdMatrixDraftAction.mockReset() })
afterEach(cleanup)

describe("CgrdWorkbench — las superficies de sección son `Card`", () => {
  it("«Sesiones que el programa espera» es una tarjeta del sistema, no una escrita a mano", () => {
    const { container } = renderWorkbench()
    const heading = screen.getByRole("heading", { name: "Sesiones que el programa espera" })
    const tarjeta = heading.parentElement!
    // UIUX-170: el radio y el borde salen del primitivo (`rounded-[var(--radius-2xl)]`),
    // no de un `rounded-xl` local con su propia receta de borde y fondo.
    expect(tarjeta.className).toContain("rounded-[var(--radius-2xl)]")
    expect(tarjeta.className).not.toContain("rounded-xl")
    expect(tarjeta.className).toContain("bg-[var(--color-surface)]")
    expect(container.querySelector("section.rounded-xl")).toBeNull()
  })
})

describe("CgrdWorkbench — un fallo de red en el diálogo se dice", () => {
  it("sin red, el diálogo explica que no se pudo enviar en vez de callarse", async () => {
    mocks.createGrdMatrixDraftAction.mockRejectedValue(new TypeError("Failed to fetch"))
    renderWorkbench()
    createMatrixDraft()

    // El modal deja el resto del árbol con `aria-hidden`: la alerta vive detrás y
    // sólo se alcanza pidiendo los nodos ocultos.
    const alerta = await screen.findByRole("alert", { hidden: true })
    expect(alerta.textContent).toMatch(/^Sin conexión: no se pudo enviar/)
  })

  it("un fallo que no es de red no se anuncia como «Sin conexión»", async () => {
    mocks.createGrdMatrixDraftAction.mockRejectedValue(new Error("boom"))
    renderWorkbench()
    createMatrixDraft()

    const alerta = await screen.findByRole("alert", { hidden: true })
    expect(alerta.textContent).not.toMatch(/Sin conexión/)
  })
})
