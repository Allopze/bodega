// @vitest-environment jsdom
/**
 * Filtros de la bitácora (revisión UI/UX 2026-12-08): «Limpiar» cambiaba la URL
 * pero dejaba lo escrito en los campos, «Tipo de entidad» exigía escribir la
 * clave técnica (`purchase_order`) y el filtro de un registro (`?entidad=`) se
 * perdía al filtrar porque el campo oculto se llamaba `entity`.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ShellHeaderProvider } from "@/components/layout/header-context"

const replace = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace, push: vi.fn() }),
  usePathname: () => "/admin/auditoria",
  useSearchParams: () => new URLSearchParams(),
}))

import { AuditLog, type AuditFilters } from "./audit-log"

const EMPTY: AuditFilters = { entidad: "", tipo: "", usuario: "", desde: "", hasta: "" }
const TYPES = [{ value: "purchase_order", label: "Orden de compra" }, { value: "worksite", label: "Faena" }]

function renderLog(filters: AuditFilters, invalidDates?: ("desde" | "hasta")[]) {
  return render(
    <ShellHeaderProvider>
      <AuditLog entries={[]} filters={filters} entityTypes={TYPES} invalidDates={invalidDates} />
    </ShellHeaderProvider>,
  )
}

describe("AuditLog — barra de filtros", () => {
  beforeEach(() => replace.mockClear())

  it("«Limpiar» vacía también lo escrito sin aplicar", () => {
    renderLog(EMPTY)
    const usuario = screen.getByLabelText("Usuario o correo") as HTMLInputElement
    fireEvent.change(usuario, { target: { value: "luis" } })
    expect(usuario.value).toBe("luis")

    fireEvent.click(screen.getByRole("button", { name: "Limpiar" }))

    expect(replace).toHaveBeenCalledWith("/admin/auditoria", { scroll: false })
    expect((screen.getByLabelText("Usuario o correo") as HTMLInputElement).value).toBe("")
  })

  it("«Limpiar» con filtros aplicados deja los campos vacíos cuando la URL ya no los trae", () => {
    const { rerender } = renderLog({ ...EMPTY, usuario: "ana", desde: "2026-12-01" })
    expect((screen.getByLabelText("Usuario o correo") as HTMLInputElement).value).toBe("ana")

    fireEvent.click(screen.getByRole("button", { name: "Limpiar" }))
    rerender(
      <ShellHeaderProvider>
        <AuditLog entries={[]} filters={EMPTY} entityTypes={TYPES} />
      </ShellHeaderProvider>,
    )

    expect((screen.getByLabelText("Usuario o correo") as HTMLInputElement).value).toBe("")
    expect((screen.getByLabelText("Desde") as HTMLInputElement).value).toBe("")
  })

  it("«Tipo de entidad» es un selector con etiquetas en español", () => {
    renderLog({ ...EMPTY, tipo: "purchase_order" })
    expect(screen.getByRole("combobox", { name: "Tipo de entidad" })).toHaveTextContent("Orden de compra")
    expect(screen.queryByPlaceholderText("Ej: purchase_order")).toBeNull()
  })

  it("filtrar conserva el registro de `?entidad=` y no manda «todos los tipos»", () => {
    renderLog({ ...EMPTY, entidad: "oc-123" })
    fireEvent.click(screen.getByRole("button", { name: "Filtrar" }))
    expect(replace).toHaveBeenCalledWith("/admin/auditoria?entidad=oc-123", { scroll: false })
  })

  it("avisa la fecha inválida que se ignoró", () => {
    renderLog(EMPTY, ["hasta"])
    expect(screen.getByRole("status")).toHaveTextContent("Se ignoró «Hasta»: no es una fecha válida.")
  })
})
