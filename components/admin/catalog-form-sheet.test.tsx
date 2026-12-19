// @vitest-environment jsdom
import type { ComponentProps } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ActionState } from "@/lib/form-state"

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))

import { CatalogFormSheet } from "./catalog-form-sheet"

/**
 * «Aquí quedó» en los catálogos: con `highlightSaved`, al guardar el sheet se cierra, avisa con toast
 * y la lista que lo abrió llega con `?resaltar=<id>` (alta: el id que devuelve la acción; edición: el
 * de la entidad). Sin la opción, o si la acción falla, no navega.
 */

const create = vi.fn<(prev: ActionState, formData: FormData) => Promise<ActionState>>()
const update = vi.fn<(prev: ActionState, formData: FormData) => Promise<ActionState>>()
const onClose = vi.fn()

function renderSheet(props: Partial<ComponentProps<typeof CatalogFormSheet>> = {}) {
  return render(
    <CatalogFormSheet
      open
      onClose={onClose}
      isEdit={false}
      title="Nueva faena"
      create={create}
      update={update}
      submitLabel="Crear"
      successMessage="Faena creada"
      {...props}
    >
      {() => <input name="name" defaultValue="Sur" aria-label="Nombre" />}
    </CatalogFormSheet>,
  )
}

beforeEach(() => {
  create.mockReset()
  update.mockReset()
  onClose.mockReset()
  router.replace.mockClear()
  router.refresh.mockClear()
  toast.success.mockClear()
  window.history.replaceState(null, "", "/admin/faenas?estado=activa")
})

afterEach(() => {
  cleanup()
  window.history.replaceState(null, "", "/")
})

describe("CatalogFormSheet · highlightSaved", () => {
  it("alta: cierra, avisa y resalta la fila con el id que devolvió la acción", async () => {
    create.mockResolvedValue({ ok: true, message: "Faena Sur creada", data: { id: "ws-new" } })
    renderSheet({ highlightSaved: true })
    fireEvent.click(screen.getByRole("button", { name: "Crear" }))
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1))
    expect(router.replace).toHaveBeenCalledWith("/admin/faenas?estado=activa&resaltar=ws-new", { scroll: false })
    expect(toast.success).toHaveBeenCalledWith("Faena Sur creada")
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it("edición: resalta la entidad editada aunque la acción no devuelva id", async () => {
    update.mockResolvedValue({ ok: true, message: "Faena actualizada" })
    renderSheet({ highlightSaved: true, isEdit: true, entityId: "ws-3", submitLabel: "Guardar" })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1))
    expect(router.replace).toHaveBeenCalledWith("/admin/faenas?estado=activa&resaltar=ws-3", { scroll: false })
  })

  it("alta sin id en la respuesta: cierra y avisa, pero no navega", async () => {
    create.mockResolvedValue({ ok: true })
    renderSheet({ highlightSaved: true })
    fireEvent.click(screen.getByRole("button", { name: "Crear" }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toast.success).toHaveBeenCalledWith("Faena creada")
    expect(router.replace).not.toHaveBeenCalled()
  })

  it("sin highlightSaved no navega (la lista de destino no es un DataTable)", async () => {
    create.mockResolvedValue({ ok: true, data: { id: "ws-new" } })
    renderSheet()
    fireEvent.click(screen.getByRole("button", { name: "Crear" }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(router.replace).not.toHaveBeenCalled()
  })

  it("si la acción falla no cierra ni navega", async () => {
    create.mockResolvedValue({ ok: false, message: "Este código ya existe", fieldErrors: { code: ["Este código ya existe"] } })
    renderSheet({ highlightSaved: true })
    fireEvent.click(screen.getByRole("button", { name: "Crear" }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(onClose).not.toHaveBeenCalled()
    expect(router.replace).not.toHaveBeenCalled()
  })
})
