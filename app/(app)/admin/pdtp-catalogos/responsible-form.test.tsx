// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ResponsibleForm } from "./responsible-form"

// `CatalogFormSheet` lee el router (para resaltar la fila guardada): fuera de la app no hay uno montado.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin/pdtp-catalogos",
}))

vi.mock("./actions", () => ({
  savePdtpResponsibleAction: vi.fn(async () => ({ ok: false, message: "" })),
}))

afterEach(() => cleanup())

const ROLE_OPTIONS = ["administrador", "jefe_terreno", "prevencionista"]

// Radix Select duplica el valor seleccionado (trigger cerrado + opción
// resaltada) en jsdom, que no calcula layout real — por eso estas
// comprobaciones piden "existe al menos una vez", no "es único".
function expectVisible(text: string) {
  expect(screen.getAllByText(text).length).toBeGreaterThan(0)
}

describe("ResponsibleForm", () => {
  it("pide el nombre antes que el identificador, y el identificador es opcional", () => {
    render(<ResponsibleForm open onClose={() => {}} editResponsible={null} roleOptions={ROLE_OPTIONS} />)
    const labels = screen.getAllByText(/^(Nombre visible|Identificador interno)\*?$/).map((node) => node.textContent)
    // El identificador se genera solo si se deja vacío: no lleva asterisco; el nombre sí.
    expect(labels).toEqual(["Nombre visible*", "Identificador interno"])
    expect(screen.getByText(/si lo dejas vacío se genera solo/)).toBeInTheDocument()
  })

  it("al editar explica por qué el identificador no se cambia", () => {
    render(
      <ResponsibleForm
        open
        onClose={() => {}}
        editResponsible={{ slug: "resp-1", displayName: "Jefe de terreno", roleName: "", kind: "rol_rbac", notes: "", isActive: true }}
        roleOptions={ROLE_OPTIONS}
      />,
    )
    expect(screen.getByLabelText("Identificador interno")).toBeDisabled()
    expect(screen.getByText(/No se puede cambiar: los programas existentes ya lo usan/)).toBeInTheDocument()
  })

  it("nunca deja escribir un tipo o un rol libres: son selects cerrados", () => {
    render(<ResponsibleForm open onClose={() => {}} editResponsible={null} roleOptions={ROLE_OPTIONS} />)

    // "Tipo" ofrece exactamente los 4 valores conocidos, con etiqueta en
    // español — no un <input> de texto libre.
    expect(screen.queryByRole("textbox", { name: /tipo/i })).toBeNull()
    fireEvent.click(screen.getByLabelText("Tipo"))
    expectVisible("Rol del sistema")
    expectVisible("Grupo")
    expectVisible("Persona")
    expectVisible("Otro")
    fireEvent.click(screen.getAllByText("Grupo")[0]!)

    // "Rol del sistema relacionado" ofrece los roles reales del registry, más
    // la opción de dejarlo vacío — no un <input> con un placeholder inventado.
    expect(screen.queryByRole("textbox", { name: /rol del sistema/i })).toBeNull()
    fireEvent.click(screen.getByLabelText(/rol del sistema relacionado/i))
    expectVisible("Sin rol asociado")
    for (const role of ROLE_OPTIONS) expectVisible(role)
  })

  it("conserva y rotula un rol heredado que ya no es un default-grant vigente", () => {
    render(
      <ResponsibleForm
        open
        onClose={() => {}}
        editResponsible={{ slug: "resp-1", displayName: "Responsable viejo", roleName: "rol_retirado", kind: "rol_rbac", notes: "", isActive: true }}
        roleOptions={ROLE_OPTIONS}
      />,
    )

    fireEvent.click(screen.getByLabelText(/rol del sistema relacionado/i))
    expectVisible("rol_retirado (heredado)")
  })

  it("conserva un tipo fuera de las 4 opciones conocidas en vez de mostrar el select vacío", () => {
    render(
      <ResponsibleForm
        open
        onClose={() => {}}
        editResponsible={{ slug: "resp-1", displayName: "Responsable viejo", roleName: "", kind: "role", notes: "", isActive: true }}
        roleOptions={ROLE_OPTIONS}
      />,
    )

    fireEvent.click(screen.getByLabelText("Tipo"))
    expectVisible("role (heredado)")
  })

  it("ofrece cada rol con su etiqueta; uno sin etiqueta se ofrece con su identificador", () => {
    render(
      <ResponsibleForm
        open
        onClose={() => {}}
        editResponsible={null}
        roleOptions={["jefa_chome", "rol_personalizado"]}
        roleLabels={{ jefa_chome: "Jefatura" }}
      />,
    )

    fireEvent.click(screen.getByLabelText(/rol del sistema relacionado/i))
    expectVisible("Jefatura")
    expectVisible("rol_personalizado")
    expect(screen.queryByText("jefa_chome")).toBeNull()
  })
})
