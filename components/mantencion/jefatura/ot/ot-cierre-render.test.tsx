// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { otDetail } from "./__tests__/ot-fixtures"
import { OtHeaderSection, OtWorkPerformedSection } from "./ot-sections"

/**
 * Trinorma (2026-12): la ficha dice la pauta y el servicio de la preventiva, la desviación con su motivo, lo que falta
 * para cerrar y el diagnóstico junto al trabajo realizado. Lo que no aplica no aparece.
 */
afterEach(() => cleanup())

describe("ficha de la OT: pauta, desviación y cierre", () => {
  it("muestra la pauta y el servicio hechos; si difieren de los sugeridos, dice cuáles eran y el motivo", () => {
    render(<OtHeaderSection detail={otDetail({
      actionType: "preventiva", effectiveActionType: "preventiva", status: "trabajo_terminado", unit: "km",
      schedule: {
        scheduleId: "sch-km", scheduleName: "Camiones y tractos", interval: 10_000, suggestedScheduleId: "sch-km",
        suggestedScheduleName: "Camiones y tractos", suggestedInterval: 20_000, deviationReason: "Pedido de jefatura",
      },
    })} />)
    const item = screen.getByText("Pauta y servicio").nextElementSibling?.textContent ?? ""
    expect(item).toContain("Camiones y tractos")
    expect(item).toContain("10.000 km")
    expect(item).toContain("Distinta de la sugerida")
    expect(item).toContain("20.000 km")
    expect(item).toContain("Pedido de jefatura")
  })

  it("una pauta distinta de la sugerida elegida sin motivo lo dice igual, sin motivo (2026-12-02)", () => {
    render(<OtHeaderSection detail={otDetail({
      actionType: "preventiva", effectiveActionType: "preventiva", status: "trabajo_terminado", unit: "km",
      schedule: {
        scheduleId: "sch-gemela", scheduleName: "Camiones gemelos", interval: 10_000, suggestedScheduleId: "sch-km",
        suggestedScheduleName: "Camiones y tractos", suggestedInterval: 10_000, deviationReason: null,
      },
    })} />)
    const item = screen.getByText("Pauta y servicio").nextElementSibling?.textContent ?? ""
    expect(item).toBe("Camiones gemelos · 10.000 km. Distinta de la sugerida (Camiones y tractos · 10.000 km)")
  })

  it("una pauta sin desviación no lleva motivo", () => {
    render(<OtHeaderSection detail={otDetail({
      actionType: "preventiva", effectiveActionType: "preventiva", status: "trabajo_terminado", unit: "km",
      schedule: {
        scheduleId: "sch-km", scheduleName: "Camiones y tractos", interval: 10_000, suggestedScheduleId: "sch-km",
        suggestedScheduleName: "Camiones y tractos", suggestedInterval: 10_000, deviationReason: null,
      },
    })} />)
    const item = screen.getByText("Pauta y servicio").nextElementSibling?.textContent ?? ""
    expect(item).toBe("Camiones y tractos · 10.000 km")
  })

  it("lo que falta para cerrar se lista en la ficha, en las mismas frases que rechaza el cierre", () => {
    render(<OtHeaderSection detail={otDetail({
      actionType: "correctiva", effectiveActionType: "correctiva", status: "recepcionada",
      closureBlockers: ["Falta el diagnóstico de la falla.", "Falta el trabajo realizado."],
    })} />)
    // Cada faltante dice quién lo resuelve (F36): lo del trabajo lo completa el mecánico de la orden.
    expect(screen.getByText("Para cerrar").nextElementSibling?.textContent).toBe(
      "Falta el diagnóstico de la falla. Lo resuelve el mecánico Javier Roa. Falta el trabajo realizado. Lo resuelve el mecánico Javier Roa.",
    )
  })

  it("las líneas de notas de pedido sin recibir también se listan en «Para cerrar», con quien las resuelve", () => {
    render(<OtHeaderSection detail={otDetail({
      actionType: "correctiva", effectiveActionType: "correctiva", status: "recepcionada", closureBlockers: [],
      pendingNotes: [{ code: "NP-2026-0003", description: "Filtro hidráulico", resolution: "pendiente" }, { code: "NP-2026-0004", description: "Sello", resolution: "en_compra" }],
    })} />)
    expect(screen.getByText("Para cerrar").nextElementSibling?.textContent).toBe(
      "Tiene 2 líneas de notas de pedido sin recibir: NP-2026-0003 «Filtro hidráulico», sin resolver; NP-2026-0004 «Sello», en compra. Lo resuelve el administrador de contrato.",
    )
  })

  it("quien no ve las notas de pedido lee cuántas líneas faltan, sin códigos ni descripciones", () => {
    render(<OtHeaderSection detail={otDetail({
      actionType: "correctiva", effectiveActionType: "correctiva", status: "recepcionada", closureBlockers: [],
      pendingNotes: [], pendingNotesCount: 2,
    })} />)
    expect(screen.getByText("Para cerrar").nextElementSibling?.textContent).toBe("Tiene 2 líneas de notas de pedido sin recibir. Lo resuelve el administrador de contrato.")
  })

  it("sin nada que falte, la ficha no muestra la fila «Para cerrar»", () => {
    render(<OtHeaderSection detail={otDetail({ actionType: "correctiva", effectiveActionType: "correctiva", status: "cerrada", closureBlockers: [] })} />)
    expect(screen.queryByText("Para cerrar")).toBeNull()
  })

  it("el diagnóstico va junto al trabajo realizado", () => {
    render(<OtWorkPerformedSection detail={otDetail({ diagnosis: "Manguera de aire rota", workPerformed: "Cambio de manguera" })} />)
    expect(screen.getByText("Manguera de aire rota")).toBeTruthy()
    expect(screen.getByText("Cambio de manguera")).toBeTruthy()
  })

  it("sin diagnóstico ni trabajo realizado, la sección no aparece", () => {
    render(<OtWorkPerformedSection detail={otDetail({ diagnosis: null, workPerformed: null })} />)
    expect(screen.queryByRole("heading", { name: "Trabajo realizado" })).toBeNull()
  })
})
