// @vitest-environment jsdom
/**
 * Folios (revisión UI/UX 2026-12-08, Baja): el rechazo de una corrección salía
 * dos veces (toast y alerta) y reaparecía al abrir el diálogo de otra serie,
 * porque el estado de `useActionState` vive mientras viva la lista.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

const correctCodeSequenceAction = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("./actions", () => ({ correctCodeSequenceAction }))
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/admin/folios",
  useSearchParams: () => new URLSearchParams(),
}))

import { SequenceList } from "./sequence-list"

const ROWS = [
  { prefix: "OC", year: 2026, nextValue: 12, updatedAt: "2026-12-01T12:00:00.000Z" },
  { prefix: "GC", year: 2026, nextValue: 40, updatedAt: "2026-12-01T12:00:00.000Z" },
]

function renderList() {
  return render(<ShellHeaderProvider><SequenceList rows={ROWS} /></ShellHeaderProvider>)
}

async function submitCorrection(confirmation: string) {
  fireEvent.change(screen.getByLabelText(/Confirma escribiendo/), { target: { value: confirmation } })
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Aplicar corrección" }))
  })
}

describe("SequenceList — aviso del rechazo", () => {
  beforeEach(() => vi.clearAllMocks())

  it("el rechazo se avisa una sola vez, dentro del diálogo, y no se arrastra a otra serie", async () => {
    correctCodeSequenceAction.mockResolvedValue({ ok: false, message: "La serie cambió mientras corregías." })
    renderList()

    fireEvent.click(screen.getAllByRole("button", { name: /^Corregir OC-2026/ })[0]!)
    await submitCorrection("OC-2026")

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("La serie cambió mientras corregías."))
    expect(toast.error).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    fireEvent.click(screen.getAllByRole("button", { name: /^Corregir GC-2026/ })[0]!)

    expect(await screen.findByRole("heading", { name: /Corregir folio GC-2026/ })).toBeInTheDocument()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("una corrección aceptada se avisa con un toast y cierra el diálogo", async () => {
    correctCodeSequenceAction.mockResolvedValue({ ok: true, message: "Serie corregida: el próximo folio será OC-2026-000012" })
    renderList()

    fireEvent.click(screen.getAllByRole("button", { name: /^Corregir OC-2026/ })[0]!)
    await submitCorrection("OC-2026")

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Serie corregida: el próximo folio será OC-2026-000012"))
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Corregir folio/ })).toBeNull())
  })
})

describe("SequenceList — qué documento numera cada serie", () => {
  it("muestra el nombre del documento junto al prefijo y ya no la fecha de actualización vacía", () => {
    renderList()
    expect(screen.getAllByText("Orden de compra").length).toBeGreaterThan(0)
    expect(screen.queryByText("Última actualización")).toBeNull()
  })

  it("«Corregir» es un botón normal con nombre propio por serie", () => {
    renderList()
    expect(screen.getAllByRole("button", { name: "Corregir OC-2026-0012" }).length).toBeGreaterThan(0)
  })

  it("un error del servidor por campo se pinta bajo ese campo", async () => {
    correctCodeSequenceAction.mockResolvedValue({
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: { nextValue: ["El próximo folio debe ser un número entero mayor o igual a 1."] },
    })
    renderList()
    fireEvent.click(screen.getAllByRole("button", { name: /^Corregir OC-2026/ })[0]!)
    await submitCorrection("OC-2026")
    expect(await screen.findByText("El próximo folio debe ser un número entero mayor o igual a 1.")).toBeInTheDocument()
  })
})
