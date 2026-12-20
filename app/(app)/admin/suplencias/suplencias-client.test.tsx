// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

const actions = vi.hoisted(() => ({
  createTemporarySubstituteAction: vi.fn(),
  extendTemporarySubstituteAction: vi.fn(),
  revokeTemporarySubstituteAction: vi.fn(),
}))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() }))

vi.mock("./actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/suplencias",
  useSearchParams: () => new URLSearchParams(),
}))

import { SuplenciasClient } from "./suplencias-client"

afterEach(cleanup)
beforeEach(() => vi.clearAllMocks())

const TITULARES = [{ id: "user-1", name: "Ana Titular", email: "ana@chome.cl" }]

function substitution(overrides: Record<string, unknown> = {}) {
  return {
    substituteForName: "Ana Titular",
    user: {
      id: "sub-1", name: "Beto Suplente", email: "beto@chome.cl", isActive: true,
      validUntil: "2099-01-01T00:00:00.000Z", substituteForUserId: "user-1", isTemporary: true,
      ...overrides,
    },
  } as never
}

function renderClient(substitutions: unknown[] = []) {
  return render(
    <ShellHeaderProvider>
      <SuplenciasClient activeUsers={TITULARES} substitutions={substitutions as never} />
    </ShellHeaderProvider>,
  )
}

async function openDialog() {
  fireEvent.click(screen.getAllByRole("button", { name: "Nueva suplencia" })[0]!)
  return screen.findByRole("dialog", { name: "Nueva suplencia" })
}

describe("Suplencias (D6)", () => {
  it("sin suplencias hay un solo botón de crear, «Nueva suplencia», y el título no lleva «(R7)»", () => {
    renderClient([])

    const creators = screen.getAllByRole("button").filter((button) => /suplencia/i.test(button.textContent ?? "") && /nueva|crear/i.test(button.textContent ?? ""))
    // El encabezado se pinta una vez en el shell y otra en móvil: el mismo botón, el mismo texto.
    expect(new Set(creators.map((button) => button.textContent?.trim()))).toEqual(new Set(["Nueva suplencia"]))
    expect(screen.queryByRole("button", { name: "Crear suplencia" })).toBeNull()
    expect(document.body.textContent).not.toContain("(R7)")
  })

  it("el diálogo se titula como el botón y marca los obligatorios con asterisco", async () => {
    renderClient([])
    const dialog = await openDialog()

    for (const name of [/Titular a reemplazar/, /Nombre completo del suplente/, /Correo electrónico del suplente/]) {
      const label = within(dialog).getByText(name)
      expect(label.parentElement?.textContent).toContain("*")
    }
    expect(within(dialog).getByRole("button", { name: "Crear suplencia" })).toBeEnabled()
    expect(within(dialog).getByRole("button", { name: "Cancelar" })).toBeTruthy()
  })

  it("al enviar vacío dice qué falta en cada campo, todos a la vez, sin llamar al servidor", async () => {
    renderClient([])
    const dialog = await openDialog()

    fireEvent.click(within(dialog).getByRole("button", { name: "Crear suplencia" }))

    await waitFor(() => expect(within(dialog).getAllByRole("alert")).toHaveLength(3))
    expect(within(dialog).getByText("Selecciona al titular que se reemplaza")).toBeTruthy()
    expect(within(dialog).getAllByText("Completa este campo")).toHaveLength(2)
    expect(actions.createTemporarySubstituteAction).not.toHaveBeenCalled()
  })

  it("un correo mal escrito se marca en su campo", async () => {
    renderClient([])
    const dialog = await openDialog()

    fireEvent.change(within(dialog).getByLabelText(/Nombre completo del suplente/), { target: { value: "Juan Pérez" } })
    fireEvent.change(within(dialog).getByLabelText(/Correo electrónico del suplente/), { target: { value: "no-es-correo" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear suplencia" }))

    expect(await within(dialog).findByText("Escribe un correo válido")).toBeTruthy()
  })

  it("el error del servidor se muestra dentro del diálogo, bajo su campo, no en la página de atrás", async () => {
    actions.createTemporarySubstituteAction.mockResolvedValue({
      ok: false, message: "Este correo ya está registrado.", fieldErrors: { email: ["Este correo ya está registrado."] },
    })
    renderClient([])
    const dialog = await openDialog()
    fireEvent.change(within(dialog).getByLabelText(/Nombre completo del suplente/), { target: { value: "Juan Pérez" } })
    fireEvent.change(within(dialog).getByLabelText(/Correo electrónico del suplente/), { target: { value: "juan@chome.cl" } })
    // Radix pinta un <select> nativo oculto para formularios: es la vía estable de elegir el titular en jsdom.
    fireEvent.change(dialog.querySelector("select[aria-hidden='true']")!, { target: { value: "user-1" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear suplencia" }))

    const error = await within(dialog).findByText("Este correo ya está registrado.")
    // Bajo el campo Correo, dentro del diálogo, una sola vez.
    expect(error.id).toBe("sub-email-error")
    expect(within(dialog).getAllByText("Este correo ya está registrado.")).toHaveLength(1)
  })

  it("un error sin campo (p. ej. el titular ya no existe) va como aviso dentro del diálogo", async () => {
    actions.createTemporarySubstituteAction.mockResolvedValue({ ok: false, message: "Usuario a reemplazar no encontrado o inactivo." })
    renderClient([])
    const dialog = await openDialog()
    fireEvent.change(within(dialog).getByLabelText(/Nombre completo del suplente/), { target: { value: "Juan Pérez" } })
    fireEvent.change(within(dialog).getByLabelText(/Correo electrónico del suplente/), { target: { value: "juan@chome.cl" } })
    fireEvent.change(dialog.querySelector("select[aria-hidden='true']")!, { target: { value: "user-1" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Crear suplencia" }))

    const alert = await within(dialog).findByRole("alert")
    expect(alert).toHaveTextContent("Usuario a reemplazar no encontrado o inactivo.")
  })
})

describe("Suplencias: tabla con versión móvil", () => {
  it("lista cada suplencia con su titular y deja extender y revocar en un solo menú «⋯»", () => {
    renderClient([substitution()])

    expect(screen.getAllByText("Beto Suplente").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Ana Titular").length).toBeGreaterThan(0)
    // Tabla y tarjeta móvil conviven en el DOM: un menú por cada una, nunca botones sueltos por fila.
    expect(screen.getAllByRole("button", { name: "Acciones de suplencia de Beto Suplente" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Revocar" })).toBeNull()
    expect(screen.queryByRole("button", { name: "+15 días" })).toBeNull()
  })
})
