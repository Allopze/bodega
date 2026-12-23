// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { ShellHeaderProvider } from "@/components/layout/header-context"
import { CatalogTabs, type PdtpTab } from "./catalog-tabs"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin/pdtp-catalogos",
}))
// Las server actions no se pueden importar en jsdom; la vista sólo las pasa como `action`.
vi.mock("./actions", () => ({
  publishPdtpCatalogActivityAction: vi.fn(),
  retirePdtpCatalogActivityAction: vi.fn(async () => ({ ok: true, message: "Actividad retirada" })),
  togglePdtpResponsibleActiveAction: vi.fn(),
  togglePdtpSheetActiveAction: vi.fn(),
}))
vi.mock("./activity-form", () => ({ ActivityForm: () => null }))
vi.mock("./responsible-form", () => ({ ResponsibleForm: () => null }))
vi.mock("./sheet-form", () => ({ SheetForm: () => null }))

afterEach(() => cleanup())

const PROGRAMS = [
  { id: "pdtp_general", year: 2026, version: 2, status: "in_review", title: "Programa de Trabajo Preventivo 2026", href: "/prevencion/pdtp/pdtp_general" },
  { id: "pdtp-draft-e2e", year: 2027, version: 1, status: "draft", title: "PDTP 2027", href: "/prevencion/pdtp/pdtp-draft-e2e" },
]

const ROLE_LABELS = { jefa_chome: "Jefatura", jefe_terreno: "Jefe de terreno" }
const RESPONSIBLES = [
  { slug: "jefe_terreno", displayName: "Jefe de terreno", roleName: "", kind: "rol_rbac", notes: "", isActive: true },
  { slug: "legal", displayName: "Legal", roleName: "jefa_chome", kind: "rol_rbac", notes: "", isActive: true },
  { slug: "externo", displayName: "Externo", roleName: "rol_personalizado", kind: "rol_rbac", notes: "", isActive: true },
]

function renderTabs(tab: PdtpTab, extra: { withRoles?: boolean } = {}) {
  return render(
    <ShellHeaderProvider>
      <CatalogTabs
        tab={tab}
        onTabChange={() => {}}
        activities={[{
          id: "a1", code: "PDT-CAP-INDUCCION", status: "active", currentRevision: 1, title: "Inducción de ingreso",
          description: "Induce al personal nuevo", executionGuidance: "Se hace el primer día", retiredReason: null,
          updatedAt: "2026-12-01", revisions: [],
        }]}
        roleOptions={["prevencionista"]}
        roleLabels={extra.withRoles ? ROLE_LABELS : undefined}
        responsibles={extra.withRoles ? RESPONSIBLES : [RESPONSIBLES[0]!]}
        sheets={[
          { id: "s1", code: "HJ-01", programId: "pdtp_general", label: "Capacitación", area: "Personas", defaultScopeRoles: extra.withRoles ? ["jefa_chome", "rol_personalizado"] : [], isActive: true, locked: true },
          { id: "s2", code: "HJ-02", programId: "", label: "Plantilla", area: "General", defaultScopeRoles: [], isActive: true },
          { id: "s3", code: "HJ-01", programId: "pdtp-draft-e2e", label: "Capacitación", area: "Personas", defaultScopeRoles: [], isActive: true },
        ]}
        programs={PROGRAMS}
        draftPrograms={[PROGRAMS[1]!]}
        canManagePrograms
      />
    </ShellHeaderProvider>,
  )
}

describe("CatalogTabs", () => {
  it("la última pestaña se llama «Programas»: la lista trae todos los estados", () => {
    renderTabs("activities")
    expect(screen.getByRole("tab", { name: "Programas" })).toBeInTheDocument()
    expect(screen.queryByRole("tab", { name: "Programas activos" })).toBeNull()
  })

  it("los estados de los programas salen en español, no como valores internos", () => {
    renderTabs("programs")
    const panel = screen.getByRole("tabpanel")
    expect(within(panel).getAllByText("En revisión").length).toBeGreaterThan(0)
    expect(within(panel).getAllByText("Borrador").length).toBeGreaterThan(0)
    expect(within(panel).queryByText("in_review")).toBeNull()
    expect(within(panel).queryByText("draft")).toBeNull()
  })

  it("las hojas muestran el título del programa, nunca su identificador", () => {
    renderTabs("sheets")
    const panel = screen.getByRole("tabpanel")
    expect(within(panel).getAllByText("Programa de Trabajo Preventivo 2026 · v2").length).toBeGreaterThan(0)
    expect(within(panel).getAllByText("Plantilla global").length).toBeGreaterThan(0)
    expect(within(panel).queryByText("pdtp_general")).toBeNull()
  })

  it("editar, publicar, configurar y retirar de una actividad van en un menú con nombre", () => {
    renderTabs("activities")
    expect(screen.queryByRole("button", { name: "Revisar" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Retirar" })).toBeNull()
    expect(screen.getAllByRole("button", { name: "Acciones de actividad Inducción de ingreso" }).length).toBeGreaterThan(0)
  })

  it("las acciones de responsables y hojas también van en un menú, no en íconos sueltos", () => {
    renderTabs("responsibles")
    expect(screen.getAllByRole("button", { name: "Acciones de responsable Jefe de terreno" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: /^(Editar|Desactivar) / })).toBeNull()
  })

  it("los responsables muestran la etiqueta del rol, no su identificador; un rol desconocido cae a su identificador", () => {
    renderTabs("responsibles", { withRoles: true })
    const panel = screen.getByRole("tabpanel")
    expect(within(panel).getAllByText("Jefatura").length).toBeGreaterThan(0)
    expect(within(panel).queryByText("jefa_chome")).toBeNull()
    expect(within(panel).getAllByText("rol_personalizado").length).toBeGreaterThan(0)
  })

  it("las hojas muestran la etiqueta de cada rol con acceso, no su identificador", () => {
    renderTabs("sheets", { withRoles: true })
    const panel = screen.getByRole("tabpanel")
    expect(within(panel).getAllByText("Jefatura").length).toBeGreaterThan(0)
    expect(within(panel).queryByText("jefa_chome")).toBeNull()
    expect(within(panel).getAllByText("rol_personalizado").length).toBeGreaterThan(0)
  })

  it("los tipos que escribe la carga inicial salen en español", () => {
    render(
      <ShellHeaderProvider>
        <CatalogTabs
          tab="responsibles" onTabChange={() => {}} activities={[]} roleOptions={[]} sheets={[]} programs={[]} draftPrograms={[]} canManagePrograms
          responsibles={[
            { slug: "a", displayName: "A", roleName: "", kind: "rbac_role", notes: "", isActive: true },
            { slug: "b", displayName: "B", roleName: "", kind: "worker_group", notes: "", isActive: true },
          ]}
        />
      </ShellHeaderProvider>,
    )
    expect(screen.getAllByText("Rol del sistema").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Grupo de personas").length).toBeGreaterThan(0)
    expect(screen.queryByText("rbac_role")).toBeNull()
    expect(screen.queryByText("worker_group")).toBeNull()
  })

  it("la hoja de un programa congelado no ofrece acciones y dice por qué", () => {
    renderTabs("sheets")
    expect(screen.queryByRole("button", { name: /Acciones de hoja Capacitación, programa 2026/ })).toBeNull()
    expect(screen.getByText(/Sólo se cambian las plantillas y las hojas de programas en borrador/)).toBeInTheDocument()
  })

  it("el botón de cada hoja dice de qué programa es, y la columna muestra el año", () => {
    renderTabs("sheets")
    expect(screen.getAllByRole("button", { name: "Acciones de hoja Capacitación, programa 2027 v1" }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole("button", { name: "Acciones de hoja Plantilla, plantilla global" }).length).toBeGreaterThan(0)
    expect(screen.getAllByText("PDTP 2027 · v1").length).toBeGreaterThan(0)
  })

  it("al retirar una actividad el foco queda en su fila, no en la página", async () => {
    renderTabs("activities")
    fireEvent.keyDown(screen.getAllByRole("button", { name: "Acciones de actividad Inducción de ingreso" })[0]!, { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Retirar" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Ya no se usa en faena" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Retirar actividad" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Ver guía e historial"))
  })
})
