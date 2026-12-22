// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { listCreatorConnectors } from "@/lib/prevention/pdtp/creator-connectors"
import { proofLabel } from "@/lib/prevention/pdtp/creator-copy"
import { PdtpActivityCreator, type PdtpActivityCreatorInitialValue, type PdtpActivityCreatorProps } from "./pdtp-activity-creator"

const { mockSave, mockUpdate, mockRefresh, mockToastSuccess } = vi.hoisted(() => ({
  mockSave: vi.fn(),
  mockUpdate: vi.fn(),
  mockRefresh: vi.fn(),
  mockToastSuccess: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }))
vi.mock("@/app/(app)/prevencion/pdtp/actions", () => ({
  savePdtpProgramActivityAction: mockSave,
  updatePdtpActivityAction: mockUpdate,
}))
vi.mock("@/lib/toast", () => ({ toast: { success: mockToastSuccess, error: vi.fn(), info: vi.fn() } }))

// Los componentes de `pdtp-links` los prueba su propia línea: aquí sólo importa cómo los usa el creador.
vi.mock("@/components/prevention/pdtp-links/instrument-picker", () => ({
  PdtpInstrumentPicker: (props: {
    id?: string
    connectorKey: string
    worksiteId?: string | null
    createHref?: string | null
    createLabel?: string
    value: { name: string } | null
    onChange: (value: unknown) => void
  }) => (
    <div data-testid="instrument-picker" data-connector={props.connectorKey} data-worksite={props.worksiteId ?? ""} data-create-href={props.createHref ?? ""} data-create-label={props.createLabel ?? ""}>
      <button
        type="button"
        id={props.id}
        onClick={() => props.onChange({
          ref: { sourceType: "capacitacion_ocurrencia", sourceId: "item-1", eventType: "close" },
          connectorKey: "training",
          kindLabel: "Curso",
          eventLabel: "al cerrar una sesión o capacitación del curso",
          code: "CUR-001",
          name: "Conducción segura",
          versionLabel: null,
          status: "usable",
          statusLabel: "Vigente",
          enablementHint: null,
          worksiteNames: null,
          activeLinkCount: 0,
          href: null,
        })}
      >
        Elegir curso
      </button>
      {props.value && <span>Elegido: {props.value.name}</span>}
    </div>
  ),
}))
vi.mock("@/components/prevention/pdtp-links/activity-links-panel", () => ({
  PdtpActivityLinksPanel: (props: { activityId: string; connectorKey: string | null; canManage: boolean; manageHint?: string | null; onChanged?: () => void }) => (
    <div data-testid="links-panel" data-activity={props.activityId} data-connector={props.connectorKey ?? ""} data-can-manage={String(props.canManage)}>
      Vínculos de la actividad
      {props.manageHint && <span>{props.manageHint}</span>}
      <button type="button" onClick={() => props.onChanged?.()}>Simular cambio de vínculos</button>
    </div>
  ),
}))

const RESPONSIBLES = [
  { slug: "prevencionista", displayName: "Equipo de Prevención" },
  { slug: "jefatura", displayName: "Jefatura de terreno" },
]
const CATALOG = [{
  id: "catalog-test",
  code: "PDT-TEST-ACTIVITY",
  title: "Verificar controles preventivos",
  description: "Verificar controles antes de iniciar la tarea",
  executionGuidance: "Registrar controles y conservar evidencia",
  status: "active" as const,
  currentRevision: 1,
}]
const WORKSITES = [{ id: "ws-1", name: "Faena Norte" }, { id: "ws-2", name: "Faena Sur" }]
const CAPABILITIES = [{ code: "drives_vehicle", name: "Conduce vehículos" }, { code: "operates_equipment", name: "Opera equipos" }]
const COURSE_REF = { sourceType: "capacitacion_ocurrencia", sourceId: "item-1", eventType: "close" }

type Props = Partial<PdtpActivityCreatorProps>

function renderCreator(props: Props = {}) {
  return render(
    <PdtpActivityCreator
      mode="annual_add"
      programId="program-2027"
      responsibleCatalog={RESPONSIBLES}
      catalogActivities={CATALOG}
      {...props}
    />,
  )
}

/** Lo que antes venía puesto solo y ahora contesta la persona: responsable, calendario y destino. */
function renderAnswered(props: Props = {}) {
  const view = renderCreator(props)
  chooseResponsible()
  chooseSchedule("Se repite")
  chooseDestination("Inspecciones")
  return view
}

function chooseCatalogActivity() {
  fireEvent.click(screen.getByRole("button", { name: /Seleccionar actividad$/ }))
  fireEvent.click(screen.getByRole("option", { name: /Verificar controles preventivos/ }))
}

function chooseResponsible(name = "Equipo de Prevención") {
  fireEvent.click(document.getElementById("guided-responsible")!)
  fireEvent.click(screen.getByRole("option", { name }))
}

function chooseSchedule(name: "Una fecha límite" | "Se repite" | "Cuando se necesite" | "Cuando ocurra algo") {
  fireEvent.click(screen.getByRole("radio", { name }))
}

function chooseEvent() {
  chooseSchedule("Cuando ocurra algo")
  fireEvent.click(document.getElementById("guided-trigger-event")!)
  fireEvent.click(screen.getByRole("option", { name: WORKER_EVENT }))
}

function chooseDestination(label: string) {
  const connector = listCreatorConnectors().find((item) => item.label === label) ?? { key: label, label }
  fireEvent.click(document.getElementById("guided-destination")!)
  fireEvent.click(screen.getByRole("option", { name: proofLabel(connector) }))
}

const WORKER_EVENT = listCreatorConnectors().find((item) => item.key === "worker")!.supportedEvents[0]!.label

const accreditationRegion = () => within(screen.getByRole("region", { name: /^(¿Ya existe|¿Cómo queda registrado)/ }))
const measurementRegion = () => within(screen.getByRole("region", { name: "¿Qué se exige?" }))
const detailsBlock = () => screen.getByText("Ajustar detalles", { selector: "summary" }).closest("details")!
const save = () => fireEvent.click(screen.getByRole("button", { name: "Guardar actividad" }))
/** «Llegar a un % de personas», con su grupo y su meta: ninguno viene puesto. */
function choosePeopleGoal() {
  fireEvent.click(measurementRegion().getByRole("radio", { name: "Llegar a un % de personas" }))
  if (screen.queryByLabelText(/^Meta \(%\)/) === null) return
  if (!document.getElementById("creator-population")?.textContent?.includes("Elige el grupo")) return
  fireEvent.click(document.getElementById("creator-population")!)
  fireEvent.click(screen.getByRole("option", { name: "Dotación de la faena" }))
  fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "100" } })
}

beforeEach(() => {
  window.localStorage.clear()
  mockSave.mockResolvedValue({ ok: true })
  mockUpdate.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("«¿Cómo se acredita?» según el submódulo", () => {
  it("un destino con instrumentos y eventos ofrece las cuatro opciones", () => {
    renderAnswered({ programWorksites: WORKSITES })
    expect(accreditationRegion().getAllByRole("radio")).toHaveLength(4)
    expect(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Todavía no, elijo después" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Se marca sola cuando ocurre" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Alguien deja constancia" })).toBeInTheDocument()
  })

  it("Capacitación no emite eventos propios: vincular o constancia", () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    expect(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Todavía no, elijo después" })).toBeInTheDocument()
    expect(accreditationRegion().queryByRole("radio", { name: "Se marca sola cuando ocurre" })).toBeNull()
  })

  it("un destino sin instrumentos ofrece evento del sistema y constancia, y parte en constancia", async () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Incidentes")
    expect(accreditationRegion().queryByRole("radio", { name: "Sí, elegir ahora" })).toBeNull()
    expect(accreditationRegion().queryByRole("radio", { name: "Todavía no, elijo después" })).toBeNull()
    expect(accreditationRegion().getByRole("radio", { name: "Se marca sola cuando ocurre" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Alguien deja constancia" })).toHaveAttribute("aria-checked", "true")
  })

  it("un destino que no tiene nada que vincular ni emitir sólo explica que se acredita con constancia", () => {
    const connectors = [{ ...listCreatorConnectors()[0]!, key: "solo", label: "Solo constancia", instrumentKinds: [], supportedEvents: [], completionEvents: [] }]
    renderCreator({ connectors })
    chooseDestination("Solo constancia")
    expect(accreditationRegion().queryAllByRole("radio")).toHaveLength(0)
    expect(accreditationRegion().getByText(/En Solo constancia no hay nada que elegir: quien la realiza deja constancia/)).toBeInTheDocument()
  })

  it("sin faenas cargadas (alta desde Administración) no ofrece «Vincular ahora» pero sí dejarlo para después", () => {
    renderAnswered({ mode: "admin_create_and_add", programId: undefined, programs: [{ id: "p-1", title: "PDTP 2027", year: 2027, version: 1 }], canCreateCatalogActivity: false })
    chooseDestination("Capacitación")
    expect(accreditationRegion().queryByRole("radio", { name: "Sí, elegir ahora" })).toBeNull()
    expect(accreditationRegion().getByRole("radio", { name: "Todavía no, elijo después" })).toHaveAttribute("aria-checked", "true")
  })

  it("sin permiso sobre un submódulo no se puede elegir, y si ya era el destino no se guarda", () => {
    const connectors = listCreatorConnectors().map((connector) => connector.key === "training" ? { ...connector, canConfigure: false } : connector)
    renderCreator({ connectors })
    fireEvent.click(document.getElementById("guided-destination")!)
    expect(screen.getByRole("option", { name: "Con una capacitación (sin permiso)" })).toHaveAttribute("data-disabled")
    cleanup()

    renderEdit(COVERAGE_ACTIVITY, { connectors })
    expect(screen.getByText(/No tienes permiso para configurar Capacitación/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Guardar actividad" })).toBeDisabled()
    chooseDestination("Inspecciones")
    expect(screen.getByRole("button", { name: "Guardar actividad" })).toBeEnabled()
  })
})

describe("qué se envía en «accreditation»", () => {
  it("por defecto deja la vinculación para después: modo instrumento sin vínculo", async () => {
    renderAnswered()
    chooseCatalogActivity()
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation).toEqual({ mode: "instrument" })
  })

  it("«Vincular ahora» crea el vínculo junto con la actividad, para todas las faenas", async () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    expect(screen.getByText("Elegido: Conducción segura")).toBeInTheDocument()
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation).toEqual({
      mode: "instrument",
      initialLink: { instrument: COURSE_REF, worksiteId: null },
    })
  })

  it("el alcance del vínculo puede ser una faena del programa", async () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    expect(document.getElementById("creator-link-scope")).toHaveTextContent("Todas las faenas")
    fireEvent.click(document.getElementById("creator-link-scope")!)
    fireEvent.click(screen.getByRole("option", { name: "Faena Sur" }))
    expect(screen.getByText(/sólo en Faena Sur/, { selector: "summary span" })).toBeInTheDocument()
    expect(screen.getByTestId("instrument-picker")).toHaveAttribute("data-worksite", "ws-2")
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation.initialLink).toEqual({ instrument: COURSE_REF, worksiteId: "ws-2" })
  })

  it("sin alcance global «Todas las faenas» no se ofrece y el vínculo parte en la primera faena", async () => {
    renderAnswered({ programWorksites: WORKSITES, canLinkAllWorksites: false })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation.initialLink.worksiteId).toBe("ws-1")
  })

  it("«Vincular ahora» sin elegir el curso pide elegirlo y no guarda", async () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    save()
    expect(await screen.findByText("Elige el curso o marca «Todavía no, elijo después».")).toBeInTheDocument()
    expect(screen.getByText("Revisa los campos marcados.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it("el selector lleva a crear el curso que falta y trae de vuelta al mismo editor", () => {
    renderAnswered({ programWorksites: WORKSITES, programYear: 2027 })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    const picker = screen.getByTestId("instrument-picker")
    expect(picker).toHaveAttribute("data-connector", "training")
    expect(picker.getAttribute("data-create-href")).toMatch(/^\/prevencion\/capacitacion\?vista=cursos&anio=2027&nuevo=1&volver=%2F/)
    expect(picker).toHaveAttribute("data-create-label", "Crear curso")
  })

  it("el evento del sistema envía <submódulo>:<evento> y exige elegirlo", async () => {
    renderAnswered()
    chooseDestination("Incidentes")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Se marca sola cuando ocurre" }))
    save()
    expect(await screen.findByText("Elige qué tiene que ocurrir para darla por cumplida.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()

    fireEvent.click(document.getElementById("creator-completion-event")!)
    fireEvent.click(screen.getByRole("option", { name: "Incidente cerrado" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation).toEqual({ mode: "native_event", completionEventKey: "incidents:incident_closed" })
  })

  it("la constancia envía el modo manual", async () => {
    renderAnswered()
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Alguien deja constancia" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation).toEqual({ mode: "manual" })
  })
})

describe("no se borra nada en silencio al cambiar de submódulo", () => {
  it("quita el curso elegido con un aviso cuando el destino nuevo no admite cursos", () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    expect(screen.getByText("Elegido: Conducción segura")).toBeInTheDocument()

    chooseDestination("Inspecciones")
    expect(screen.queryByText("Elegido: Conducción segura")).toBeNull()
    expect(screen.getByText("Quitamos «Conducción segura» porque Inspecciones no usa esa clase de registro.")).toBeInTheDocument()
  })

  it("conserva el curso si el destino sigue admitiéndolo y no avisa nada", () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    chooseDestination("Capacitación")
    expect(screen.getByText("Elegido: Conducción segura")).toBeInTheDocument()
    expect(screen.queryByText(/Quitamos/)).toBeNull()
  })

  it("cambiar la actividad del catálogo ya no borra el instrumento elegido", () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    chooseCatalogActivity()
    expect(screen.getByText("Elegido: Conducción segura")).toBeInTheDocument()
  })

  it("avisa cuando el destino nuevo no tiene la opción elegida y baja a la constancia", () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    chooseDestination("Incidentes")
    expect(screen.getByText("«Sí, elegir ahora» no se puede con Incidentes; quedó «Alguien deja constancia».")).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Alguien deja constancia" })).toHaveAttribute("aria-checked", "true")
  })
})

describe("«¿Cómo se mide?»", () => {
  it("con calendario ofrece cantidad planificada y cobertura; sin él, casos a tiempo y cobertura", () => {
    renderAnswered()
    expect(measurementRegion().getByRole("radio", { name: "Cumplir cada fecha" })).toHaveAttribute("aria-checked", "true")
    expect(measurementRegion().getByRole("radio", { name: "Llegar a un % de personas" })).toBeInTheDocument()
    expect(measurementRegion().queryByRole("radio", { name: "Cerrar cada caso a tiempo" })).toBeNull()

    chooseEvent()
    // Una sola forma posible: se dice, no se elige.
    expect(measurementRegion().getByText(/Se exige cerrar cada caso a tiempo/)).toBeInTheDocument()
    expect(measurementRegion().queryByRole("radio")).toBeNull()
  })

  it("ya no fija meta ni unidad a mano: cantidad planificada se envía sin meta", async () => {
    renderAnswered()
    chooseCatalogActivity()
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    const payload = mockSave.mock.calls[0]![0]
    expect(payload.measurement).toEqual({
      indicatorMode: "planned_vs_completed",
      coverageCounting: "quantity",
      targetValue: null,
      subjectSource: null,
      subjectCapabilityCodes: null,
    })
    expect(payload).not.toHaveProperty("indicatorMode")
    expect(payload).not.toHaveProperty("targetValue")
    expect(payload).not.toHaveProperty("targetUnit")
  })

  it("casos cerrados a tiempo cuando la actividad nace de un evento", async () => {
    renderAnswered()
    chooseCatalogActivity()
    chooseEvent()
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].measurement.indicatorMode).toBe("closed_on_time")
    // Sin explicación propia del caso viaja el nombre del evento elegido.
    expect(mockSave.mock.calls[0]![0].triggerDescription).toBe(WORKER_EVENT)
  })

  it("cobertura de la dotación: cuenta personas distintas y manda la meta", async () => {
    renderAnswered()
    chooseCatalogActivity()
    choosePeopleGoal()
    expect(screen.getByLabelText(/^Meta \(%\)/)).toHaveValue(100)
    fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "90" } })
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].measurement).toEqual({
      indicatorMode: "coverage",
      coverageCounting: "distinct_subjects",
      targetValue: 90,
      subjectSource: "dotacion",
      subjectCapabilityCodes: null,
    })
  })

  it("cobertura por capacidades: elige las capacidades y las manda", async () => {
    renderAnswered({ capabilities: CAPABILITIES })
    chooseCatalogActivity()
    choosePeopleGoal()
    fireEvent.click(document.getElementById("creator-population")!)
    fireEvent.click(screen.getByRole("option", { name: "Personas con capacidades" }))

    save()
    expect(await screen.findByText("Elige al menos una capacidad para armar el grupo de personas.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Conduce vehículos" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].measurement).toMatchObject({
      indicatorMode: "coverage",
      subjectSource: "trabajadores_capacidad",
      subjectCapabilityCodes: ["drives_vehicle"],
    })
  })

  it("sin capacidades configuradas manda a crearlas en lugar de dejar un campo vacío", () => {
    renderAnswered({ capabilities: [] })
    choosePeopleGoal()
    fireEvent.click(document.getElementById("creator-population")!)
    fireEvent.click(screen.getByRole("option", { name: "Personas con capacidades" }))
    expect(screen.getByRole("link", { name: "Créalas en Cargos" })).toHaveAttribute("href", "/admin/cargos")
  })

  it("desmarcar «una sola vez» vuelve a sumar ejecuciones", async () => {
    renderAnswered()
    chooseCatalogActivity()
    choosePeopleGoal()
    fireEvent.click(screen.getByLabelText("Contar a cada persona una sola vez en el ciclo"))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].measurement.coverageCounting).toBe("quantity")
  })

  it("una meta fuera de 1 a 100 no se guarda", async () => {
    renderAnswered()
    chooseCatalogActivity()
    choosePeopleGoal()
    fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "150" } })
    save()
    expect(await screen.findByText("Ingresa una meta entre 1 y 100 %.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()
  })
})

describe("vista previa", () => {
  it("dice cómo se acredita y cómo se mide, sin cifras cuando el padrón no se conoce", () => {
    renderAnswered({ capabilities: CAPABILITIES, programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    choosePeopleGoal()
    expect(screen.getByText(/Quedará «Pendiente de vinculación» hasta que se elija un curso/)).toBeInTheDocument()
    expect(screen.getByText(/En cada faena, se contará una vez a cada trabajador de la dotación que complete el curso que se elija dentro del año del programa\. La meta es el 100 % del grupo\./)).toBeInTheDocument()
    expect(screen.getByText(/Cada mes: 12 veces en el programa/)).toBeInTheDocument()
    expect(screen.getByText("Falta elegir el curso; puedes hacerlo después.")).toBeInTheDocument()
  })

  it("con el padrón conocido de la faena dice cuántas personas exige la meta", () => {
    renderAnswered({
      programWorksites: [WORKSITES[0]!],
      populationHints: { dotacion: { "ws-1": 20 } },
    })
    choosePeopleGoal()
    fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "90" } })
    expect(screen.getByText(/En esta faena, se contará una vez a cada trabajador de la dotación.*La meta requiere 18 de 20\./)).toBeInTheDocument()
  })

  it("el vínculo con un curso lo nombra en la vista previa", () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    expect(screen.getByText(/Se acreditará con «Conducción segura» \(curso\) al cerrar una sesión o capacitación del curso\. Vale para todas las faenas del programa\./)).toBeInTheDocument()
  })
})

describe("borrador local", () => {
  it("conserva y restaura la forma de acreditar y de medir al volver de otro submódulo", async () => {
    const first = renderAnswered({ programWorksites: WORKSITES, capabilities: CAPABILITIES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    choosePeopleGoal()
    fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "80" } })
    first.unmount()

    renderCreator({ programWorksites: WORKSITES, capabilities: CAPABILITIES })
    await waitFor(() => expect(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" })).toHaveAttribute("aria-checked", "true"))
    expect(screen.getByText("Elegido: Conducción segura")).toBeInTheDocument()
    expect(measurementRegion().getByRole("radio", { name: "Llegar a un % de personas" })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByLabelText(/^Meta \(%\)/)).toHaveValue(80)
  })

  it("un borrador de la versión anterior (sin los campos nuevos) se abre sin romper", async () => {
    window.localStorage.setItem("pdtp-builder:program-2027:activity-draft:annual_add", JSON.stringify({
      sourceKind: "catalog",
      catalogActivityId: "catalog-test",
      responsibleSlug: "prevencionista",
      scheduleMode: "triggered",
      destinationConnectorKey: "training",
      instrumentId: "binding-viejo",
    }))
    renderCreator({ programId: "program-2027" })
    await waitFor(() => expect(measurementRegion().getByText(/Se exige cerrar cada caso a tiempo/)).toBeInTheDocument())
    // Su calendario cuenta como ya contestado.
    expect(screen.getByRole("radio", { name: "Cuando ocurra algo" })).toHaveAttribute("aria-checked", "true")
    expect(accreditationRegion().getByRole("radio", { name: "Todavía no, elijo después" })).toHaveAttribute("aria-checked", "true")
  })

  it("al guardar se limpia el borrador y el formulario vuelve a su estado inicial", async () => {
    renderAnswered()
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Alguien deja constancia" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    expect(window.localStorage.getItem("pdtp-builder:program-2027:activity-draft:annual_add")).toBeNull()
    // Vuelve a las preguntas sin contestar.
    expect(screen.getByRole("button", { name: /Seleccionar actividad$/ })).toBeInTheDocument()
    expect(document.getElementById("guided-responsible")).toHaveTextContent("Elige un responsable")
    expect(screen.queryByRole("region", { name: /¿Ya existe|¿Cómo queda registrado/ })).toBeNull()
  })
})

describe("borrador guardado y actividad pedida desde el catálogo", () => {
  it("la actividad pedida gana sobre «Escribir una nueva» y se conserva el resto del borrador", async () => {
    window.localStorage.setItem("pdtp-builder:program-2027:activity-draft:annual_add", JSON.stringify({
      sourceKind: "new", title: "A medio escribir", catalogActivityId: "", responsibleSlug: "jefatura", scheduleTouched: false,
    }))
    renderCreator({ canCreateCatalogActivity: true, initialCatalogActivityId: "catalog-test" })
    await waitFor(() => expect(document.getElementById("guided-responsible")).toHaveTextContent("Jefatura de terreno"))
    expect(screen.getByRole("button", { name: "Elegir una conocida" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: /Verificar controles preventivos$/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Escribir una nueva" }))
    expect(screen.getByLabelText(/^Título/)).toHaveValue("A medio escribir")
  })
})

describe("borrador guardado al abrir por la versión anterior", () => {
  it("sin actividad ni título no restaura lo que venía puesto solo", () => {
    window.localStorage.setItem("pdtp-builder:program-2027:activity-draft:annual_add", JSON.stringify({
      sourceKind: "catalog", catalogActivityId: "", responsibleSlug: "prevencionista", scheduleMode: "scheduled", destinationConnectorKey: "inspections",
    }))
    renderCreator()
    expect(document.getElementById("guided-responsible")).toHaveTextContent("Elige un responsable")
    expect(document.getElementById("guided-destination")).toHaveTextContent("Elige cómo se comprobará")
  })
})

describe("al guardar", () => {
  it("si el formulario está en un diálogo avisa con un toast y cierra; si se queda, el botón confirma", async () => {
    const onSaved = vi.fn()
    mockSave.mockResolvedValueOnce({ ok: true, data: { annualActivityId: "annual-1" } })
    renderAnswered({ onSaved, programYear: 2027 })
    chooseCatalogActivity()
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ activityId: "annual-1", title: "Verificar controles preventivos" }))
    expect(mockToastSuccess).toHaveBeenCalledWith("“Verificar controles preventivos” quedó en el programa 2027.", { description: "Responde Equipo de Prevención · Cada mes: 12 veces en el programa." })
  })

  it("muestra el error del servidor sin perder lo escrito", async () => {
    mockSave.mockResolvedValueOnce({ ok: false, message: "El código ya existe" })
    renderAnswered()
    chooseCatalogActivity()
    choosePeopleGoal()
    fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "70" } })
    save()
    expect(await screen.findByText("El código ya existe")).toBeInTheDocument()
    expect(screen.getByLabelText(/^Meta \(%\)/)).toHaveValue(70)
  })
})

/* ── Errores accesibles: marcar el control, enlazar el mensaje y llevar el foco ── */

/** El mensaje de error que describe a un control: el elemento cuyo id aparece en su `aria-describedby`. */
function describingError(control: HTMLElement): HTMLElement {
  const ids = (control.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)
  const found = ids.map((id) => document.getElementById(id)).find((element) => element?.hasAttribute("data-field-error"))
  if (!found) throw new Error(`Ningún mensaje de error describe a «${control.outerHTML.slice(0, 80)}»`)
  return found
}

/**
 * Radix devuelve el foco al disparador de un selector o menú que se cierra, con un
 * `setTimeout(0)`. Una persona no guarda en el mismo instante; la prueba sí, y ese
 * temporizador le quitaba el foco al campo con error. Se deja pasar antes de guardar.
 */
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

describe("errores accesibles: control marcado, mensaje enlazado y foco en el primero", () => {
  it("un plazo o un intervalo vacío se pide junto a su campo, sin llegar al servidor como 0", () => {
    renderAnswered()
    chooseCatalogActivity()
    chooseSchedule("Cuando se necesite")
    fireEvent.change(document.getElementById("guided-on-demand-due")!, { target: { value: "" } })
    save()
    expect(screen.getByText("Escribe un plazo entero del 1 al 3650.")).toBeInTheDocument()
    expect(document.activeElement).toBe(document.getElementById("guided-on-demand-due"))

    chooseSchedule("Se repite")
    fireEvent.click(document.getElementById("guided-frequency")!)
    fireEvent.click(screen.getByRole("option", { name: "Otro intervalo" }))
    fireEvent.change(document.getElementById("guided-every")!, { target: { value: "" } })
    save()
    expect(screen.getByText("Escribe un número entero del 1 al 366.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it("el resumen dice el plazo de un caso en singular o plural, sin «(s)»", () => {
    renderAnswered()
    chooseEvent()
    expect(screen.getByText("Cada vez que ocurra habrá que hacerla, con plazo de 5 días.")).toBeInTheDocument()
    fireEvent.change(document.getElementById("guided-due-value")!, { target: { value: "1" } })
    expect(screen.getByText("Cada vez que ocurra habrá que hacerla, con plazo de 1 día.")).toBeInTheDocument()
  })

  it("«Vincular ahora» sin curso marca el botón del selector y lleva el foco ahí", async () => {
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    const trigger = screen.getByRole("button", { name: "Elegir curso" })
    expect(trigger).not.toHaveAttribute("aria-invalid")

    await settle()
    save()
    await screen.findByText("Elige el curso o marca «Todavía no, elijo después».")
    expect(trigger).toHaveAttribute("aria-invalid", "true")
    expect(describingError(trigger)).toHaveTextContent("Elige el curso o marca «Todavía no, elijo después».")
    expect(trigger).toHaveFocus()
    expect(mockSave).not.toHaveBeenCalled()

    // Al elegirlo, el error y la marca se retiran.
    fireEvent.click(trigger)
    expect(screen.queryByText("Elige el curso o marca «Todavía no, elijo después».")).toBeNull()
    expect(screen.getByRole("button", { name: "Elegir curso" })).not.toHaveAttribute("aria-invalid")
  })

  it("una meta de cobertura vacía marca el campo, enlaza el mensaje y lleva el foco", async () => {
    renderAnswered()
    chooseCatalogActivity()
    choosePeopleGoal()
    const meta = screen.getByLabelText(/^Meta \(%\)/)
    fireEvent.change(meta, { target: { value: "" } })

    await settle()
    save()
    await screen.findByText("Ingresa una meta entre 1 y 100 %.")
    expect(meta).toHaveAttribute("aria-invalid", "true")
    expect(describingError(meta)).toHaveTextContent("Ingresa una meta entre 1 y 100 %.")
    expect(meta).toHaveFocus()

    fireEvent.change(meta, { target: { value: "80" } })
    expect(meta).not.toHaveAttribute("aria-invalid", "true")
    expect(screen.queryByText("Ingresa una meta entre 1 y 100 %.")).toBeNull()
  })

  it("una población por capacidades sin capacidades marca el grupo y lleva el foco a la primera", async () => {
    renderAnswered({ capabilities: CAPABILITIES })
    chooseCatalogActivity()
    choosePeopleGoal()
    fireEvent.click(document.getElementById("creator-population")!)
    fireEvent.click(screen.getByRole("option", { name: "Personas con capacidades" }))
    const first = screen.getByRole("button", { name: "Conduce vehículos" })
    const group = first.closest<HTMLElement>('[role="group"]')!

    await settle()
    save()
    await screen.findByText("Elige al menos una capacidad para armar el grupo de personas.")
    expect(group).toHaveAttribute("aria-invalid", "true")
    expect(group).toHaveAttribute("data-invalid", "true")
    expect(describingError(group)).toHaveTextContent("Elige al menos una capacidad para armar el grupo de personas.")
    expect(first).toHaveFocus()

    fireEvent.click(first)
    expect(group).not.toHaveAttribute("aria-invalid", "true")
  })

  it("con varios errores el foco va al primero en el orden de la pantalla", async () => {
    renderAnswered({ programWorksites: WORKSITES, capabilities: CAPABILITIES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    choosePeopleGoal()
    fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "0" } })

    await settle()
    save()
    await screen.findByText("Ingresa una meta entre 1 y 100 %.")
    expect(screen.getByRole("button", { name: "Elegir curso" })).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByLabelText(/^Meta \(%\)/)).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("button", { name: "Elegir curso" })).toHaveFocus()
  })

  it("el evento del sistema sin elegir marca su selector", async () => {
    renderAnswered()
    chooseDestination("Incidentes")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Se marca sola cuando ocurre" }))

    await settle()
    save()
    await screen.findByText("Elige qué tiene que ocurrir para darla por cumplida.")
    const trigger = document.getElementById("creator-completion-event")!
    expect(trigger).toHaveAttribute("aria-invalid", "true")
    expect(describingError(trigger)).toHaveTextContent("Elige qué tiene que ocurrir para darla por cumplida.")
    expect(trigger).toHaveFocus()
  })

  it("un respaldo obligatorio sin ningún mecanismo abre «Ajustar detalles» y lleva el foco a la primera casilla", async () => {
    renderAnswered()
    chooseCatalogActivity()
    const details = detailsBlock()
    expect(details).not.toHaveAttribute("open")
    fireEvent.click(screen.getByLabelText("Archivo"))
    fireEvent.click(screen.getByLabelText("Registro del módulo"))

    await settle()
    save()
    await screen.findByText("Selecciona al menos un mecanismo de evidencia.")
    expect(details).toHaveAttribute("open")
    const archivo = screen.getByLabelText("Archivo")
    expect(archivo).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByLabelText("Registro del módulo")).toHaveAttribute("aria-invalid", "true")
    expect(describingError(archivo)).toHaveTextContent("Selecciona al menos un mecanismo de evidencia.")
    expect(archivo).toHaveFocus()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it("los errores por campo del servidor marcan el control, lo enfocan y se retiran al editar", async () => {
    mockSave.mockResolvedValueOnce({
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: {
        subjectSource: ["Elige de dónde sale la población que se mide."],
        targetValue: ["La meta debe estar entre 1 % y 100 %."],
        coverageCounting: ["Contar personas distintas necesita una población con nombres."],
      },
    })
    renderAnswered()
    chooseCatalogActivity()
    choosePeopleGoal()
    await settle()
    save()

    await screen.findByText("Elige de dónde sale la población que se mide.")
    const population = document.getElementById("creator-population")!
    const meta = screen.getByLabelText(/^Meta \(%\)/)
    expect(population).toHaveAttribute("aria-invalid", "true")
    expect(describingError(population)).toHaveTextContent("Elige de dónde sale la población que se mide.")
    expect(meta).toHaveAttribute("aria-invalid", "true")
    expect(describingError(meta)).toHaveTextContent("La meta debe estar entre 1 % y 100 %.")
    // El primero en la pantalla recibe el foco.
    expect(population).toHaveFocus()
    // Lo que no tiene control propio no se pierde: va en el aviso.
    expect(screen.getByText("Contar personas distintas necesita una población con nombres.")).toBeInTheDocument()

    // Al editar, el error del servidor ya no describe lo que hay en pantalla.
    fireEvent.change(meta, { target: { value: "90" } })
    expect(meta).not.toHaveAttribute("aria-invalid", "true")
    expect(screen.queryByText("La meta debe estar entre 1 % y 100 %.")).toBeNull()
    expect(screen.queryByText("Contar personas distintas necesita una población con nombres.")).toBeNull()
  })

  it("el error del servidor sobre el instrumento marca el botón del selector", async () => {
    mockSave.mockResolvedValueOnce({
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: { initialLink: ["Ese instrumento no corresponde a «Capacitación»."] },
    })
    renderAnswered({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    await settle()
    save()

    await screen.findByText("Ese instrumento no corresponde a «Capacitación».")
    const trigger = screen.getByRole("button", { name: "Elegir curso" })
    expect(trigger).toHaveAttribute("aria-invalid", "true")
    expect(describingError(trigger)).toHaveTextContent("Ese instrumento no corresponde a «Capacitación».")
    expect(trigger).toHaveFocus()
  })

  it("un error del servidor sobre las notas abre «Ajustar detalles»", async () => {
    mockSave.mockResolvedValueOnce({
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: { notes: ["Las notas son demasiado largas."] },
    })
    renderAnswered()
    chooseCatalogActivity()
    const details = detailsBlock()
    await settle()
    save()
    await screen.findByText("Las notas son demasiado largas.")
    expect(details).toHaveAttribute("open")
    const notes = document.getElementById("guided-notes")!
    expect(notes).toHaveAttribute("aria-invalid", "true")
    expect(describingError(notes)).toHaveTextContent("Las notas son demasiado largas.")
    expect(notes).toHaveFocus()
  })
})

/* ── Edición («Configurar») ────────────────────────────────────────────── */

const COVERAGE_ACTIVITY: PdtpActivityCreatorInitialValue = {
  id: "act-9",
  n: 9,
  catalogActivityId: "catalog-test",
  activity: "Texto propio de la actividad, distinto al del catálogo",
  program: "Guía propia",
  responsibleSlugs: ["prevencionista", "jefatura"],
  audienceRoles: [],
  scheduleMode: "scheduled",
  recurrenceRule: { frequency: "monthly", interval: 1, plannedQuantity: 1, weekOfMonth: 1 },
  scheduleDefinition: { version: 1, kind: "recurring", startDate: "2027-01-01", endDate: "2027-12-31", every: 1, unit: "month", dayOfMonth: 1, plannedQuantity: 1 },
  triggerType: null,
  triggerDescription: null,
  dueDays: null,
  dueHours: null,
  evidenceRequirement: "Acta firmada",
  notes: null,
  executionConfig: {
    destinationConnectorKey: "training",
    accreditationBindingId: "binding-historico",
    completionPolicy: "source_completed",
    evidenceRequired: true,
    acceptedEvidenceKinds: ["file"],
    accreditationMode: "instrument",
    completionEventKey: null,
  },
  measurement: {
    indicatorMode: "coverage",
    coverageCounting: "distinct_subjects",
    targetValue: 85,
    subjectSource: "trabajadores_capacidad",
    subjectCapabilityCodes: ["drives_vehicle"],
  },
  reminderRules: [],
}

function renderEdit(initial: PdtpActivityCreatorInitialValue = COVERAGE_ACTIVITY, props: Props = {}) {
  return renderCreator({
    mode: "edit",
    initialActivity: initial,
    programWorksites: WORKSITES,
    capabilities: CAPABILITIES,
    ...props,
  })
}

describe("edición: carga lo guardado y no lo pisa", () => {
  it("muestra la cobertura, el grupo y la meta que la actividad ya tiene", () => {
    renderEdit()
    expect(measurementRegion().getByRole("radio", { name: "Llegar a un % de personas" })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByLabelText(/^Meta \(%\)/)).toHaveValue(85)
    expect(screen.getByRole("button", { name: "Conduce vehículos" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "Opera equipos" })).toHaveAttribute("aria-pressed", "false")
    expect(accreditationRegion().getByRole("radio", { name: /^Con un/ })).toHaveAttribute("aria-checked", "true")
  })

  it("muestra el texto propio de la actividad, no el del catálogo", () => {
    renderEdit()
    expect(screen.getByText("Texto propio de la actividad, distinto al del catálogo")).toBeInTheDocument()
    expect(screen.queryByText("Verificar controles antes de iniciar la tarea")).toBeNull()
  })

  it("guardar sin tocar la medición ni la acreditación no las reenvía ni reemplaza el texto", async () => {
    renderEdit()
    save()
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    const payload = mockUpdate.mock.calls[0]![0]
    expect(payload).not.toHaveProperty("measurement")
    expect(payload).not.toHaveProperty("accreditation")
    expect(payload).not.toHaveProperty("activity")
    expect(payload).not.toHaveProperty("program")
    expect(payload).not.toHaveProperty("indicatorMode")
    expect(payload).not.toHaveProperty("targetValue")
    expect(payload).not.toHaveProperty("targetUnit")
    expect(payload.activityId).toBe("act-9")
    // El vínculo histórico y los dos responsables guardados se conservan porque no viajan.
    expect(payload).not.toHaveProperty("executionConfig")
    expect(payload).not.toHaveProperty("responsibleSlugs")
    expect(payload).not.toHaveProperty("responsibleDisplay")
    expect(screen.queryByText("Qué cambiará al guardar")).toBeNull()
  })

  it("si cambia la meta, manda la medición completa y dice qué cambiará", async () => {
    renderEdit()
    fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "95" } })
    expect(screen.getByText("Qué cambiará al guardar")).toBeInTheDocument()
    expect(screen.getByText("Meta:")).toBeInTheDocument()
    expect(screen.getByText(/de 85 % a 95 %\./)).toBeInTheDocument()
    save()
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    const payload = mockUpdate.mock.calls[0]![0]
    expect(payload.measurement).toEqual({
      indicatorMode: "coverage",
      coverageCounting: "distinct_subjects",
      targetValue: 95,
      subjectSource: "trabajadores_capacidad",
      subjectCapabilityCodes: ["drives_vehicle"],
    })
    expect(payload).not.toHaveProperty("accreditation")
  })

  it("cambiar la forma de acreditar manda sólo eso y avisa que los vínculos dejan de acreditar", async () => {
    renderEdit()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Alguien deja constancia" }))
    expect(screen.getByText(/Cómo sabremos que se cumplió:/)).toBeInTheDocument()
    expect(screen.getByText("Lo que ya está elegido (cursos, plantillas u otros) se conserva y sigue contando mientras no uses «Desvincular».")).toBeInTheDocument()
    save()
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    const payload = mockUpdate.mock.calls[0]![0]
    expect(payload.accreditation).toEqual({ mode: "manual" })
    expect(payload).not.toHaveProperty("measurement")
    expect(mockRefresh).toHaveBeenCalled()
  })

  it("una actividad anterior (sin modo) se muestra «Como hasta ahora» y no se le impone ninguno", async () => {
    renderEdit({
      ...COVERAGE_ACTIVITY,
      executionConfig: { ...COVERAGE_ACTIVITY.executionConfig!, accreditationMode: null, accreditationBindingId: null },
    })
    expect(accreditationRegion().getByRole("radio", { name: "Como hasta ahora" })).toHaveAttribute("aria-checked", "true")
    save()
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    expect(mockUpdate.mock.calls[0]![0]).not.toHaveProperty("accreditation")
  })

  it("una forma de medir anterior que la pantalla no ofrece se conserva y se explica", async () => {
    renderEdit({ ...COVERAGE_ACTIVITY, measurement: { indicatorMode: "completed_count", targetValue: 100 } })
    expect(screen.getByText(/Esta actividad se mide con «Cantidad ejecutada»/)).toBeInTheDocument()
    expect(measurementRegion().getAllByRole("radio").every((radio) => radio.getAttribute("aria-checked") === "false")).toBe(true)
    save()
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    expect(mockUpdate.mock.calls[0]![0]).not.toHaveProperty("measurement")
  })

  it("una cobertura anterior sin población pide elegirla sólo si se cambia la medición", async () => {
    renderEdit({ ...COVERAGE_ACTIVITY, measurement: { indicatorMode: "coverage", coverageCounting: "quantity", targetValue: 100, subjectSource: null, subjectCapabilityCodes: null } })
    save()
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1))
    expect(mockUpdate.mock.calls[0]![0]).not.toHaveProperty("measurement")

    fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "90" } })
    save()
    expect(await screen.findByText("Elige el grupo de personas que se mide.")).toBeInTheDocument()
    expect(mockUpdate).toHaveBeenCalledTimes(1)
  })

  it("administra los vínculos en el panel de la actividad, sin rehacerla", () => {
    renderEdit()
    const panel = screen.getByTestId("links-panel")
    expect(panel).toHaveAttribute("data-activity", "act-9")
    expect(panel).toHaveAttribute("data-connector", "training")
    expect(panel).toHaveAttribute("data-can-manage", "true")
    fireEvent.click(screen.getByRole("button", { name: "Simular cambio de vínculos" }))
    expect(mockRefresh).toHaveBeenCalled()
  })

  it("sin permiso sobre el submódulo el panel queda en sólo lectura con a quién pedirlo", () => {
    const connectors = listCreatorConnectors().map((connector) => connector.key === "training" ? { ...connector, canConfigure: false } : connector)
    renderEdit(COVERAGE_ACTIVITY, { connectors })
    expect(screen.getByTestId("links-panel")).toHaveAttribute("data-can-manage", "false")
    expect(screen.getByText("Pídeselo a quien administra Capacitación.")).toBeInTheDocument()
  })

  it("si cambia el submódulo, avisa que hay que desvincular antes y el panel sigue siendo el de los vínculos de hoy", () => {
    renderEdit()
    chooseDestination("Inspecciones")
    expect(screen.getByText(/lo elegido hoy es de Capacitación: usa «Desvincular» antes de guardar el cambio\./)).toBeInTheDocument()
    expect(screen.getByTestId("links-panel")).toHaveAttribute("data-connector", "training")
  })

  it("una actividad que no se acredita con instrumentos espera a guardar el cambio de submódulo para vincular", () => {
    renderEdit({
      ...COVERAGE_ACTIVITY,
      executionConfig: { ...COVERAGE_ACTIVITY.executionConfig!, accreditationMode: "manual", accreditationBindingId: null },
    })
    chooseDestination("Inspecciones")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: /^Con un/ }))
    expect(screen.queryByTestId("links-panel")).toBeNull()
    expect(screen.getByText(/Guarda la actividad para poder elegir/)).toBeInTheDocument()
  })

  it("no guarda borrador local al editar", () => {
    renderEdit()
    fireEvent.change(screen.getByLabelText(/^Meta \(%\)/), { target: { value: "70" } })
    expect(window.localStorage.length).toBe(0)
  })

  it("«Vincular» desde la tabla lleva la vista a la acreditación", () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    renderEdit(COVERAGE_ACTIVITY, { focusSection: "accreditation" })
    expect(scrollIntoView).toHaveBeenCalled()
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
  })

  it("al guardar cierra con un aviso", async () => {
    const onSaved = vi.fn()
    renderEdit(COVERAGE_ACTIVITY, { onSaved })
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(mockToastSuccess).toHaveBeenCalledWith(expect.stringContaining("“Verificar controles preventivos” quedó actualizada en el programa"), expect.anything())
  })
})

describe("origen de la actividad al planificar el programa", () => {
  it("con permiso de catálogo ofrece escribir una nueva; código y guía quedan en «Ajustar detalles», opcionales", () => {
    renderCreator({ canCreateCatalogActivity: true })
    expect(screen.getByRole("button", { name: "Elegir una conocida" })).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(screen.getByRole("button", { name: "Escribir una nueva" }))
    expect(screen.getByLabelText(/^Título/)).toBeInTheDocument()
    expect(screen.getByLabelText(/En qué consiste \(opcional\)/)).toBeInTheDocument()
    expect(detailsBlock()).toContainElement(screen.getByLabelText(/Código de catálogo \(opcional\)/))
    expect(detailsBlock()).toContainElement(screen.getByLabelText(/Guía de ejecución/))
    expect(screen.getByText("Si lo dejas vacío, se genera solo a partir del título.")).toBeInTheDocument()
  })

  it("una actividad nueva sólo con título no envía código, descripción ni guía", async () => {
    renderAnswered({ canCreateCatalogActivity: true })
    fireEvent.click(screen.getByRole("button", { name: "Escribir una nueva" }))
    fireEvent.change(screen.getByLabelText(/^Título/), { target: { value: "Capacitar conductores" } })
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].source).toEqual({ kind: "new", title: "Capacitar conductores" })
  })

  it("un título repetido que devuelve el servidor queda junto al título", async () => {
    mockSave.mockResolvedValueOnce({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { title: ["Ya existe una actividad con ese título."] } })
    renderAnswered({ canCreateCatalogActivity: true })
    fireEvent.click(screen.getByRole("button", { name: "Escribir una nueva" }))
    const title = screen.getByLabelText(/^Título/)
    fireEvent.change(title, { target: { value: "Capacitar conductores" } })
    await settle()
    save()
    await screen.findByText("Ya existe una actividad con ese título.")
    expect(describingError(title)).toHaveTextContent("Ya existe una actividad con ese título.")
    expect(title).toHaveFocus()
  })

  it("sin ese permiso, sólo se elige una actividad del catálogo", () => {
    renderCreator({ canCreateCatalogActivity: false })
    expect(screen.queryByRole("button", { name: "Escribir una nueva" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Seleccionar actividad$/ })).toBeInTheDocument()
  })
})

/* ── El marco: cuatro preguntas, un bloque plegado y el resumen ────────── */

/** Lo que se ve y se puede tocar: fuera lo plegado y lo que Radix esconde. */
function visibleControls(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>("form :is(button, input, select, textarea, summary, a[href])")]
    .filter((control) => !control.closest('[aria-hidden="true"]') && control.getAttribute("type") !== "hidden")
    .filter((control) => control.tagName === "SUMMARY" || !control.closest("details:not([open])"))
}

describe("al abrir en blanco", () => {
  it("muestra 12 controles o menos, un solo bloque plegado y las cuatro preguntas sin contestar", () => {
    const { container } = renderCreator({ canCreateCatalogActivity: true, onCancel: () => {}, programWorksites: WORKSITES })
    expect(visibleControls(container).length).toBeLessThanOrEqual(12)
    expect(container.querySelectorAll("details")).toHaveLength(1)
    for (const name of ["1. ¿Qué hay que hacer?", "2. ¿Quién responde?", "3. ¿Para cuándo?", "4. ¿Cómo sabremos que se cumplió?"]) {
      expect(screen.getByRole("group", { name })).toBeInTheDocument()
    }
    expect(document.getElementById("guided-responsible")).toHaveTextContent("Elige un responsable")
    expect(document.getElementById("guided-destination")).toHaveTextContent("Elige cómo se comprobará")
    expect(screen.getAllByRole("radio").every((radio) => radio.getAttribute("aria-checked") === "false")).toBe(true)
    expect(screen.queryByRole("region", { name: "¿Qué se exige?" })).toBeNull()
    expect(screen.queryByLabelText("Archivo")).toBeNull()
    // Con las preguntas a la vista, lo que falta se dice recién cuando hay algo contestado.
    expect(screen.queryByText(/^Falta contestar/)).toBeNull()
    chooseResponsible()
    expect(screen.getByText("Falta contestar qué hay que hacer, para cuándo y cómo sabremos que se cumplió.")).toBeInTheDocument()
  })

  it("guardar sin contestar marca cada pregunta junto a su campo y lleva el foco a la primera", async () => {
    renderCreator()
    await settle()
    save()
    for (const message of ["Elige una actividad.", "Elige quién responde.", "Elige para cuándo.", "Elige cómo sabremos que se cumplió."]) {
      expect(await screen.findByText(message)).toBeInTheDocument()
    }
    const picker = screen.getByRole("button", { name: /Seleccionar actividad$/ })
    expect(describingError(picker)).toHaveTextContent("Elige una actividad.")
    expect(picker).toHaveFocus()
    expect(describingError(document.getElementById("guided-responsible")!)).toHaveTextContent("Elige quién responde.")
    expect(describingError(document.getElementById("guided-destination")!)).toHaveTextContent("Elige cómo sabremos que se cumplió.")
    expect(mockSave).not.toHaveBeenCalled()
  })

  it("dentro de un diálogo no repite el título y vuelve a la ruta que le indican", () => {
    renderCreator({ hideHeader: true, returnTo: "/prevencion/pdtp/p-1/editar?agregar=1", programWorksites: WORKSITES })
    expect(screen.queryByRole("heading", { name: "Agregar actividad al programa" })).toBeNull()
    expect(screen.getByRole("heading", { level: 3, name: "1. ¿Qué hay que hacer?" })).toBeInTheDocument()
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Sí, elegir ahora" }))
    expect(screen.getByTestId("instrument-picker").getAttribute("data-create-href")).toContain(encodeURIComponent("/prevencion/pdtp/p-1/editar?agregar=1"))
  })
})

describe("meta de personas", () => {
  const PERIOD = { programPeriodStart: "2027-01-01", programPeriodEnd: "2027-12-31" }

  it("sin calendario elegido propone la fecha límite del programa, lo dice y así se guarda", async () => {
    renderCreator(PERIOD)
    chooseResponsible()
    chooseCatalogActivity()
    chooseDestination("Capacitación")
    choosePeopleGoal()
    expect(screen.getByRole("radio", { name: "Una fecha límite" })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByText(/Pusimos una fecha límite: 31-12-2027\./)).toBeInTheDocument()
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].scheduleDefinition).toEqual({ version: 1, kind: "one_time", date: "2027-12-31" })
  })

  it("si ya se repite no cambia nada: avisa y ofrece usar una sola fecha", () => {
    renderAnswered(PERIOD)
    choosePeopleGoal()
    expect(screen.getByRole("radio", { name: "Se repite" })).toHaveAttribute("aria-checked", "true")
    expect(screen.queryByText(/Pusimos una fecha límite/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Usar una sola fecha límite" }))
    expect(screen.getByRole("radio", { name: "Una fecha límite" })).toHaveAttribute("aria-checked", "true")
    expect(screen.queryByRole("button", { name: "Usar una sola fecha límite" })).toBeNull()
  })
})

describe("recordatorios", () => {
  it("se dicen en palabras y guardan el mismo desfase", async () => {
    renderAnswered()
    chooseCatalogActivity()
    detailsBlock().open = true
    const amount = screen.getByLabelText("Cuánto antes o después, recordatorio 1")
    expect(amount).toHaveValue(5)
    fireEvent.change(amount, { target: { value: "" } })
    fireEvent.change(screen.getByLabelText("Cuánto antes o después, recordatorio 1"), { target: { value: "3" } })
    fireEvent.click(screen.getByRole("button", { name: "Agregar recordatorio" }))
    fireEvent.click(screen.getByRole("button", { name: "Agregar recordatorio" }))
    fireEvent.click(screen.getByLabelText("Momento del recordatorio 3"))
    fireEvent.click(screen.getByRole("option", { name: "después" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].reminderRules).toEqual([
      { offsetValue: -3, offsetUnit: "day" },
      { offsetValue: 0, offsetUnit: "day" },
      { offsetValue: 1, offsetUnit: "day" },
    ])
  })
})

describe("edición: corregir el texto", () => {
  it("con permiso de catálogo parte de los textos de la actividad y no envía «text» si no se tocan", async () => {
    renderEdit(COVERAGE_ACTIVITY, { canCreateCatalogActivity: true })
    expect(screen.getByLabelText(/^Título/)).toHaveValue("Verificar controles preventivos")
    expect(screen.getByLabelText(/En qué consiste/)).toHaveValue("Texto propio de la actividad, distinto al del catálogo")
    expect(screen.getByLabelText(/Guía de ejecución/)).toHaveValue("Guía propia")
    save()
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    expect(mockUpdate.mock.calls[0]![0]).not.toHaveProperty("text")
  })

  it("al corregir el título envía los tres textos en «text» y, si el servidor lo rechaza, no pierde lo escrito", async () => {
    mockUpdate.mockResolvedValueOnce({ ok: false, message: "El catálogo tiene una versión más nueva." })
    renderEdit(COVERAGE_ACTIVITY, { canCreateCatalogActivity: true })
    fireEvent.change(screen.getByLabelText(/^Título/), { target: { value: "Verificar controles críticos" } })
    save()
    expect(await screen.findByText("El catálogo tiene una versión más nueva.")).toBeInTheDocument()
    expect(mockUpdate.mock.calls[0]![0].text).toEqual({
      title: "Verificar controles críticos",
      description: "Texto propio de la actividad, distinto al del catálogo",
      executionGuidance: "Guía propia",
    })
    expect(screen.getByLabelText(/^Título/)).toHaveValue("Verificar controles críticos")
  })
})

/* ── Revisión independiente (2026-12-21) ───────────────────────────────── */

const DRAFT_KEY = "pdtp-builder:program-2027:activity-draft:annual_add"
const YEAR_2027 = { programYear: 2027, programPeriodStart: "2027-01-01", programPeriodEnd: "2027-12-31" }
const PEOPLE_GOAL = "Llegar a un % de personas"
const sentUpdate = async () => {
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled())
  return mockUpdate.mock.calls[0]![0]
}
const setDeactivated: Partial<PdtpActivityCreatorInitialValue> = { responsibleSlugs: ["ex_jefe"], responsibleDisplay: "Ana Soto" }

describe("recorrido como la jefa de prevención", () => {
  it("una meta de personas parte sin grupo ni porcentaje, y los pide antes de guardar", () => {
    renderAnswered(YEAR_2027)
    chooseCatalogActivity()
    fireEvent.click(measurementRegion().getByRole("radio", { name: PEOPLE_GOAL }))
    expect(document.getElementById("creator-population")).toHaveTextContent("Elige el grupo")
    expect(screen.getByLabelText(/^Meta \(%\)/)).toHaveValue(null)
    expect(screen.getByText("Falta decir qué personas y qué meta.")).toBeInTheDocument()
    save()
    expect(screen.getByText("Elige el grupo de personas que se mide.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it("con fecha límite, la explicación dice hasta cuándo cuenta", () => {
    renderAnswered(YEAR_2027)
    chooseSchedule("Una fecha límite")
    chooseDestination("Capacitación")
    choosePeopleGoal()
    expect(screen.getByText(/que complete el curso que se elija hasta fines de diciembre de 2027\. La meta es el 100 % del grupo\./)).toBeInTheDocument()
  })

  it("una actividad que ya está en el programa se ve, pero no se puede elegir", () => {
    renderAnswered({ catalogActivities: [{ ...CATALOG[0]!, inProgram: true }] })
    fireEvent.click(screen.getByRole("button", { name: /Seleccionar actividad$/ }))
    const option = screen.getByRole("option", { name: /Verificar controles preventivos/ })
    expect(option).toHaveTextContent("Ya está en este programa")
    expect(option).not.toHaveTextContent("PDT-TEST-ACTIVITY")
    fireEvent.click(option)
    expect(screen.getByRole("button", { name: /Seleccionar actividad$/ })).toBeInTheDocument()
  })

  it("al recuperar lo que dejó a medias lo dice y deja empezar de cero", () => {
    const { unmount } = renderAnswered()
    chooseCatalogActivity()
    unmount()
    renderCreator()
    expect(screen.getByText(/Recuperamos lo que habías dejado a medias/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Verificar controles preventivos$/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Empezar de cero" }))
    expect(screen.queryByText(/Recuperamos lo que habías/)).toBeNull()
    expect(screen.getByRole("button", { name: /Seleccionar actividad$/ })).toBeInTheDocument()
    cleanup()
    renderCreator()
    expect(screen.queryByText(/Recuperamos lo que habías/)).toBeNull()
  })

  it("no dice que recuperó algo si la persona no alcanzó a contestar nada", () => {
    const { unmount } = renderCreator({ canCreateCatalogActivity: true })
    fireEvent.click(screen.getByRole("button", { name: "Escribir una nueva" }))
    unmount()
    expect(window.localStorage.length).toBe(0)
    renderCreator()
    expect(screen.queryByText(/Recuperamos lo que habías/)).toBeNull()
  })
})

describe("M1 · una meta de personas necesita calendario", () => {
  it("al crear sin fechas no se ofrece, y la única forma se dice en una frase", () => {
    renderAnswered()
    chooseSchedule("Cuando se necesite")
    expect(measurementRegion().queryByRole("radio")).toBeNull()
    expect(measurementRegion().getByText(/Se exige cerrar cada caso a tiempo/)).toBeInTheDocument()
  })

  it("si ya estaba elegida y el calendario deja de tener fechas, pasa a casos a tiempo y lo avisa", async () => {
    renderAnswered(YEAR_2027)
    chooseCatalogActivity()
    choosePeopleGoal()
    chooseSchedule("Cuando se necesite")
    expect(screen.getByText(/sin fechas en el calendario, una meta de personas no se mide/)).toBeInTheDocument()
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].measurement.indicatorMode).toBe("closed_on_time")
  })

  it("al editar una que ya la tenía la conserva, avisa que así no se mide y ofrece la fecha límite", async () => {
    renderEdit({ ...COVERAGE_ACTIVITY, scheduleMode: "on_demand", recurrenceRule: null, scheduleDefinition: { version: 1, kind: "on_demand", dueValue: 5, dueUnit: "day" }, dueDays: 5 })
    expect(measurementRegion().getByRole("radio", { name: PEOPLE_GOAL })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByText(/Así no se mide/)).toBeInTheDocument()
    save()
    expect(await sentUpdate()).not.toHaveProperty("measurement")
    fireEvent.click(screen.getByRole("button", { name: "Usar una sola fecha límite" }))
    expect(screen.getByRole("radio", { name: "Una fecha límite" })).toHaveAttribute("aria-checked", "true")
    expect(screen.queryByText(/Así no se mide/)).toBeNull()
  })
})

describe("A1 · abrir y guardar sin tocar nada no cambia nada", () => {
  it("sólo viaja la actividad", async () => {
    renderEdit(COVERAGE_ACTIVITY, { canCreateCatalogActivity: true, ...YEAR_2027 })
    save()
    expect(await sentUpdate()).toEqual({ activityId: "act-9" })
  })

  it("cambiar sólo las notas envía sólo las notas", async () => {
    renderEdit()
    fireEvent.change(document.getElementById("guided-notes")!, { target: { value: "Revisar en marzo" } })
    save()
    expect(await sentUpdate()).toEqual({ activityId: "act-9", notes: "Revisar en marzo" })
  })

  it("cambiar el respaldo envía la configuración con el vínculo histórico intacto", async () => {
    renderEdit()
    fireEvent.click(screen.getByLabelText("Se requiere respaldo para acreditar"))
    save()
    const payload = await sentUpdate()
    expect(payload.executionConfig).toMatchObject({ accreditationBindingId: "binding-historico", evidencePolicy: { required: false } })
    expect(payload).not.toHaveProperty("scheduleDefinition")
    expect(payload).not.toHaveProperty("recurrenceRule")
  })

  it("cambiar el calendario envía el calendario completo", async () => {
    renderEdit()
    chooseSchedule("Cuando se necesite")
    save()
    const payload = await sentUpdate()
    expect(payload).toMatchObject({ scheduleMode: "on_demand", recurrenceRule: null, scheduleDefinition: { kind: "on_demand" }, dueDays: 5, dueHours: null })
  })
})

describe("M3 · B3 · el texto que se corrige", () => {
  it("una descripción y una guía que se completaron solas siguen al título corregido", async () => {
    const typo = "Revisar extintroes"
    renderEdit({ ...COVERAGE_ACTIVITY, title: typo, activity: typo, program: typo }, { canCreateCatalogActivity: true })
    fireEvent.change(screen.getByLabelText(/^Título/), { target: { value: "Revisar extintores" } })
    expect(screen.getByLabelText(/En qué consiste/)).toHaveValue("Revisar extintores")
    save()
    expect((await sentUpdate()).text).toEqual({ title: "Revisar extintores", description: "Revisar extintores", executionGuidance: "Revisar extintores" })
  })

  it("un texto propio no se toca, aunque coincida un momento con el título mientras se escribe", async () => {
    renderEdit({ ...COVERAGE_ACTIVITY, title: "Revisar", activity: "Revisar extintores", program: "Guía propia" }, { canCreateCatalogActivity: true })
    const title = screen.getByLabelText(/^Título/)
    fireEvent.change(title, { target: { value: "Revisar extintores" } })
    fireEvent.change(title, { target: { value: "Revisar extintores y gabinetes" } })
    save()
    expect((await sentUpdate()).text).toEqual({ title: "Revisar extintores y gabinetes", description: "Revisar extintores", executionGuidance: "Guía propia" })
  })

  it("parte del título de la revisión adoptada, no del catálogo", () => {
    renderEdit({ ...COVERAGE_ACTIVITY, title: "Título adoptado", catalogRevision: 1 }, { canCreateCatalogActivity: true })
    expect(screen.getByLabelText(/^Título/)).toHaveValue("Título adoptado")
  })

  it("con un texto nuevo en el catálogo queda en sólo lectura y dice cómo seguir", () => {
    renderEdit({ ...COVERAGE_ACTIVITY, title: "Título adoptado", catalogRevision: 1 }, {
      canCreateCatalogActivity: true,
      catalogActivities: [{ ...CATALOG[0]!, currentRevision: 2 }],
    })
    expect(screen.queryByLabelText(/^Título/)).toBeNull()
    expect(screen.getByText("Título adoptado")).toBeInTheDocument()
    expect(screen.getByText("Hay un texto nuevo en el catálogo: elige «Usar el texto nuevo» en el menú de la actividad para corregirlo.")).toBeInTheDocument()
  })

  it("una actividad retirada del catálogo no ofrece corregir el texto", () => {
    renderEdit(COVERAGE_ACTIVITY, { canCreateCatalogActivity: true, catalogActivities: [{ ...CATALOG[0]!, status: "retired" }] })
    expect(screen.queryByLabelText(/^Título/)).toBeNull()
  })
})

describe("M4 · calendario sin destino", () => {
  const SIN_DESTINO: PdtpActivityCreatorInitialValue = { ...COVERAGE_ACTIVITY, executionConfig: null, measurement: { indicatorMode: "planned_vs_completed" } }

  it("si va a enviar calendario, pide cómo sabremos que se cumplió junto al campo", async () => {
    renderEdit(SIN_DESTINO)
    chooseSchedule("Cuando se necesite")
    await settle()
    save()
    expect(await screen.findByText("Elige cómo sabremos que se cumplió.")).toBeInTheDocument()
    expect(describingError(document.getElementById("guided-destination")!)).toHaveTextContent("Elige cómo sabremos que se cumplió.")
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("sin tocar calendario ni destino se puede guardar", async () => {
    renderEdit(SIN_DESTINO)
    save()
    expect(await sentUpdate()).toEqual({ activityId: "act-9" })
  })
})

describe("actividad anterior, planificada en la grilla de semanas", () => {
  const ANTERIOR: PdtpActivityCreatorInitialValue = {
    ...COVERAGE_ACTIVITY, scheduleDefinition: null, recurrenceRule: null, executionConfig: null, measurement: { indicatorMode: "planned_vs_completed" },
  }

  it("no inventa «Se repite» cada mes: nada viene elegido y se dice que queda igual", () => {
    renderEdit(ANTERIOR)
    expect(screen.getByRole("radio", { name: "Se repite" })).toHaveAttribute("aria-checked", "false")
    expect(screen.getByText(/Si no eliges nada, se conserva/)).toBeInTheDocument()
    expect(screen.queryByText(/para cuándo\./)).toBeNull()
  })

  it("corregir sólo las notas no envía calendario", async () => {
    renderEdit(ANTERIOR)
    fireEvent.change(document.getElementById("guided-notes")!, { target: { value: "Una nota" } })
    save()
    expect(await sentUpdate()).toEqual({ activityId: "act-9", notes: "Una nota" })
  })

  it("pasar a una meta de personas no propone fecha límite ni borra las semanas marcadas", async () => {
    renderEdit({ ...ANTERIOR, executionConfig: COVERAGE_ACTIVITY.executionConfig })
    fireEvent.click(screen.getByRole("radio", { name: /% de (las )?personas/ }))
    expect(screen.queryByText(/Pusimos una fecha límite/)).toBeNull()
    expect(screen.getByRole("radio", { name: "Una fecha límite" })).toHaveAttribute("aria-checked", "false")
    expect(screen.getByText(/Si no eliges nada, se conserva/)).toBeInTheDocument()
  })

  it("si la persona elige «Se repite», aunque sea cada mes, sí se envía y se avisa del reemplazo", async () => {
    renderEdit({ ...ANTERIOR, executionConfig: COVERAGE_ACTIVITY.executionConfig })
    chooseSchedule("Se repite")
    expect(screen.getByText(/reemplaza las semanas marcadas/)).toBeInTheDocument()
    save()
    expect(await sentUpdate()).toHaveProperty("scheduleDefinition.kind", "recurring")
  })
})

describe("«Actividad preventiva» queda asociada a su selector", () => {
  it("el nombre accesible incluye el rótulo y, con error, se marca inválido", async () => {
    renderCreator()
    await settle()
    const picker = screen.getByRole("button", { name: "Actividad preventiva Seleccionar actividad" })
    expect(picker).not.toHaveAttribute("aria-invalid")
    save()
    await screen.findByText("Elige una actividad.")
    expect(picker).toHaveAttribute("aria-invalid", "true")
  })
})

describe("M5 · responsable", () => {
  it("uno desactivado se muestra con su nombre, no se reenvía y no se puede volver a elegir", async () => {
    renderEdit({ ...COVERAGE_ACTIVITY, ...setDeactivated })
    const trigger = document.getElementById("guided-responsible")!
    expect(trigger).toHaveTextContent("Ana Soto (ya no está activo)")
    expect(screen.getByText(/Responde Ana Soto/)).toBeInTheDocument()
    fireEvent.click(trigger)
    expect(screen.getByRole("option", { name: "Ana Soto (ya no está activo)" })).toHaveAttribute("data-disabled")
    fireEvent.click(screen.getByRole("option", { name: "Jefatura de terreno" }))
    save()
    expect(await sentUpdate()).toEqual({ activityId: "act-9", responsibleSlugs: ["jefatura"], responsibleDisplay: "Jefatura de terreno" })
  })

  it("sin cambiarlo no viaja", async () => {
    renderEdit({ ...COVERAGE_ACTIVITY, ...setDeactivated })
    save()
    expect(await sentUpdate()).toEqual({ activityId: "act-9" })
  })
})

describe("M6 · M7 · el calendario que no se puede guardar", () => {
  function stored(change: Record<string, unknown>) {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({
      sourceKind: "catalog", catalogActivityId: "catalog-test", responsibleSlug: "jefatura", destinationConnectorKey: "inspections",
      scheduleTouched: true, scheduleMode: "scheduled", scheduleKind: "recurring", startDate: "2027-01-01", endDate: "2027-12-31",
      recurrenceEvery: 1, recurrenceUnit: "month", dayOfMonth: 1, plannedQuantity: 1, ...change,
    }))
    renderCreator(YEAR_2027)
  }
  async function refused(message: string, id: string) {
    await settle()
    save()
    expect(await screen.findByText(message)).toBeInTheDocument()
    const control = document.getElementById(id)!
    expect(describingError(control)).toHaveTextContent(message)
    expect(mockSave).not.toHaveBeenCalled()
    return control
  }

  it("una repetición sin ninguna fecha no se guarda", async () => {
    stored({ recurrenceUnit: "week", weekdays: [1], startDate: "2027-01-05", endDate: "2027-01-08" })
    await settle()
    save()
    expect(await screen.findByText("Con esos días y fechas no cae ninguna vez. Cambia los días o el período.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it.each([
    [{ dayOfMonth: 40 }, "Escribe un día del 1 al 31.", "guided-day-of-month"],
    [{ plannedQuantity: 0.1 }, "Escribe una cantidad entre 0,25 y 100000.", "guided-quantity"],
    [{ recurrenceEvery: 500 }, "Escribe un número entero del 1 al 366.", "guided-every"],
    [{ scheduleMode: "on_demand", dueUnit: "day", dueDays: 4000 }, "Escribe un plazo entero del 1 al 3650.", "guided-on-demand-due"],
    [{ scheduleMode: "on_demand", dueUnit: "hour", dueHours: 1.5 }, "Escribe un plazo entero del 1 al 8760.", "guided-on-demand-due"],
  ])("fuera de los límites del servidor (%o) lo dice junto al campo", async (change, message, id) => {
    stored(change)
    const control = await refused(message, id)
    expect(control).toHaveFocus()
  })

  it("cada 100 meses sí se guarda, sin pasarse del límite de la regla antigua", async () => {
    stored({ recurrenceEvery: 100 })
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].recurrenceRule.interval).toBe(52)
  })

  it("un error del servidor sobre el día del mes abre «Ajustar detalles»", async () => {
    mockSave.mockResolvedValueOnce({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { dayOfMonth: ["Día fuera de rango."] } })
    stored({})
    await settle()
    save()
    expect(await screen.findByText("Día fuera de rango.")).toBeInTheDocument()
    expect(detailsBlock()).toHaveAttribute("open")
    // Se abre sin animación para poder recibir el foco, y después la recupera.
    expect(detailsBlock()).not.toHaveAttribute("data-no-motion")
    expect(document.getElementById("guided-day-of-month")).toHaveFocus()
  })
})

describe("B1 · la fecha que puso el sistema", () => {
  function proposeDeadline() {
    const view = renderCreator(YEAR_2027)
    chooseDestination("Capacitación")
    choosePeopleGoal()
    return view
  }

  it("se recuerda en el borrador y al reabrir sigue avisada", async () => {
    proposeDeadline().unmount()
    renderCreator(YEAR_2027)
    expect(await screen.findByText(/Pusimos una fecha límite: 31-12-2027\..*al cierre de ese mes/)).toBeInTheDocument()
  })

  it("si vuelve a otra forma sin haberla tocado, la pregunta 3 queda sin contestar", () => {
    proposeDeadline()
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cumplir cada fecha" }))
    expect(screen.queryByText(/Pusimos una fecha límite/)).toBeNull()
    expect(screen.getByRole("radio", { name: "Una fecha límite" })).toHaveAttribute("aria-checked", "false")
  })

  it("si la persona la confirmó eligiendo, ya es suya", () => {
    proposeDeadline()
    chooseSchedule("Se repite")
    chooseSchedule("Una fecha límite")
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cumplir cada fecha" }))
    expect(screen.getByRole("radio", { name: "Una fecha límite" })).toHaveAttribute("aria-checked", "true")
  })
})

describe("B2 · descripción del evento", () => {
  const triggered = (triggerDescription: string): PdtpActivityCreatorInitialValue => ({
    ...COVERAGE_ACTIVITY, scheduleMode: "triggered", recurrenceRule: null, triggerType: "evento_operacional", triggerDescription, dueDays: 5,
    measurement: { indicatorMode: "closed_on_time" },
    scheduleDefinition: { version: 1, kind: "event", triggerConnectorKey: "worker", triggerEventKey: "worker_created", dueValue: 5, dueUnit: "day" },
  })
  const INCIDENT = listCreatorConnectors().find((item) => item.key === "incidents")!.supportedEvents[0]!.label
  function changeEvent() {
    fireEvent.click(document.getElementById("guided-trigger-event")!)
    fireEvent.click(screen.getByRole("option", { name: INCIDENT }))
  }

  it("la que venía del nombre del evento anterior se reemplaza", async () => {
    renderEdit(triggered(WORKER_EVENT))
    changeEvent()
    save()
    expect((await sentUpdate()).triggerDescription).toBe(INCIDENT)
  })

  it("una escrita a mano se conserva", async () => {
    renderEdit(triggered("Cuando llega un conductor de reemplazo"))
    changeEvent()
    save()
    expect((await sentUpdate()).triggerDescription).toBe("Cuando llega un conductor de reemplazo")
  })
})

describe("B5 · cambiar de programa en Administración", () => {
  it("una fecha límite elegida que cae fuera del programa nuevo queda vacía", () => {
    renderCreator({
      mode: "admin_create_and_add", programId: undefined,
      programs: [{ id: "p-27", title: "PDTP 2027", year: 2027, version: 1 }, { id: "p-28", title: "PDTP 2028", year: 2028, version: 1 }],
    })
    chooseSchedule("Una fecha límite")
    expect(screen.getByText(/Hasta el 31-12-2027/)).toBeInTheDocument()
    fireEvent.click(document.getElementById("pdtp-creator-program")!)
    fireEvent.click(screen.getByRole("option", { name: "PDTP 2028 · 2028 · v1" }))
    expect(screen.queryByText(/Hasta el/)).toBeNull()
    expect(screen.getByRole("radio", { name: "Una fecha límite" })).toHaveAttribute("aria-checked", "true")
  })
})

describe("B6 · un recordatorio sin número", () => {
  it("pide el número y no se guarda como «el mismo día»", async () => {
    renderAnswered()
    chooseCatalogActivity()
    const amount = screen.getByLabelText("Cuánto antes o después, recordatorio 1")
    fireEvent.change(amount, { target: { value: "" } })
    await settle()
    save()
    expect(await screen.findByText("Escribe cuánto antes o después.")).toBeInTheDocument()
    expect(amount).toHaveAttribute("aria-invalid", "true")
    expect(amount).toHaveFocus()
    expect(mockSave).not.toHaveBeenCalled()
    fireEvent.change(amount, { target: { value: "2" } })
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].reminderRules).toEqual([{ offsetValue: -2, offsetUnit: "day" }])
  })
})
