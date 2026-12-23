// @vitest-environment jsdom
import { useState } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { emptyMeasurementDraft, type MeasurementDraft } from "@/lib/prevention/pdtp/accreditation-preview"
import { MeasurementDetails, MeasurementSection } from "./measurement-section"
import type { MeasurementSectionProps } from "./types"

afterEach(cleanup)

function Harness({ initial = {}, ...extra }: { initial?: Partial<MeasurementDraft> } & Partial<MeasurementSectionProps>) {
  const [value, setValue] = useState<MeasurementDraft>({ ...emptyMeasurementDraft("scheduled"), ...initial })
  const onChange = (patch: Partial<MeasurementDraft>) => setValue((current) => ({ ...current, ...patch }))
  return (
    <>
      <MeasurementSection
        editing={false}
        scheduleMode="scheduled"
        value={value}
        onChange={onChange}
        capabilities={[{ code: "drives_vehicle", name: "Conduce vehículos" }]}
        savedSubjectSource={null}
        savedMode={null}
        errors={{}}
        repeats={false}
        onUseDeadline={vi.fn()}
        {...extra}
      />
      <MeasurementDetails value={value} onChange={onChange} />
    </>
  )
}

const group = () => screen.getByRole("radiogroup", { name: "¿Qué se exige?" })

describe("«¿Qué se exige?»", () => {
  it("cada opción trae su explicación a la vista", () => {
    render(<Harness />)
    expect(within(group()).getByRole("radio", { name: "Cumplir cada fecha" })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByText("Cada fecha debe quedar hecha.")).not.toHaveClass("sr-only")
    expect(screen.getByText("Por ejemplo, el 90 % de quienes conducen.")).not.toHaveClass("sr-only")
  })

  it("una meta de personas pregunta qué personas y el porcentaje; contar una vez va en los detalles", () => {
    render(<Harness />)
    expect(screen.queryByRole("checkbox")).toBeNull()
    fireEvent.click(within(group()).getByRole("radio", { name: "Llegar a un % de personas" }))
    expect(screen.getByRole("combobox", { name: /¿Qué personas\?/ })).toBeInTheDocument()
    // Ni el grupo ni la meta vienen puestos.
    expect(screen.getByLabelText(/Meta \(%\)/)).toHaveValue(null)
    fireEvent.click(screen.getByRole("combobox", { name: /¿Qué personas\?/ }))
    fireEvent.click(screen.getByRole("option", { name: "Dotación de la faena" }))
    const once = screen.getByRole("checkbox", { name: "Contar a cada persona una sola vez en el ciclo" })
    expect(once).toBeChecked()
    fireEvent.click(once)
    expect(once).not.toBeChecked()
  })

  it("si la meta se repite, avisa y ofrece usar una sola fecha límite", () => {
    const onUseDeadline = vi.fn()
    render(<Harness initial={{ mode: "coverage", targetPercent: "90" }} repeats onUseDeadline={onUseDeadline} />)
    expect(screen.getByText(/Cada fecha exigirá el 90 % completo/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Usar una sola fecha límite" }))
    expect(onUseDeadline).toHaveBeenCalledOnce()
  })

  it("sin meta de personas no hay aviso aunque se repita", () => {
    render(<Harness repeats />)
    expect(screen.queryByRole("button", { name: "Usar una sola fecha límite" })).toBeNull()
  })

  it("los errores quedan enlazados a su campo", () => {
    render(<Harness initial={{ mode: "coverage", subjectSource: "trabajadores_capacidad" }} errors={{ target: "Ingresa una meta entre 1 y 100 %.", capabilities: "Elige al menos una capacidad." }} />)
    expect(screen.getByLabelText(/Meta \(%\)/)).toHaveAccessibleDescription(/Ingresa una meta entre 1 y 100 %\./)
    expect(screen.getByRole("group", { name: /Capacidades/ })).toHaveAccessibleDescription(/Elige al menos una capacidad\./)
  })

  it("al editar, una forma de medir anterior se conserva sin marcar ninguna", () => {
    render(<Harness editing initial={{ mode: "legacy", legacyMode: "completed_count" }} savedMode="completed_count" />)
    expect(screen.getByText(/«Cantidad ejecutada»/)).toBeInTheDocument()
    for (const radio of within(group()).getAllByRole("radio")) expect(radio).toHaveAttribute("aria-checked", "false")
  })

  it("al editar, la población guardada se sigue mostrando y no se puede «contar una vez» lo que no son personas", () => {
    render(<Harness editing initial={{ mode: "coverage", subjectSource: "extintores" }} savedSubjectSource="extintores" />)
    expect(screen.getByRole("combobox", { name: /¿Qué personas\?/ })).toHaveTextContent("Extintores de la faena")
    expect(screen.queryByRole("checkbox")).toBeNull()
  })
})
