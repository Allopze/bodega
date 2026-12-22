// @vitest-environment jsdom
import { useState } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { listCreatorConnectors } from "@/lib/prevention/pdtp/creator-connectors"
import { scheduleChoicePatch } from "@/lib/prevention/pdtp/schedule-choice"
import { ScheduleDetails, ScheduleSection } from "./schedule-section"
import type { ScheduleFields, ScheduleSectionProps } from "./types"

afterEach(cleanup)

const BASE: ScheduleFields = {
  scheduleMode: "scheduled",
  scheduleKind: "recurring",
  scheduleTouched: false,
  oneTimeDate: "",
  startDate: "2027-01-01",
  endDate: "2027-12-31",
  recurrenceEvery: 1,
  recurrenceUnit: "month",
  plannedQuantity: 1,
  dayOfMonth: 1,
  weekdays: [],
  triggerConnectorKey: "",
  triggerEventKey: "",
  triggerDescription: "",
  dueUnit: "day",
  dueDays: 5,
  dueHours: 24,
}

function Harness({ initial = {}, onValue, ...extra }: { initial?: Partial<ScheduleFields>; onValue?: (value: ScheduleFields) => void } & Partial<ScheduleSectionProps>) {
  const [value, setValue] = useState<ScheduleFields>({ ...BASE, ...initial })
  onValue?.(value)
  const props = {
    value,
    onChange: <K extends keyof ScheduleFields>(key: K, next: ScheduleFields[K]) => setValue((current) => ({ ...current, [key]: next })),
    programPeriodStart: "2027-01-01",
    programPeriodEnd: "2027-12-31",
  }
  return (
    <>
      <h3 id="when">¿Para cuándo?</h3>
      <ScheduleSection
        {...props}
        labelledBy="when"
        onChoose={(choice) => setValue((current) => ({ ...current, ...scheduleChoicePatch(choice) }))}
        connectors={listCreatorConnectors()}
        {...extra}
      />
      <ScheduleDetails {...props} errors={extra.errors} />
    </>
  )
}

const radios = () => within(screen.getByRole("radiogroup", { name: "¿Para cuándo?" })).getAllByRole("radio")

function pick(label: RegExp, option: string) {
  fireEvent.click(screen.getByRole("combobox", { name: label }))
  fireEvent.click(screen.getByRole("option", { name: option }))
}

describe("«¿Para cuándo?»", () => {
  it("sin contestar no hay ninguna respuesta elegida ni campos", () => {
    render(<Harness />)
    expect(radios()).toHaveLength(4)
    for (const radio of radios()) expect(radio).toHaveAttribute("aria-checked", "false")
    expect(screen.queryByRole("combobox")).toBeNull()
    expect(screen.getByRole("radio", { name: "Una fecha límite" })).toHaveAccessibleDescription("Se hace una vez, a más tardar ese día.")
  })

  it("el error de la pregunta se muestra y describe al grupo", () => {
    render(<Harness errors={{ choice: "Elige para cuándo." }} />)
    expect(screen.getByRole("radiogroup")).toHaveAccessibleDescription("Elige para cuándo.")
  })

  it("la fecha límite muestra el campo, el aviso y su error enlazado", () => {
    render(
      <Harness
        initial={{ scheduleTouched: true, scheduleKind: "one_time", oneTimeDate: "2027-12-31" }}
        notice="Pusimos una fecha límite: 31-12-2027."
        errors={{ deadline: "Elige la fecha límite." }}
      />,
    )
    const date = screen.getByRole("button", { name: /^Fecha límite: / })
    expect(date).toHaveAttribute("id", "guided-one-time-date")
    expect(date).toHaveAccessibleDescription("Elige la fecha límite.")
    expect(screen.getByRole("status")).toHaveTextContent("Pusimos una fecha límite")
  })

  it("se repite: un intervalo habitual cambia cada cuánto, y «Otro intervalo» deja escribirlo", () => {
    const seen = vi.fn()
    render(<Harness onValue={seen} />)
    fireEvent.click(screen.getByRole("radio", { name: "Se repite" }))
    expect(screen.queryByLabelText("Cada")).toBeNull()

    pick(/¿Cada cuánto\?/, "Cada 3 meses")
    expect(seen.mock.lastCall![0]).toMatchObject({ recurrenceEvery: 3, recurrenceUnit: "month" })

    pick(/¿Cada cuánto\?/, "Otro intervalo")
    fireEvent.change(screen.getByLabelText("Cada"), { target: { value: "2" } })
    expect(seen.mock.lastCall![0]).toMatchObject({ recurrenceEvery: 2, recurrenceUnit: "month" })
  })

  it("semanal pregunta qué días, sin jerga", () => {
    const seen = vi.fn()
    render(<Harness initial={{ scheduleTouched: true, recurrenceUnit: "week" }} onValue={seen} />)
    const days = screen.getByRole("group", { name: "¿Qué días?" })
    fireEvent.click(within(days).getByRole("button", { name: "Jue" }))
    fireEvent.click(within(days).getByRole("button", { name: "Lun" }))
    expect(seen.mock.lastCall![0].weekdays).toEqual([1, 4])
    expect(document.body.textContent).not.toMatch(/ISO|Recurrencia/)
  })

  it("los detalles de «Se repite» traen desde, hasta, día del mes y cantidad", () => {
    render(<Harness initial={{ scheduleTouched: true }} errors={{ range: "Elige desde y hasta cuándo se repite." }} />)
    expect(screen.getByRole("button", { name: /^Se repite desde/ })).toHaveAccessibleDescription("Elige desde y hasta cuándo se repite.")
    expect(screen.getByRole("button", { name: /^Se repite hasta/ })).toBeInTheDocument()
    expect(screen.getByLabelText("Día del mes")).toHaveValue(1)
    expect(screen.getByLabelText("¿Cuántas veces en cada fecha?")).toHaveValue(1)
  })

  it("cuando se necesite pide el plazo para resolverlo, en días u horas", () => {
    const seen = vi.fn()
    render(<Harness onValue={seen} />)
    fireEvent.click(screen.getByRole("radio", { name: "Cuando se necesite" }))
    fireEvent.change(screen.getByLabelText("¿En cuánto tiempo hay que resolverlo?"), { target: { value: "3" } })
    expect(seen.mock.lastCall![0].dueDays).toBe(3)
    pick(/Unidad/, "horas")
    expect(screen.getByLabelText("¿En cuánto tiempo hay que resolverlo?")).toHaveValue(24)
    expect(screen.queryByLabelText("Explica el caso (opcional)")).toBeNull()
  })

  it("cuando ocurra algo: un solo selector, agrupado por módulo, que parte vacío y fija los dos datos", () => {
    const seen = vi.fn()
    render(<Harness onValue={seen} />)
    fireEvent.click(screen.getByRole("radio", { name: "Cuando ocurra algo" }))
    const trigger = screen.getByRole("combobox", { name: /¿Qué tiene que ocurrir\?/ })
    expect(trigger).toHaveTextContent("Elige qué tiene que ocurrir")

    fireEvent.click(trigger)
    const group = screen.getByRole("group", { name: "Habilitación del trabajador" })
    fireEvent.click(within(group).getByRole("option", { name: "Ingreso de trabajador" }))
    expect(seen.mock.lastCall![0]).toMatchObject({ triggerConnectorKey: "worker", triggerEventKey: "worker_created" })
    expect(screen.getByLabelText("Explica el caso (opcional)")).toBeInTheDocument()
  })

  it("no ofrece como disparador un módulo que la persona no puede configurar", () => {
    const connectors = listCreatorConnectors().map((connector) => connector.key === "incidents" ? { ...connector, canConfigure: false } : connector)
    render(<Harness initial={{ scheduleTouched: true, scheduleMode: "triggered" }} connectors={connectors} errors={{ event: "Elige qué tiene que ocurrir." }} />)
    const trigger = screen.getByRole("combobox", { name: /¿Qué tiene que ocurrir\?/ })
    expect(trigger).toHaveAccessibleDescription("Elige qué tiene que ocurrir.")
    fireEvent.click(trigger)
    expect(screen.queryByRole("option", { name: "Incidente registrado" })).toBeNull()
  })

  it("uno ya guardado sin permiso se ve, con la razón", () => {
    const connectors = listCreatorConnectors().map((connector) => connector.key === "incidents" ? { ...connector, canConfigure: false } : connector)
    render(<Harness initial={{ scheduleTouched: true, scheduleMode: "triggered", triggerConnectorKey: "incidents", triggerEventKey: "incident_closed" }} connectors={connectors} />)
    expect(screen.getByRole("combobox", { name: /¿Qué tiene que ocurrir\?/ })).toHaveTextContent("Incidente cerrado")
    expect(screen.getByText(/No tienes permiso para configurar Incidentes/)).toBeInTheDocument()
  })
})
