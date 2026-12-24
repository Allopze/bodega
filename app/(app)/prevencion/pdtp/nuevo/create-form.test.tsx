// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { PdtpCreateProgramForm } from "./create-form"

vi.mock("../actions", () => ({
  createPdtpProgramAction: vi.fn(async () => ({ ok: false, message: "" })),
}))

vi.mock("@/components/ui/submit-button", () => ({
  SubmitButton: ({ label, disabled }: { label: string; disabled?: boolean }) => (
    <button type="submit" disabled={disabled}>{label}</button>
  ),
}))

afterEach(() => cleanup())

const BASE = {
  version: 1,
  activityCount: 87,
  contentDigest: "sha256:base-2026",
}

const CANDIDATE_2026 = { year: 2026, programId: "pdtp-2026-v2", version: 2, status: "active", isCurrent: true, activityCount: 85, worksites: 3 }
const DRAFT_2026 = { year: 2026, programId: "pdtp-2026-v1", version: 1, status: "draft", isCurrent: false, activityCount: 82, worksites: 0 }

function hiddenValue(form: HTMLElement, name: string) {
  return (form.querySelector(`input[type="hidden"][name="${name}"]`) as HTMLInputElement | null)?.value
}

describe("PdtpCreateProgramForm", () => {
  it("preselecciona copiar la versión vigente del año anterior y envía el origen (PREV-C03.1)", () => {
    const { container } = render(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[CANDIDATE_2026]} baseRevision={BASE} />)

    expect(screen.getByLabelText("Año del programa")).toHaveValue(2027)
    const copy = screen.getByRole("radio", { name: /Copiar el programa 2026 \(v2\)/ })
    expect(copy).toHaveAttribute("aria-checked", "true")
    expect(screen.getByRole("radio", { name: /Base preventiva 2026/ })).toHaveAttribute("aria-checked", "false")
    expect(hiddenValue(container, "origin")).toBe("previous_program")
    expect(hiddenValue(container, "sourceProgramId")).toBe("pdtp-2026-v2")
    expect(screen.getByRole("button", { name: "Crear programa anual" })).toBeEnabled()
  })
  it("permite elegir la Base preventiva 2026 en vez de la copia", () => {
    const { container } = render(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[CANDIDATE_2026]} baseRevision={BASE} />)
    fireEvent.click(screen.getByRole("radio", { name: /Base preventiva 2026/ }))
    expect(hiddenValue(container, "origin")).toBe("base")
    expect(hiddenValue(container, "sourceProgramId")).toBe("")
  })
  it("sin programa anterior, ofrece solo la Base", () => {
    const { container } = render(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[]} baseRevision={BASE} />)
    expect(screen.queryByRole("radio", { name: /Copiar el programa/ })).toBeNull()
    expect(screen.getByRole("radio", { name: /Base preventiva 2026/ })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByText(/Revisión 1 · 87 actividades/)).toBeDefined()
    expect(hiddenValue(container, "origin")).toBe("base")
  })
  it("el candidato se recalcula al cambiar el año: solo sirven años anteriores", () => {
    render(<PdtpCreateProgramForm
      suggestedYear={2027}
      existingPrograms={[]}
      copyCandidates={[CANDIDATE_2026, { year: 2025, programId: "pdtp-2025-v1", version: 1, status: "closed", isCurrent: true, activityCount: 80, worksites: 3 }]}
      baseRevision={BASE}
    />)
    fireEvent.change(screen.getByLabelText("Año del programa"), { target: { value: "2026" } })
    expect(screen.getByRole("radio", { name: /Copiar el programa 2025 \(v1\)/ })).toHaveAttribute("aria-checked", "true")
  })
  it("sin versión vigente anterior preselecciona el borrador del año anterior y avisa que nunca se activó", () => {
    const { container } = render(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[DRAFT_2026]} baseRevision={BASE} />)
    expect(screen.getByRole("radio", { name: /Copiar el programa 2026 \(v1\), en borrador/ })).toHaveAttribute("aria-checked", "true")
    expect(hiddenValue(container, "origin")).toBe("previous_program")
    expect(hiddenValue(container, "sourceProgramId")).toBe("pdtp-2026-v1")
    expect(screen.getByRole("status")).toHaveTextContent("El programa 2026 nunca se activó")
    expect(screen.getByRole("status")).toHaveTextContent("Lo que se cambie después en 2026 no pasa al 2027.")

    fireEvent.click(screen.getByRole("radio", { name: /Base preventiva 2026/ }))
    expect(hiddenValue(container, "origin")).toBe("base")
    expect(screen.queryByText("El programa 2026 nunca se activó")).toBeNull()
  })
  it("con una versión vigente más antigua y un borrador más reciente ofrece las dos y recomienda la vigente (D20)", () => {
    const { container } = render(<PdtpCreateProgramForm
      suggestedYear={2028}
      existingPrograms={[]}
      copyCandidates={[{ ...DRAFT_2026, year: 2027, programId: "pdtp-2027-v1" }, CANDIDATE_2026]}
      baseRevision={BASE}
    />)
    expect(screen.getByRole("radio", { name: /Copiar el programa 2026 \(v2\)/ })).toHaveAttribute("aria-checked", "true")
    expect(hiddenValue(container, "sourceProgramId")).toBe("pdtp-2026-v2")
    fireEvent.click(screen.getByRole("radio", { name: /Copiar el programa 2027 \(v1\), en borrador/ }))
    expect(hiddenValue(container, "sourceProgramId")).toBe("pdtp-2027-v1")
  })
  it("un borrador más antiguo que la versión vigente no se ofrece", () => {
    render(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[CANDIDATE_2026, { ...DRAFT_2026, year: 2025, programId: "pdtp-2025-v1" }]} baseRevision={BASE} />)
    expect(screen.queryByRole("radio", { name: /en borrador/ })).toBeNull()
  })
  it("si el año tiene un borrador ofrece continuarlo, nombra los demás sin activar y no ofrece crear encima", () => {
    const draft = (year: number, status = "draft") => ({ year, id: `pdtp-${year}-v1`, version: 1, status, creationMode: "base_2026", activatedAt: null })
    render(<PdtpCreateProgramForm
      suggestedYear={2026}
      currentYear={2026}
      existingPrograms={[draft(2028, "in_review"), draft(2027), draft(2026)]}
      copyCandidates={[DRAFT_2026]}
      baseRevision={BASE}
      currentMiper={[{ worksiteId: "ws-1", worksiteName: "Faena Uno", matrixId: null, matrixLabel: "Sin MIPER vigente", validFrom: null }]}
    />)
    expect(screen.getByText("El programa 2026 ya existe y aún no se activa")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Continuar el borrador 2026" })).toHaveAttribute("href", "/prevencion/pdtp/pdtp-2026-v1/editar")
    expect(screen.getByRole("link", { name: "Continuar el borrador 2027" })).toHaveAttribute("href", "/prevencion/pdtp/pdtp-2027-v1/editar")
    expect(screen.getByRole("link", { name: "Abrir el programa 2028 (v1)" })).toHaveAttribute("href", "/prevencion/pdtp/pdtp-2028-v1")
    expect(screen.getByRole("button", { name: "Crear el programa 2029" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Crear programa anual" })).toBeNull()
    expect(screen.queryByRole("region", { name: "MIPER vigente de cada faena" })).toBeNull()
  })
  it("si el año ya existe, lo dice, enlaza al existente y no ofrece crear otro", () => {
    render(<PdtpCreateProgramForm
      suggestedYear={2026}
      existingPrograms={[{ year: 2026, id: "pdtp-2026-v2", creationMode: "base_2026", status: "active", version: 2, activatedAt: "2026-01-05T12:00:00.000Z" }]}
      copyCandidates={[]}
      baseRevision={BASE}
    />)
    expect(screen.getByText(/El programa 2026 ya está vigente/)).toBeDefined()
    expect(screen.getByText(/creado desde la Base preventiva 2026/)).toBeDefined()
    expect(screen.getByRole("link", { name: "Abrir el programa 2026" })).toHaveAttribute("href", "/prevencion/pdtp/pdtp-2026-v2")
    expect(screen.queryByRole("button", { name: "Crear programa anual" })).toBeNull()
  })
  it("bloquea la creación si no hay programa anterior ni Base instalada", () => {
    render(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[]} baseRevision={null} />)
    expect(screen.getByRole("alert")).toHaveTextContent("No hay desde dónde crear el programa 2027")
    expect(screen.getByRole("button", { name: "Crear programa anual" })).toBeDisabled()
  })

  it("PRG-16: muestra la MIPER vigente de cada faena o avisa que no la tiene, con enlace para crearla", () => {
    render(<PdtpCreateProgramForm
      suggestedYear={2027}
      existingPrograms={[]}
      copyCandidates={[CANDIDATE_2026]}
      baseRevision={BASE}
      currentMiper={[
        { worksiteId: "ws-1", worksiteName: "Faena Uno", matrixId: "m1", matrixLabel: "MIPER 2026 v2", validFrom: "2026-11-30" },
        { worksiteId: "ws-2", worksiteName: "Faena Dos", matrixId: null, matrixLabel: "Sin MIPER vigente", validFrom: null },
      ]}
    />)

    const region = screen.getByRole("region", { name: "MIPER vigente de cada faena" })
    expect(region).toHaveTextContent("Faena Uno")
    expect(region).toHaveTextContent("MIPER 2026 v2 · vigente desde 30-11-2026")
    expect(region).toHaveTextContent("Faena Dos")
    expect(region).toHaveTextContent("Sin MIPER vigente")
    expect(region).toHaveTextContent("Puedes crear el borrador aunque falten MIPER.")
    expect(screen.getByRole("button", { name: "Crear programa anual" })).toBeEnabled()
    expect(screen.getByRole("link", { name: "Crear la MIPER" })).toHaveAttribute("href", "/prevencion/miper")
  })
  it("PRG-16: con alcance global ofrece elegir las faenas del programa y envía las marcadas", () => {
    const miper = [
      { worksiteId: "ws-1", worksiteName: "Faena Uno", matrixId: "m1", matrixLabel: "MIPER 2026 v2", validFrom: "2026-11-30" },
      { worksiteId: "ws-2", worksiteName: "Faena Dos", matrixId: null, matrixLabel: "Sin MIPER vigente", validFrom: null },
    ]
    const { container, rerender } = render(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[CANDIDATE_2026]} baseRevision={BASE} currentMiper={miper} />)
    expect(container.querySelectorAll('input[type="checkbox"][name="worksiteId"]')).toHaveLength(0)

    rerender(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[CANDIDATE_2026]} baseRevision={BASE} currentMiper={miper} canChooseWorksites />)
    const boxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="worksiteId"]')
    expect(boxes).toHaveLength(2)
    expect(Array.from(boxes).map((box) => box.value)).toEqual(["ws-1", "ws-2"])
    expect(screen.getByRole("checkbox", { name: "Faena Uno" })).toBeDefined()
    expect(screen.getByRole("region", { name: "¿En qué faenas se aplica?" })).toBeInTheDocument()
  })

  it("avisa que el programa quedará sin faenas, y deja de avisar al marcar una", () => {
    const miper = [{ worksiteId: "ws-1", worksiteName: "Faena Uno", matrixId: "m1", matrixLabel: "MIPER 2026 v2", validFrom: "2026-11-30" }]
    const props = { suggestedYear: 2027, existingPrograms: [], baseRevision: BASE, currentMiper: miper, canChooseWorksites: true }
    render(<PdtpCreateProgramForm {...props} copyCandidates={[]} />)
    expect(screen.getByText("El programa quedará sin faenas")).toBeInTheDocument()
    // Avisa, no obliga: las faenas se pueden elegir después, antes de enviar.
    expect(screen.getByRole("button", { name: "Crear programa anual" })).toBeEnabled()

    fireEvent.click(screen.getByRole("checkbox", { name: "Faena Uno" }))
    expect(screen.queryByText("El programa quedará sin faenas")).toBeNull()
    cleanup()

    // La copia hereda las faenas del año anterior: no hay nada que avisar.
    render(<PdtpCreateProgramForm {...props} copyCandidates={[CANDIDATE_2026]} />)
    expect(screen.queryByText("El programa quedará sin faenas")).toBeNull()
  })

  it("un año cuyo programa se archivó sin activarse se puede volver a crear", () => {
    render(<PdtpCreateProgramForm
      suggestedYear={2027}
      existingPrograms={[{ year: 2027, id: "pdtp-2027-v1", version: 1, status: "archived", creationMode: "program_copy", activatedAt: null }]}
      copyCandidates={[CANDIDATE_2026]}
      baseRevision={BASE}
    />)
    expect(screen.getByText("El programa 2027 v1 se archivó sin activarse. El nuevo queda como v2.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Crear programa anual" })).toBeEnabled()
  })

  it("PRG-16: si el año elegido ya tiene programa, ofrece crear el siguiente año libre", () => {
    render(<PdtpCreateProgramForm
      suggestedYear={2027}
      existingPrograms={[
        { year: 2027, id: "pdtp-2027-v1", version: 1, status: "draft", creationMode: "program_copy", activatedAt: null },
        { year: 2028, id: "pdtp-2028-v1", version: 1, status: "draft", creationMode: "program_copy", activatedAt: null },
      ]}
      copyCandidates={[CANDIDATE_2026]}
      baseRevision={BASE}
    />)
    // La página sugiere un año libre; si la persona escribe uno ocupado, el aviso lo dice y propone el siguiente.
    fireEvent.change(screen.getByLabelText("Año del programa"), { target: { value: "2027" } })
    fireEvent.click(screen.getByRole("button", { name: "Crear el programa 2029" }))
    expect(screen.getByLabelText("Año del programa")).toHaveValue(2029)
    expect(screen.getByRole("button", { name: "Crear programa anual" })).toBeEnabled()
  })

  it("el año se puede borrar para reescribirlo: no aparece un 0 y lo pide en su campo", () => {
    render(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[CANDIDATE_2026]} baseRevision={BASE} />)
    const input = screen.getByLabelText("Año del programa")
    fireEvent.change(input, { target: { value: "" } })
    expect(input).toHaveValue(null)
    expect(screen.getByText("Escribe el año del programa.")).toBeInTheDocument()
    expect(screen.queryByText(/el programa 0\b/)).toBeNull()
    expect(screen.getByRole("button", { name: "Crear programa anual" })).toBeDisabled()
  })

  it("cuenta las actividades en singular cuando hay una", () => {
    render(<PdtpCreateProgramForm suggestedYear={2027} existingPrograms={[]} copyCandidates={[{ ...CANDIDATE_2026, activityCount: 1 }]} baseRevision={{ ...BASE, activityCount: 1 }} />)
    expect(screen.getByText(/Revisión 1 · 1 actividad ·/)).toBeInTheDocument()
    expect(screen.queryByText(/1 actividades/)).toBeNull()
  })

  it("muestra el aviso de la página bajo el año", () => {
    render(<PdtpCreateProgramForm suggestedYear={2028} yearNotice="El año 2027 ya tiene programa. Se propone 2028." existingPrograms={[]} copyCandidates={[]} baseRevision={BASE} />)
    expect(screen.getByText("El año 2027 ya tiene programa. Se propone 2028.")).toBeInTheDocument()
    // Explica el año propuesto; con otro año escrito ya no corresponde.
    fireEvent.change(screen.getByLabelText("Año del programa"), { target: { value: "2030" } })
    expect(screen.queryByText(/Se propone 2028/)).toBeNull()
    expect(screen.getByText("El 2030 aún no tiene programa.")).toBeInTheDocument()
  })
})
