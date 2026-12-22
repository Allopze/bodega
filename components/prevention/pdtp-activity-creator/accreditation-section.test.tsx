// @vitest-environment jsdom
import { useState } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { accreditationChoiceOptions } from "@/lib/prevention/pdtp/accreditation-preview"
import { listCreatorConnectors } from "@/lib/prevention/pdtp/creator-connectors"
import { AccreditationDetails, AccreditationSection } from "./accreditation-section"
import type { AccreditationSectionProps, AccreditationValue } from "./types"

vi.mock("@/components/prevention/pdtp-links/instrument-picker", () => ({
  PdtpInstrumentPicker: (props: { id?: string }) => <button type="button" id={props.id}>Elegir</button>,
}))
vi.mock("@/components/prevention/pdtp-links/activity-links-panel", () => ({
  PdtpActivityLinksPanel: (props: { activityId: string }) => <div data-testid="links-panel">{props.activityId}</div>,
}))

afterEach(cleanup)

const connector = (key: string) => listCreatorConnectors().find((item) => item.key === key)!
const WORKSITES = [{ id: "ws-1", name: "Faena Norte" }, { id: "ws-2", name: "Faena Sur" }]

function Harness({ destination = "training", initial = {}, editing = false, ...extra }: { destination?: string; initial?: Partial<AccreditationValue> } & Partial<AccreditationSectionProps>) {
  const [value, setValue] = useState<AccreditationValue>({ choice: "link_later", eventKey: "", instrument: null, linkScope: "", ...initial })
  const onChange = (patch: Partial<AccreditationValue>) => setValue((current) => ({ ...current, ...patch }))
  const target = connector(destination)
  return (
    <>
      <AccreditationSection
        editing={editing}
        connector={target}
        options={accreditationChoiceOptions(target, { editing, canLinkNow: true })}
        value={value}
        onChange={onChange}
        worksites={WORKSITES}
        canLinkAllWorksites
        notices={[]}
        errors={{}}
        returnTo={null}
        onLinksChanged={vi.fn()}
        {...extra}
      />
      <AccreditationDetails value={value} onChange={onChange} worksites={WORKSITES} canLinkAllWorksites={extra.canLinkAllWorksites ?? true} />
    </>
  )
}

describe("¿Ya existe lo que demuestra la actividad?", () => {
  it("pregunta por lo que corresponde al destino", () => {
    render(<Harness />)
    expect(screen.getByRole("region", { name: "¿Ya existe el curso?" })).toBeInTheDocument()
    cleanup()
    render(<Harness destination="inspections" />)
    expect(screen.getByRole("radiogroup", { name: "¿Ya existe la plantilla de inspección?" })).toBeInTheDocument()
  })

  it("un destino sin nada que elegir pregunta cómo queda registrado", () => {
    render(<Harness destination="incidents" initial={{ choice: "manual" }} />)
    const options = screen.getByRole("radiogroup", { name: "¿Cómo queda registrado?" })
    expect(within(options).getByRole("radio", { name: "Se marca sola cuando ocurre" })).toBeInTheDocument()
    expect(within(options).getByRole("radio", { name: "Alguien deja constancia" })).toHaveAttribute("aria-checked", "true")
  })

  it("con una sola salida lo dice sin pedir que elija", () => {
    render(<Harness destination="campaigns" initial={{ choice: "manual" }} />)
    expect(screen.queryByRole("radio")).toBeNull()
    expect(screen.getByText(/no hay nada que elegir/)).toBeInTheDocument()
  })

  it("elegirlo ahora muestra el selector con su error enlazado y el alcance por faena en los detalles", () => {
    render(<Harness errors={{ instrument: "Elige el curso." }} />)
    expect(screen.queryByRole("combobox", { name: "¿En qué faenas vale?" })).toBeNull()
    fireEvent.click(screen.getByRole("radio", { name: "Sí, elegirlo ahora" }))
    const picker = screen.getByRole("button", { name: "Elegir" })
    expect(picker).toHaveAttribute("aria-invalid", "true")
    expect(picker).toHaveAccessibleDescription(/Elige el curso\./)
    expect(screen.getByRole("combobox", { name: "¿En qué faenas vale?" })).toHaveTextContent("Todas las faenas")
    expect(document.querySelector("details")).toBeNull()
  })

  it("lo que ocurre solo se elige en una lista con su error", () => {
    render(<Harness destination="incidents" initial={{ choice: "native_event" }} errors={{ event: "Elige qué tiene que ocurrir para darla por cumplida." }} />)
    const select = screen.getByRole("combobox", { name: /¿Qué la marca como cumplida\?/ })
    expect(select).toHaveAttribute("id", "creator-completion-event")
    expect(select).toHaveAccessibleDescription(/Elige qué tiene que ocurrir/)
    fireEvent.click(select)
    fireEvent.click(screen.getByRole("option", { name: "Incidente cerrado" }))
    expect(select).toHaveTextContent("Incidente cerrado")
  })

  it("muestra los avisos de lo que se quitó", () => {
    render(<Harness notices={["Quitamos «Conducción segura» porque en Incidentes no hay nada que elegir."]} />)
    expect(screen.getByRole("status")).toHaveTextContent("Quitamos «Conducción segura»")
  })

  it("al editar sigue el panel de lo ya elegido y avisa si cambia el destino", () => {
    render(<Harness editing destination="inspections" initial={{ choice: "instrument" }} activityId="act-1" savedConnector={connector("training")} savedWasInstrument />)
    expect(screen.getByRole("region", { name: "¿Cómo queda registrado?" })).toBeInTheDocument()
    expect(screen.getByTestId("links-panel")).toHaveTextContent("act-1")
    expect(screen.getByText(/usa «Desvincular» antes de guardar/)).toBeInTheDocument()
  })
})
