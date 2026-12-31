// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const { explainMock } = vi.hoisted(() => ({ explainMock: vi.fn() }))
vi.mock("@/app/(app)/prevencion/pdtp/actions/calculation", () => ({
  explainPdtpActivityCalculationAction: (...args: unknown[]) => explainMock(...args),
}))

import type { PdtpActivityCalculation } from "@/lib/services/pdtp/instrument-links-contract"
import { PdtpCalculationSheet } from "./calculation-sheet"

function calculation(over: Partial<PdtpActivityCalculation> = {}): PdtpActivityCalculation {
  return {
    activityId: "act-1",
    worksiteId: null,
    year: 2026,
    periodStart: "2026-01-01",
    periodEnd: "2026-03-31",
    indicatorMode: "coverage",
    counting: "distinct_subjects",
    numerator: 18,
    denominator: 20,
    targetPercent: 80,
    threshold: 16,
    realPercent: 90,
    met: true,
    formal: { planned: 1, executed: 1 },
    summary: "18 de 20 conductores capacitados · Meta alcanzada · 2 pendientes",
    pendingSubjects: [{ subjectKey: "worker:1", label: "Pedro Soto" }, { subjectKey: "worker:2", label: "Ana Rojas" }],
    pendingSubjectCount: 2,
    records: [
      { id: "r1", label: "Inducción de seguridad, sesión 12-03", occurredOn: "2026-03-12", status: "accepted", reason: "Asistencia aprobada.", subjectLabel: "Luis Pérez", href: "/prevencion/capacitacion?sesion=s1" },
      { id: "r2", label: "Inducción de seguridad, sesión 12-03", occurredOn: "2026-03-12", status: "duplicate", reason: "Ya contó en una sesión anterior.", subjectLabel: "Luis Pérez", href: null },
      { id: "r3", label: "Charla de turno", occurredOn: "2026-02-02", status: "rejected", reason: "El curso no está vinculado a esta actividad.", subjectLabel: null, href: null },
    ],
    emptyReason: null,
    ...over,
  }
}

beforeEach(() => { explainMock.mockReset() })
afterEach(cleanup)

function openSheet() {
  fireEvent.click(screen.getByRole("button", { name: "Ver cálculo" }))
}

describe("PdtpCalculationSheet", () => {
  it("al abrir calcula con la actividad, la faena y el año", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation() })
    render(<PdtpCalculationSheet activityId="act-1" worksiteId="w-1" year={2026} />)
    expect(explainMock).not.toHaveBeenCalled()
    openSheet()
    await screen.findByText(/18 de 20 conductores capacitados/)
    expect(explainMock).toHaveBeenCalledWith({ activityId: "act-1", worksiteId: "w-1", year: 2026, month: undefined })
  })

  it("explica cómo se llegó a la cifra: numerador, población, meta, mínimo y cobertura real", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation() })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    await screen.findByText(/18 de 20 conductores capacitados/)

    const metrics = screen.getByText("Personas que cumplen").closest("dl") as HTMLElement
    expect(within(metrics).getByText("18")).toBeInTheDocument()
    expect(within(metrics).getByText("20")).toBeInTheDocument()
    expect(within(metrics).getByText("80%")).toBeInTheDocument()
    expect(within(metrics).getByText("16 personas")).toBeInTheDocument()
    expect(within(metrics).getByText("90%")).toBeInTheDocument()
    expect(screen.getByText("Meta alcanzada")).toBeInTheDocument()
  })

  it("separa la cobertura real del aporte formal al PDTP", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation() })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    await screen.findByText("Aporte formal al PDTP")
    expect(screen.getByText("1 de 1")).toBeInTheDocument()
    expect(screen.getByText("Cobertura real")).toBeInTheDocument()
    expect(screen.getByText(/El programa registra si la meta se cumple, no el porcentaje/)).toBeInTheDocument()
  })

  it("cada registro dice si cuenta, por qué, y a dónde abrirlo", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation() })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    const heading = await screen.findByRole("heading", { name: "Registros (3)" })
    const section = heading.closest("section") as HTMLElement
    expect(within(section).getByText("Cuenta", { ignore: "script, style, [data-listing-views] *" })).toBeInTheDocument()
    expect(within(section).getAllByText("Repetido").length).toBeGreaterThan(0)
    expect(within(section).getAllByText("No cuenta").length).toBeGreaterThan(0)
    expect(within(section).getByText("Ya contó en una sesión anterior.")).toBeInTheDocument()
    expect(within(section).getByRole("link", { name: /Abrir el registro Inducción de seguridad/ })).toHaveAttribute("href", "/prevencion/capacitacion?sesion=s1")
  })

  it("filtra los registros por resultado", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation() })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    await screen.findByRole("heading", { name: "Registros (3)" })
    const group = screen.getByRole("group", { name: "Filtrar registros por resultado" })
    fireEvent.click(within(group).getByRole("button", { name: /^No cuenta\s*1$/ }))
    expect(screen.getByText("Charla de turno")).toBeInTheDocument()
    expect(screen.queryByText("Ya contó en una sesión anterior.")).toBeNull()
  })

  it("lista a quienes faltan cuando quien mira puede verlos", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation() })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    expect(await screen.findByText("Pendientes (2)")).toBeInTheDocument()
    expect(screen.getByText("Pedro Soto")).toBeInTheDocument()
    expect(screen.getByText("Ana Rojas")).toBeInTheDocument()
  })

  it("sin permiso para ver a las personas da el conteo y no los nombres", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation({ pendingSubjects: null, pendingSubjectCount: 2 }) })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    expect(await screen.findByText(/Faltan 2 personas\. Tu perfil no permite ver sus nombres/)).toBeInTheDocument()
    expect(screen.queryByText("Pedro Soto")).toBeNull()
  })

  it.each([
    ["no_cases", "Sin casos en este período"],
    ["not_applicable", "No aplica en esta faena"],
    ["missing_data", "No hay a quién medir"],
    ["overdue", "Venció sin registros"],
  ] as const)("un cálculo vacío por «%s» se dice con su propia explicación", async (emptyReason, title) => {
    explainMock.mockResolvedValue({ ok: true, data: calculation({ emptyReason, records: [], pendingSubjects: [], pendingSubjectCount: 0, met: null, summary: "Sin datos" }) })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    expect(await screen.findByText(title)).toBeInTheDocument()
    expect(screen.queryByText("Registros (0)")).toBeNull()
  })

  it("el titular es el resumen del servicio, sin un «0» propio antepuesto", async () => {
    explainMock.mockResolvedValue({
      ok: true,
      data: calculation({ summary: "0 de 20 conductores capacitados · Meta: 18 (90 %) · El programa todavía no está activo", numerator: 0, met: false }),
    })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    const headline = await screen.findByText("0 de 20 conductores capacitados · Meta: 18 (90 %) · El programa todavía no está activo")
    expect(headline.tagName).toBe("P")
    expect(headline.previousElementSibling).toBeNull()
  })

  it("«No hay a quién medir» no pide declarar personas ni repite el resumen del servicio", async () => {
    const summary = "Nadie en la faena tiene la capacidad «Operadores»: asígnala a los cargos para definir la población."
    explainMock.mockResolvedValue({ ok: true, data: calculation({ emptyReason: "missing_data", summary, records: [], pendingSubjects: [], pendingSubjectCount: 0, met: null }) })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    expect(await screen.findByText(summary)).toBeInTheDocument()
    expect(screen.getByText("No hay a quién medir")).toBeInTheDocument()
    expect(screen.getByText("La población de esta actividad está vacía o no identifica personas.")).toBeInTheDocument()
    expect(screen.queryByText(/declarar cuántas personas/)).toBeNull()
    // El texto concreto aparece una sola vez: el vacío no lo copia.
    expect(screen.getAllByText(/Nadie en la faena tiene la capacidad/)).toHaveLength(1)
  })

  it("un programa que todavía no está activo (sin motivo de vacío) muestra la cifra con su resumen, no un vacío", async () => {
    explainMock.mockResolvedValue({
      ok: true,
      data: calculation({ emptyReason: null, summary: "0 de 20 conductores capacitados · El programa todavía no está activo", numerator: 0, realPercent: 0, met: null, records: [] }),
    })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    expect(await screen.findByText(/El programa todavía no está activo/)).toBeInTheDocument()
    expect(screen.getByText("Personas que cumplen")).toBeInTheDocument()
  })

  it("sin nada contra qué medir, el primer recuadro cuenta los registros que valen, igual que el titular (no un 0)", async () => {
    const accepted = (id: string) => ({ id, label: "Inspección de extintores", occurredOn: "2026-03-02", status: "accepted" as const, reason: null, subjectLabel: null, href: null })
    explainMock.mockResolvedValue({
      ok: true,
      data: calculation({
        indicatorMode: "planned_vs_completed", counting: "quantity", numerator: 0, denominator: null, targetPercent: null, threshold: null, realPercent: null, met: null,
        summary: "2 registros cuentan · 1 registro sin contar · Sin ejecuciones planificadas en el período",
        pendingSubjects: null, pendingSubjectCount: null,
        records: [accepted("r1"), accepted("r2"), { ...accepted("r3"), status: "rejected" }],
      }),
    })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    await screen.findByText(/2 registros cuentan/)
    const box = screen.getByText("Registros que cuentan").closest("div") as HTMLElement
    expect(within(box).getByText("2")).toBeInTheDocument()
  })

  it("con algo contra qué medir, el primer recuadro nombra el avance de su modo", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation({ indicatorMode: "planned_vs_completed", counting: "quantity", numerator: 5, denominator: 8, summary: "5 de 8 realizadas" }) })
    const { unmount } = render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    await screen.findByText("5 de 8 realizadas")
    expect(within(screen.getByText("Realizadas").closest("div") as HTMLElement).getByText("5")).toBeInTheDocument()
    unmount()

    explainMock.mockResolvedValue({ ok: true, data: calculation({ indicatorMode: "closed_on_time", counting: "quantity", numerator: 3, denominator: 4, summary: "3 de 4 casos cerrados a tiempo" }) })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    await screen.findByText("3 de 4 casos cerrados a tiempo")
    expect(within(screen.getByText("Cerrados a tiempo").closest("div") as HTMLElement).getByText("3")).toBeInTheDocument()
  })

  it("mientras calcula se anuncia como ocupado", () => {
    explainMock.mockReturnValue(new Promise(() => {}))
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    expect(screen.getByRole("status", { name: "" })).toHaveAttribute("aria-busy", "true")
    expect(screen.getByText("Calculando…")).toBeInTheDocument()
  })

  it("una falla se dice y se puede reintentar", async () => {
    explainMock.mockResolvedValueOnce({ ok: false, message: "La actividad no existe o está fuera de tu alcance." })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} />)
    openSheet()
    expect(await screen.findByRole("alert")).toHaveTextContent("fuera de tu alcance")
    explainMock.mockResolvedValue({ ok: true, data: calculation() })
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))
    expect(await screen.findByText(/18 de 20 conductores capacitados/)).toBeInTheDocument()
  })

  it("acepta un disparador propio", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation() })
    render(<PdtpCalculationSheet activityId="act-1" year={2026} trigger={<button type="button">Cómo se calcula</button>} />)
    fireEvent.click(screen.getByRole("button", { name: "Cómo se calcula" }))
    await screen.findByText(/18 de 20 conductores capacitados/)
  })

  it("se puede abrir desde fuera (menú de una fila) y avisa al cerrarse", async () => {
    explainMock.mockResolvedValue({ ok: true, data: calculation() })
    const onOpenChange = vi.fn()
    render(<PdtpCalculationSheet activityId="act-1" year={2026} open onOpenChange={onOpenChange} />)
    await screen.findByText(/18 de 20 conductores capacitados/)
    expect(screen.queryByRole("button", { name: "Ver cálculo" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })
})
