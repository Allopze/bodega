// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { listCreatorConnectors } from "@/lib/prevention/pdtp/creator-connectors"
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

function chooseCatalogActivity() {
  fireEvent.click(screen.getByRole("button", { name: "Seleccionar actividad" }))
  fireEvent.click(screen.getByRole("option", { name: /Verificar controles preventivos/ }))
}

function chooseDestination(name: string) {
  fireEvent.click(document.getElementById("guided-destination")!)
  fireEvent.click(screen.getByRole("option", { name }))
}

const accreditationRegion = () => within(screen.getByRole("region", { name: "¿Cómo se acredita?" }))
const measurementRegion = () => within(screen.getByRole("region", { name: "¿Cómo se mide?" }))
const save = () => fireEvent.click(screen.getByRole("button", { name: "Guardar actividad" }))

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
    renderCreator({ programWorksites: WORKSITES })
    expect(accreditationRegion().getAllByRole("radio")).toHaveLength(4)
    expect(accreditationRegion().getByRole("radio", { name: "Vincular ahora" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Vincular más adelante" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Usar evento del sistema" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Registrar constancia" })).toBeInTheDocument()
  })

  it("Capacitación no emite eventos propios: vincular o constancia", () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    expect(accreditationRegion().getByRole("radio", { name: "Vincular ahora" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Vincular más adelante" })).toBeInTheDocument()
    expect(accreditationRegion().queryByRole("radio", { name: "Usar evento del sistema" })).toBeNull()
  })

  it("un destino sin instrumentos ofrece evento del sistema y constancia, y parte en constancia", async () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Incidentes")
    expect(accreditationRegion().queryByRole("radio", { name: "Vincular ahora" })).toBeNull()
    expect(accreditationRegion().queryByRole("radio", { name: "Vincular más adelante" })).toBeNull()
    expect(accreditationRegion().getByRole("radio", { name: "Usar evento del sistema" })).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Registrar constancia" })).toHaveAttribute("aria-checked", "true")
  })

  it("un destino que no tiene nada que vincular ni emitir sólo explica que se acredita con constancia", () => {
    const connectors = [{ ...listCreatorConnectors()[0]!, key: "solo", label: "Solo constancia", instrumentKinds: [], supportedEvents: [], completionEvents: [] }]
    renderCreator({ connectors })
    expect(accreditationRegion().queryAllByRole("radio")).toHaveLength(0)
    expect(accreditationRegion().getByText(/En Solo constancia la actividad se acredita con una constancia/)).toBeInTheDocument()
  })

  it("sin faenas cargadas (alta desde Administración) no ofrece «Vincular ahora» pero sí dejarlo para después", () => {
    renderCreator({ mode: "admin_create_and_add", programId: undefined, programs: [{ id: "p-1", title: "PDTP 2027", year: 2027, version: 1 }], canCreateCatalogActivity: false })
    chooseDestination("Capacitación")
    expect(accreditationRegion().queryByRole("radio", { name: "Vincular ahora" })).toBeNull()
    expect(accreditationRegion().getByRole("radio", { name: "Vincular más adelante" })).toHaveAttribute("aria-checked", "true")
  })

  it("sin permiso para configurar el submódulo no se puede guardar con él", () => {
    const connectors = listCreatorConnectors().map((connector) => connector.key === "inspections" ? { ...connector, canConfigure: false } : connector)
    renderCreator({ connectors })
    expect(screen.getByText(/No tienes permiso para configurar Inspecciones/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Guardar actividad" })).toBeDisabled()
    chooseDestination("Capacitación")
    expect(screen.getByRole("button", { name: "Guardar actividad" })).toBeEnabled()
  })
})

describe("qué se envía en «accreditation»", () => {
  it("por defecto deja la vinculación para después: modo instrumento sin vínculo", async () => {
    renderCreator()
    chooseCatalogActivity()
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation).toEqual({ mode: "instrument" })
  })

  it("«Vincular ahora» crea el vínculo junto con la actividad, para todas las faenas", async () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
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
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    expect(screen.getByText(/Alcance: Todas las faenas/)).toBeInTheDocument()
    fireEvent.click(document.getElementById("creator-link-scope")!)
    fireEvent.click(screen.getByRole("option", { name: "Faena Sur" }))
    expect(screen.getByText(/Alcance: Faena Sur/)).toBeInTheDocument()
    expect(screen.getByTestId("instrument-picker")).toHaveAttribute("data-worksite", "ws-2")
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation.initialLink).toEqual({ instrument: COURSE_REF, worksiteId: "ws-2" })
  })

  it("sin alcance global «Todas las faenas» no se ofrece y el vínculo parte en la primera faena", async () => {
    renderCreator({ programWorksites: WORKSITES, canLinkAllWorksites: false })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation.initialLink.worksiteId).toBe("ws-1")
  })

  it("«Vincular ahora» sin elegir el curso pide elegirlo y no guarda", async () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    save()
    expect(await screen.findByText("Elige el curso o cambia a «Vincular más adelante».")).toBeInTheDocument()
    expect(screen.getByText("Revisa los campos marcados.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it("el selector lleva a crear el curso que falta y trae de vuelta al mismo editor", () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    const picker = screen.getByTestId("instrument-picker")
    expect(picker).toHaveAttribute("data-connector", "training")
    expect(picker.getAttribute("data-create-href")).toMatch(/^\/prevencion\/capacitacion\?vista=cursos&nuevo=1&volver=%2F/)
    expect(picker).toHaveAttribute("data-create-label", "Crear curso")
  })

  it("el evento del sistema envía <submódulo>:<evento> y exige elegirlo", async () => {
    renderCreator()
    chooseDestination("Incidentes")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Usar evento del sistema" }))
    save()
    expect(await screen.findByText("Elige el evento que acredita la actividad.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()

    fireEvent.click(document.getElementById("creator-completion-event")!)
    fireEvent.click(screen.getByRole("option", { name: "Incidente cerrado" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation).toEqual({ mode: "native_event", completionEventKey: "incidents:incident_closed" })
  })

  it("la constancia envía el modo manual", async () => {
    renderCreator()
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Registrar constancia" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].accreditation).toEqual({ mode: "manual" })
  })
})

describe("no se borra nada en silencio al cambiar de submódulo", () => {
  it("quita el curso elegido con un aviso cuando el destino nuevo no admite cursos", () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    expect(screen.getByText("Elegido: Conducción segura")).toBeInTheDocument()

    chooseDestination("Inspecciones")
    expect(screen.queryByText("Elegido: Conducción segura")).toBeNull()
    expect(screen.getByText("Quitamos «Conducción segura» porque Inspecciones no admite esa clase de instrumento.")).toBeInTheDocument()
  })

  it("conserva el curso si el destino sigue admitiéndolo y no avisa nada", () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    chooseDestination("Capacitación")
    expect(screen.getByText("Elegido: Conducción segura")).toBeInTheDocument()
    expect(screen.queryByText(/Quitamos/)).toBeNull()
  })

  it("cambiar la actividad del catálogo ya no borra el instrumento elegido", () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    chooseCatalogActivity()
    expect(screen.getByText("Elegido: Conducción segura")).toBeInTheDocument()
  })

  it("avisa cuando el destino nuevo no tiene la opción elegida y baja a la constancia", () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    chooseDestination("Incidentes")
    expect(screen.getByText("«Vincular ahora» no está disponible en Incidentes; quedó «Registrar constancia».")).toBeInTheDocument()
    expect(accreditationRegion().getByRole("radio", { name: "Registrar constancia" })).toHaveAttribute("aria-checked", "true")
  })
})

describe("«¿Cómo se mide?»", () => {
  it("con calendario ofrece cantidad planificada y cobertura; sin él, casos a tiempo y cobertura", () => {
    renderCreator()
    expect(measurementRegion().getByRole("radio", { name: "Cantidad planificada" })).toHaveAttribute("aria-checked", "true")
    expect(measurementRegion().getByRole("radio", { name: "Cobertura de personas" })).toBeInTheDocument()
    expect(measurementRegion().queryByRole("radio", { name: "Casos cerrados a tiempo" })).toBeNull()

    fireEvent.click(screen.getByText("Cuando ocurra un evento"))
    expect(measurementRegion().getByRole("radio", { name: "Casos cerrados a tiempo" })).toHaveAttribute("aria-checked", "true")
    expect(measurementRegion().queryByRole("radio", { name: "Cantidad planificada" })).toBeNull()
  })

  it("ya no fija meta ni unidad a mano: cantidad planificada se envía sin meta", async () => {
    renderCreator()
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
    renderCreator()
    chooseCatalogActivity()
    fireEvent.click(screen.getByText("Cuando ocurra un evento"))
    fireEvent.change(screen.getByLabelText(/Evento que genera la obligación/), { target: { value: "Ingreso de un trabajador nuevo" } })
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].measurement.indicatorMode).toBe("closed_on_time")
  })

  it("cobertura de la dotación: cuenta personas distintas y manda la meta", async () => {
    renderCreator()
    chooseCatalogActivity()
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    expect(screen.getByLabelText(/Meta de cobertura/)).toHaveValue(100)
    fireEvent.change(screen.getByLabelText(/Meta de cobertura/), { target: { value: "90" } })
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
    renderCreator({ capabilities: CAPABILITIES })
    chooseCatalogActivity()
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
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
    renderCreator({ capabilities: [] })
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    fireEvent.click(document.getElementById("creator-population")!)
    fireEvent.click(screen.getByRole("option", { name: "Personas con capacidades" }))
    expect(screen.getByRole("link", { name: "Créalas en Cargos" })).toHaveAttribute("href", "/admin/cargos")
  })

  it("desmarcar «una sola vez» vuelve a sumar ejecuciones", async () => {
    renderCreator()
    chooseCatalogActivity()
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    fireEvent.click(screen.getByLabelText("Contar a cada persona una sola vez en el ciclo"))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    expect(mockSave.mock.calls[0]![0].measurement.coverageCounting).toBe("quantity")
  })

  it("una meta fuera de 1 a 100 no se guarda", async () => {
    renderCreator()
    chooseCatalogActivity()
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    fireEvent.change(screen.getByLabelText(/Meta de cobertura/), { target: { value: "150" } })
    save()
    expect(await screen.findByText("Ingresa una meta entre 1 y 100 %.")).toBeInTheDocument()
    expect(mockSave).not.toHaveBeenCalled()
  })
})

describe("vista previa", () => {
  it("dice cómo se acredita y cómo se mide, sin cifras cuando el padrón no se conoce", () => {
    renderCreator({ capabilities: CAPABILITIES, programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    expect(screen.getByText(/Quedará «Pendiente de vinculación» hasta que se vincule un curso/)).toBeInTheDocument()
    expect(screen.getByText(/En cada faena, se contará una vez a cada trabajador de la dotación que complete el curso que se vincule durante el ciclo\. La meta es el 100 % del grupo\./)).toBeInTheDocument()
    expect(screen.getByText(/Genera 12 obligaciones/)).toBeInTheDocument()
  })

  it("con el padrón conocido de la faena dice cuántas personas exige la meta", () => {
    renderCreator({
      programWorksites: [WORKSITES[0]!],
      populationHints: { dotacion: { "ws-1": 20 } },
    })
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    fireEvent.change(screen.getByLabelText(/Meta de cobertura/), { target: { value: "90" } })
    expect(screen.getByText(/En esta faena, se contará una vez a cada trabajador de la dotación.*La meta requiere 18 de 20\./)).toBeInTheDocument()
  })

  it("el vínculo con un curso lo nombra en la vista previa", () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    expect(screen.getByText(/Se acreditará con «Conducción segura» \(curso\) al cerrar una sesión o capacitación del curso\. Vale para todas las faenas del programa\./)).toBeInTheDocument()
  })
})

describe("borrador local", () => {
  it("conserva y restaura la forma de acreditar y de medir al volver de otro submódulo", async () => {
    const first = renderCreator({ programWorksites: WORKSITES, capabilities: CAPABILITIES })
    chooseDestination("Capacitación")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    fireEvent.change(screen.getByLabelText(/Meta de cobertura/), { target: { value: "80" } })
    first.unmount()

    renderCreator({ programWorksites: WORKSITES, capabilities: CAPABILITIES })
    await waitFor(() => expect(accreditationRegion().getByRole("radio", { name: "Vincular ahora" })).toHaveAttribute("aria-checked", "true"))
    expect(screen.getByText("Elegido: Conducción segura")).toBeInTheDocument()
    expect(measurementRegion().getByRole("radio", { name: "Cobertura de personas" })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByLabelText(/Meta de cobertura/)).toHaveValue(80)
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
    await waitFor(() => expect(measurementRegion().getByRole("radio", { name: "Casos cerrados a tiempo" })).toHaveAttribute("aria-checked", "true"))
    expect(accreditationRegion().getByRole("radio", { name: "Vincular más adelante" })).toHaveAttribute("aria-checked", "true")
  })

  it("al guardar se limpia el borrador y el formulario vuelve a su estado inicial", async () => {
    renderCreator()
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Registrar constancia" }))
    save()
    await waitFor(() => expect(mockSave).toHaveBeenCalled())
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
    const stored = JSON.parse(window.localStorage.getItem("pdtp-builder:program-2027:activity-draft:annual_add") ?? "{}")
    expect(stored.accreditationChoice).toBe("link_later")
    expect(stored.catalogActivityId).toBe("")
    expect(accreditationRegion().getByRole("radio", { name: "Vincular más adelante" })).toHaveAttribute("aria-checked", "true")
  })
})

describe("al guardar", () => {
  it("si el formulario está en un diálogo avisa con un toast y cierra; si se queda, el botón confirma", async () => {
    const onSaved = vi.fn()
    renderCreator({ onSaved })
    chooseCatalogActivity()
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(mockToastSuccess).toHaveBeenCalledWith("Actividad creada e incorporada al programa.")
  })

  it("muestra el error del servidor sin perder lo escrito", async () => {
    mockSave.mockResolvedValueOnce({ ok: false, message: "El código ya existe" })
    renderCreator()
    chooseCatalogActivity()
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    fireEvent.change(screen.getByLabelText(/Meta de cobertura/), { target: { value: "70" } })
    save()
    expect(await screen.findByText("El código ya existe")).toBeInTheDocument()
    expect(screen.getByLabelText(/Meta de cobertura/)).toHaveValue(70)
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
  it("«Vincular ahora» sin curso marca el botón del selector y lleva el foco ahí", async () => {
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    const trigger = screen.getByRole("button", { name: "Elegir curso" })
    expect(trigger).not.toHaveAttribute("aria-invalid")

    await settle()
    save()
    await screen.findByText("Elige el curso o cambia a «Vincular más adelante».")
    expect(trigger).toHaveAttribute("aria-invalid", "true")
    expect(describingError(trigger)).toHaveTextContent("Elige el curso o cambia a «Vincular más adelante».")
    expect(trigger).toHaveFocus()
    expect(mockSave).not.toHaveBeenCalled()

    // Al elegirlo, el error y la marca se retiran.
    fireEvent.click(trigger)
    expect(screen.queryByText("Elige el curso o cambia a «Vincular más adelante».")).toBeNull()
    expect(screen.getByRole("button", { name: "Elegir curso" })).not.toHaveAttribute("aria-invalid")
  })

  it("una meta de cobertura vacía marca el campo, enlaza el mensaje y lleva el foco", async () => {
    renderCreator()
    chooseCatalogActivity()
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    const meta = screen.getByLabelText(/Meta de cobertura/)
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
    renderCreator({ capabilities: CAPABILITIES })
    chooseCatalogActivity()
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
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
    renderCreator({ programWorksites: WORKSITES, capabilities: CAPABILITIES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    fireEvent.change(screen.getByLabelText(/Meta de cobertura/), { target: { value: "0" } })

    await settle()
    save()
    await screen.findByText("Ingresa una meta entre 1 y 100 %.")
    expect(screen.getByRole("button", { name: "Elegir curso" })).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByLabelText(/Meta de cobertura/)).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("button", { name: "Elegir curso" })).toHaveFocus()
  })

  it("el evento del sistema sin elegir marca su selector", async () => {
    renderCreator()
    chooseDestination("Incidentes")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Usar evento del sistema" }))

    await settle()
    save()
    await screen.findByText("Elige el evento que acredita la actividad.")
    const trigger = document.getElementById("creator-completion-event")!
    expect(trigger).toHaveAttribute("aria-invalid", "true")
    expect(describingError(trigger)).toHaveTextContent("Elige el evento que acredita la actividad.")
    expect(trigger).toHaveFocus()
  })

  it("un respaldo obligatorio sin ningún mecanismo abre «Más opciones» y lleva el foco a la primera casilla", async () => {
    renderCreator()
    chooseCatalogActivity()
    const details = screen.getByText("Más opciones", { selector: "summary" }).closest("details")!
    expect(details).not.toHaveAttribute("open")
    fireEvent.click(screen.getByLabelText("Archivo"))
    fireEvent.click(screen.getByLabelText("Registro del submódulo"))

    await settle()
    save()
    await screen.findByText("Selecciona al menos un mecanismo de evidencia.")
    expect(details).toHaveAttribute("open")
    const archivo = screen.getByLabelText("Archivo")
    expect(archivo).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByLabelText("Registro del submódulo")).toHaveAttribute("aria-invalid", "true")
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
    renderCreator()
    chooseCatalogActivity()
    fireEvent.click(measurementRegion().getByRole("radio", { name: "Cobertura de personas" }))
    await settle()
    save()

    await screen.findByText("Elige de dónde sale la población que se mide.")
    const population = document.getElementById("creator-population")!
    const meta = screen.getByLabelText(/Meta de cobertura/)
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
    renderCreator({ programWorksites: WORKSITES })
    chooseDestination("Capacitación")
    chooseCatalogActivity()
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Vincular ahora" }))
    fireEvent.click(screen.getByRole("button", { name: "Elegir curso" }))
    await settle()
    save()

    await screen.findByText("Ese instrumento no corresponde a «Capacitación».")
    const trigger = screen.getByRole("button", { name: "Elegir curso" })
    expect(trigger).toHaveAttribute("aria-invalid", "true")
    expect(describingError(trigger)).toHaveTextContent("Ese instrumento no corresponde a «Capacitación».")
    expect(trigger).toHaveFocus()
  })

  it("un error del servidor sobre las casillas de respaldo abre «Más opciones»", async () => {
    mockSave.mockResolvedValueOnce({
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: { notes: ["Las notas son demasiado largas."] },
    })
    renderCreator()
    chooseCatalogActivity()
    const details = screen.getByText("Más opciones", { selector: "summary" }).closest("details")!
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
    expect(measurementRegion().getByRole("radio", { name: "Cobertura de personas" })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByLabelText(/Meta de cobertura/)).toHaveValue(85)
    expect(screen.getByRole("button", { name: "Conduce vehículos" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "Opera equipos" })).toHaveAttribute("aria-pressed", "false")
    expect(accreditationRegion().getByRole("radio", { name: "Con un instrumento del submódulo" })).toHaveAttribute("aria-checked", "true")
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
    // El vínculo histórico de la configuración no se borra al configurar.
    expect(payload.executionConfig.accreditationBindingId).toBe("binding-historico")
    // Los dos responsables guardados se conservan.
    expect(payload.responsibleSlugs).toEqual(["prevencionista", "jefatura"])
    expect(payload.responsibleDisplay).toBe("Equipo de Prevención, Jefatura de terreno")
    expect(screen.queryByText("Qué cambiará al guardar")).toBeNull()
  })

  it("si cambia la meta, manda la medición completa y dice qué cambiará", async () => {
    renderEdit()
    fireEvent.change(screen.getByLabelText(/Meta de cobertura/), { target: { value: "95" } })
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
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Registrar constancia" }))
    expect(screen.getByText(/Cómo se acredita:/)).toBeInTheDocument()
    expect(screen.getByText("Los instrumentos ya vinculados se conservan y siguen acreditando mientras no los desvincules.")).toBeInTheDocument()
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

    fireEvent.change(screen.getByLabelText(/Meta de cobertura/), { target: { value: "90" } })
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
    expect(screen.getByText(/Los instrumentos vinculados hoy son de Capacitación: desvincúlalos antes de guardar el cambio\./)).toBeInTheDocument()
    expect(screen.getByTestId("links-panel")).toHaveAttribute("data-connector", "training")
  })

  it("una actividad que no se acredita con instrumentos espera a guardar el cambio de submódulo para vincular", () => {
    renderEdit({
      ...COVERAGE_ACTIVITY,
      executionConfig: { ...COVERAGE_ACTIVITY.executionConfig!, accreditationMode: "manual", accreditationBindingId: null },
    })
    chooseDestination("Inspecciones")
    fireEvent.click(accreditationRegion().getByRole("radio", { name: "Con un instrumento del submódulo" }))
    expect(screen.queryByTestId("links-panel")).toBeNull()
    expect(screen.getByText(/Guarda la actividad para vincular sus instrumentos/)).toBeInTheDocument()
  })

  it("no guarda borrador local al editar", () => {
    renderEdit()
    fireEvent.change(screen.getByLabelText(/Meta de cobertura/), { target: { value: "70" } })
    expect(window.localStorage.length).toBe(0)
  })

  it("«Vincular» desde la tabla lleva la vista a «¿Cómo se acredita?»", () => {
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
    expect(mockToastSuccess).toHaveBeenCalledWith("Actividad actualizada.")
  })
})

describe("origen de la actividad al planificar el programa", () => {
  it("con permiso de catálogo, el editor ofrece escribir una actividad nueva y parte reutilizando el catálogo", () => {
    renderCreator({ canCreateCatalogActivity: true })
    expect(screen.getByRole("button", { name: "Usar existente" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Crear nueva" }))
    expect(screen.getByLabelText(/Código de catálogo/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Guía de ejecución/)).toBeInTheDocument()
  })

  it("sin ese permiso, sólo se elige una actividad del catálogo", () => {
    renderCreator({ canCreateCatalogActivity: false })
    expect(screen.queryByRole("button", { name: "Crear nueva" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Seleccionar actividad" })).toBeInTheDocument()
  })
})
