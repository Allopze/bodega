// @vitest-environment jsdom
/**
 * El botón de alta de Catálogos PDTP sigue a la pestaña abierta (revisión de
 * Administración, 2026-12-19). Antes un único «Nuevo» abría «¿Qué quieres
 * crear?» sin saber en qué pestaña estaba la persona; y antes de eso eran
 * cuatro botones que a 1024 px agrandaban el TopBar a ~150 px (reflow
 * 2026-09-27). Ahora hay un botón, con el nombre de lo que crea, por pestaña.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { PdtpActions } from "./pdtp-actions"
import type { PdtpTab } from "./catalog-tabs"

vi.mock("./responsible-form", () => ({
  ResponsibleForm: ({ open }: { open: boolean }) => (open ? <div data-testid="form-responsable" /> : null),
}))
vi.mock("./sheet-form", () => ({
  SheetForm: ({ open }: { open: boolean }) => (open ? <div data-testid="form-hoja" /> : null),
}))
vi.mock("./activity-form", () => ({
  ActivityForm: ({ open }: { open: boolean }) => (open ? <div data-testid="form-actividad" /> : null),
}))
vi.mock("@/components/prevention/pdtp-activity-creator", () => ({
  PdtpActivityCreator: (props: { mode: string; connectors?: unknown; capabilities?: unknown; programWorksites?: unknown; hideHeader?: boolean }) => (
    <div
      data-testid="form-publicar"
      data-hide-header={String(props.hideHeader ?? false)}
      data-mode={props.mode}
      data-connectors={props.connectors === undefined ? "default" : JSON.stringify(props.connectors)}
      data-capabilities={JSON.stringify(props.capabilities ?? null)}
      data-worksites={props.programWorksites === undefined ? "none" : "given"}
    />
  ),
}))

afterEach(() => cleanup())

const DRAFT = { id: "p-2027", year: 2027, version: 1, status: "draft", title: "PDTP 2027" }
const ACTIVE = { id: "p-2026", year: 2026, version: 1, status: "active", title: "PDTP 2026" }

function renderActions(props: { tab: PdtpTab; canManagePrograms: boolean; programs: typeof DRAFT[] } & Partial<React.ComponentProps<typeof PdtpActions>>) {
  const { tab, canManagePrograms, programs, ...rest } = props
  return render(
    <PdtpActions
      tab={tab}
      programs={programs}
      roleOptions={["prevencionista"]}
      responsibleCatalog={[]}
      catalogActivities={[]}
      canManagePrograms={canManagePrograms}
      {...rest}
    />,
  )
}

describe("PdtpActions — el alta sigue a la pestaña", () => {
  it.each([
    ["activities", "Nueva actividad", "form-actividad"],
    ["responsibles", "Nuevo responsable", "form-responsable"],
    ["sheets", "Nueva hoja", "form-hoja"],
  ] as const)("en %s ofrece «%s» y abre su formulario", (tab, name, testId) => {
    renderActions({ tab, canManagePrograms: false, programs: [ACTIVE] })
    const buttons = screen.getAllByRole("button")
    expect(buttons).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name }))
    expect(screen.getByTestId(testId)).toBeInTheDocument()
  })

  it("en Programas (sólo lectura) no ofrece ningún alta", () => {
    renderActions({ tab: "programs", canManagePrograms: true, programs: [DRAFT] })
    expect(screen.queryAllByRole("button")).toHaveLength(0)
  })

  it("ya no pregunta «¿Qué quieres crear?» ni deja un «Nuevo» genérico", () => {
    renderActions({ tab: "activities", canManagePrograms: true, programs: [DRAFT] })
    expect(screen.queryByRole("button", { name: "Nuevo" })).toBeNull()
    expect(screen.queryByRole("dialog", { name: "¿Qué quieres crear?" })).toBeNull()
  })

  it("en Actividades suma «Publicar y agregar actividad» sólo con permiso y un programa en borrador", () => {
    renderActions({ tab: "activities", canManagePrograms: true, programs: [DRAFT, ACTIVE] })
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Nueva actividad",
      "Publicar y agregar actividad",
    ])
  })

  it("sin permiso de programas no ofrece «Publicar y agregar actividad»", () => {
    renderActions({ tab: "activities", canManagePrograms: false, programs: [DRAFT] })
    expect(screen.queryByRole("button", { name: /Publicar y agregar/ })).toBeNull()
  })

  it("sin programas en borrador tampoco lo ofrece, aunque haya permiso", () => {
    renderActions({ tab: "activities", canManagePrograms: true, programs: [ACTIVE] })
    expect(screen.queryByRole("button", { name: /Publicar y agregar/ })).toBeNull()
  })

  it("«Publicar y agregar actividad» abre su diálogo, titulado igual que el botón", () => {
    renderActions({ tab: "activities", canManagePrograms: true, programs: [DRAFT] })
    fireEvent.click(screen.getByRole("button", { name: /Publicar y agregar actividad/ }))
    expect(screen.getByRole("dialog", { name: "Publicar y agregar actividad" })).toBeInTheDocument()
    // El diálogo ya titula: el formulario no repite su encabezado.
    expect(screen.getByTestId("form-publicar")).toHaveAttribute("data-hide-header", "true")
  })
})

describe("PdtpActions — «Publicar y agregar» elige cómo se acredita", () => {
  const CONNECTORS = [{
    key: "training",
    label: "Capacitación",
    moduleHref: "/prevencion/capacitacion",
    supportedEvents: [],
    supportedBindingSourceTypes: ["capacitacion_ocurrencia"],
    supportedCompletionPolicies: ["source_completed" as const],
    supportedEvidenceKinds: ["file" as const],
    instrumentKinds: [{ sourceType: "capacitacion_ocurrencia", eventType: "close" as const, label: "Curso", eventLabel: "al cerrar una sesión" }],
    canConfigure: true,
  }]

  function openPublish(props: Partial<React.ComponentProps<typeof PdtpActions>> = {}) {
    renderActions({ tab: "activities", canManagePrograms: true, programs: [DRAFT], ...props })
    fireEvent.click(screen.getByRole("button", { name: /Publicar y agregar actividad/ }))
    return screen.getByTestId("form-publicar")
  }

  it("le pasa al creador los submódulos con lo que cada uno permite acreditar y las capacidades", () => {
    const form = openPublish({ connectors: CONNECTORS, capabilities: [{ code: "drives_vehicle", name: "Conduce vehículos" }] })
    expect(JSON.parse(form.getAttribute("data-connectors")!)).toEqual(CONNECTORS)
    expect(JSON.parse(form.getAttribute("data-capabilities")!)).toEqual([{ code: "drives_vehicle", name: "Conduce vehículos" }])
    expect(form).toHaveAttribute("data-mode", "admin_create_and_add")
  })

  it("sin submódulos explícitos el creador usa el registro, y desde Administración no hay faenas cargadas", () => {
    const form = openPublish()
    expect(form).toHaveAttribute("data-connectors", "default")
    // Sin faenas el creador no ofrece «Vincular ahora»: el vínculo se hace después, en el programa.
    expect(form).toHaveAttribute("data-worksites", "none")
  })
})
