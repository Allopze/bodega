// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const recordElection = vi.hoisted(() => vi.fn())
vi.mock("../actions", () => ({
  recordCommitteeElectionAction: recordElection,
  recordCommitteeDtRegistrationAction: vi.fn(),
}))
// Los controles de Radix (calendario, select, subida de archivo) no son lo que se prueba acá: la
// lógica del asistente. Se reemplazan por controles nativos que entregan el mismo valor.
vi.mock("@/components/ui/date-picker", () => ({
  DatePicker: ({ id, value, onChange }: { id?: string; value?: string; onChange?: (iso: string) => void }) => (
    <input id={id} value={value ?? ""} onChange={(event) => onChange?.(event.target.value)} />
  ),
}))
vi.mock("@/components/ui/option-select", () => ({
  OptionSelect: ({ id, value, onValueChange, options }: { id?: string; value?: string; onValueChange?: (value: string) => void; options: Array<{ value: string; label: string }> }) => (
    <select id={id} value={value ?? ""} onChange={(event) => onValueChange?.(event.target.value)}>
      <option value="" />
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  ),
}))
vi.mock("@/components/prevention/evidence-field", () => ({
  EvidenceField: ({ label, onChange }: { label: string; onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange("storage/cphs-evidence/acta-1.pdf")}>{label}</button>
  ),
}))

import { CommitteeElectionSection } from "./committee-election"

beforeEach(() => { recordElection.mockReset() })
afterEach(cleanup)

const workers = [{ id: "w-1", name: "Pérez, Ana", position: null }]

function openWizard() {
  render(<CommitteeElectionSection committeeId="c-1" elections={[]} legacyDtRegisteredOn={null} legacyDtReference={null} eligibleWorkers={workers} canManage active />)
  fireEvent.click(screen.getByRole("button", { name: "Registrar elección" }))
  return screen.getByRole("dialog", { name: "Registrar elección" })
}
const setValue = (element: HTMLElement | null, value: string) => fireEvent.change(element as HTMLElement, { target: { value } })
const next = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Siguiente" }))

describe("asistente de la elección: la convocatoria es opcional", () => {
  it("sin fecha de convocatoria el primer paso deja avanzar y no la marca como obligatoria", () => {
    const dialog = openWizard()
    expect(within(dialog).getByText("Convocada el").parentElement).not.toHaveTextContent("*")
    expect(within(dialog).getByRole("button", { name: "Siguiente" })).toBeDisabled()

    setValue(document.getElementById("cphs-election-date"), "2026-03-02")
    expect(within(dialog).getByRole("button", { name: "Siguiente" })).toBeEnabled()
    next(dialog)
    expect(within(dialog).getByText(/Paso 2 de 4/)).toBeInTheDocument()
  })

  it("con fecha de convocatoria sigue exigiendo los 15 días de anticipación", () => {
    const dialog = openWizard()
    setValue(document.getElementById("cphs-election-date"), "2026-03-02")
    setValue(document.getElementById("cphs-election-convened"), "2026-02-25")
    expect(within(dialog).getByText(/Debe ser al menos 15 días antes de la elección/)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Siguiente" })).toBeDisabled()

    setValue(document.getElementById("cphs-election-convened"), "2026-02-10")
    expect(within(dialog).queryByText(/Debe ser al menos 15 días/)).toBeNull()
    expect(within(dialog).getByRole("button", { name: "Siguiente" })).toBeEnabled()
  })

  it("al registrar sin convocatoria envía convenedOn nulo (el servicio sólo acepta fecha ISO o nulo)", async () => {
    recordElection.mockResolvedValue({ ok: true })
    const dialog = openWizard()
    setValue(document.getElementById("cphs-election-date"), "2026-03-02")
    next(dialog)

    fireEvent.click(within(dialog).getByRole("button", { name: "Acta de la elección" }))
    setValue(document.getElementById("cphs-election-eligible"), "30")
    setValue(document.getElementById("cphs-election-votes"), "25")
    setValue(dialog.querySelector('select[id^="cphs-election-person-"]'), "w-1")
    setValue(dialog.querySelector('input[id^="cphs-election-count-"]'), "12")
    next(dialog)
    next(dialog) // designación patronal: se puede completar después
    expect(within(dialog).getByText(/sin fecha de convocatoria/)).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole("button", { name: "Registrar elección" }))
    await waitFor(() => expect(recordElection).toHaveBeenCalledTimes(1))
    expect(recordElection.mock.calls[0]![0]).toMatchObject({
      committeeId: "c-1", heldOn: "2026-03-02", convenedOn: null, minutesPath: "storage/cphs-evidence/acta-1.pdf",
      eligibleVoters: 30, votesCast: 25, results: [{ workerId: "w-1", votes: 12, seat: "titular" }],
    })
  })
})
