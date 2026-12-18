// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { MaintenanceWorkSummary, FindingsWithoutWork } from "@/lib/services/mantencion/maintenance-work"

vi.mock("@/components/charts/bar-ranking-chart-lazy", () => ({
  BarRankingChartLazy: (props: { ariaLabel: string; items: Array<{ key: string; label: string; value: number; href?: string }> }) => (
    <div role="img" aria-label={`${props.ariaLabel}; «Ver datos» trae las cifras exactas`}>
      <ul>
        {props.items.map((item) => (
          <li key={item.key}>{item.href ? <a href={item.href}>{item.label}</a> : item.label}: {item.value}</li>
        ))}
      </ul>
    </div>
  ),
}))
vi.mock("./indicators-charts-lazy", () => ({
  WorkTypeChart: (props: { source: string; scopeNote: string }) => <div data-testid="chart-type" data-source={props.source} data-note={props.scopeNote} />,
}))
vi.mock("@/components/charts/chart-data-export", () => ({ ChartDataExport: vi.fn(() => null) }))
import { ChartDataExport } from "@/components/charts/chart-data-export"

import { FormsIndicatorsSection, MaintenanceWorkSection } from "./trinorma-sections"

afterEach(cleanup)

const common = {
  from: "2026-10-01",
  to: "2026-10-31",
  granularity: "day" as const,
  chart: { from: "2026-05-01", to: "2026-10-31", granularity: "month" as const, isHistory: true },
  chartNote: "Últimos 6 meses, hasta octubre de 2026 · todas las faenas",
  worksiteId: null,
  scopeNote: "01-10-2026 al 31-10-2026 · todas las faenas",
  canExport: false,
  baseParams: { desde: "2026-10-01", hasta: "2026-10-31" } as Record<string, string | undefined>,
  equipment: null,
}

const summary = (over: Partial<MaintenanceWorkSummary> = {}): MaintenanceWorkSummary => ({
  total: 10,
  byType: { preventiva: 4, correctiva: 4, predictiva: 1, sin_clasificar: 1 },
  classified: 9,
  correctivePercent: (4 / 9) * 100,
  bySource: { historial: 7, ot: 3, registro: 2 },
  workshopDays: { total: 15, withData: 3, withoutData: 7, inWorkshop: 1 },
  laborHours: { total: 20, withData: 3, withoutData: 7 },
  workshopDaysInPeriod: 15,
  external: 1,
  series: [{ key: "2026-10", partial: false, preventiva: 4, correctiva: 4, predictiva: 1, sin_clasificar: 1 }],
  byWorksite: [
    { key: "ws-a", name: "Faena A", worksiteId: "ws-a", count: 7, correctives: 2, workshopDays: 15, laborHours: 10 },
    { key: "ws-b", name: "Faena B", worksiteId: "ws-b", count: 2, correctives: 1, workshopDays: 0, laborHours: 10 },
    { key: "ws-c", name: "Faena C", worksiteId: "ws-c", count: 1, correctives: 0, workshopDays: 5, laborHours: 0 },
  ],
  topCorrective: [{ vehicleId: "v-1", label: "KA-1 · AAAA-01", count: 3 }, { vehicleId: "v-2", label: "KA-2 · AAAA-02", count: 2 }],
  ...over,
})

const findings = (over: Partial<FindingsWithoutWork> = {}): FindingsWithoutWork => ({ days: 7, total: 6, withWork: 2, withoutWork: 3, inWindow: 1, unlinked: 1, byEquipment: [], ...over })

describe("Trabajos de mantención", () => {
  // R6 (crítica 2026-12-01): el % de correctivas es el titular del gráfico por tipo (misma base); la tira dice la cuenta.
  it("la tira dice cuántas correctivas hay, de cuántos clasificados, con los «sin clasificar» aparte y de dónde sale cada cifra", () => {
    render(<MaintenanceWorkSection {...common} summary={summary()} includesOrders />)
    const region = screen.getByRole("region", { name: "Trabajos de mantención" })
    const correctivas = within(region).getByRole("link", { name: /^Correctivas/ })
    expect(correctivas.textContent).toContain("4")
    expect(correctivas.textContent).not.toMatch(/%/)
    expect(within(region).getByText("de 9 · 1 sin clasificar")).toBeTruthy()
    expect(within(region).getByText("7 del historial · 3 de OT · 2 registros")).toBeTruthy()
    // Los días en taller dicen cuántos trabajos no traen fechas: no son un total «completo».
    expect(within(region).getByText(/3 trabajos con fechas · 7 sin ellas · 1 en taller hoy/)).toBeTruthy()
    // La fuente va rotulada en el gráfico.
    expect(screen.getByTestId("chart-type").getAttribute("data-source")).toMatch(/historial de formularios \(hasta el 30-11-2026\), órdenes de trabajo y registros de la plataforma \(desde el 01-12-2026\)/)
  })

  it("la cifra de trabajos enlaza al Historial de mantenciones (que reproduce la suma de las tres fuentes) y la sección define el corte", () => {
    render(<MaintenanceWorkSection {...common} summary={summary()} includesOrders />)
    const region = screen.getByRole("region", { name: "Trabajos de mantención" })
    expect(within(region).getByRole("link", { name: /Mantenciones del período/ }).getAttribute("href")).toBe("/mantencion/registros/historicos?desde=2026-10-01&hasta=2026-10-31")
    expect(within(region).getByText("Hasta el 30-11-2026 cuentan los formularios; desde el 01-12-2026, los registros firmados en la plataforma. Las OT cuentan cuando entran a taller.")).toBeTruthy()
  })

  // SIM-PAN-2: la nota del corte sólo aparece si el período incluye días en que los formularios contaban.
  it("un período entero desde el corte no trae la nota del corte ni nombra los formularios en la fuente", () => {
    const after = { ...common, from: "2026-12-01", to: "2026-12-31", chart: { ...common.chart, to: "2026-12-31" } }
    render(<MaintenanceWorkSection {...after} summary={summary()} includesOrders />)
    const region = screen.getByRole("region", { name: "Trabajos de mantención" })
    expect(region.textContent).not.toContain("cuentan los formularios")
    expect(region.textContent).toContain("Las OT cuentan cuando entran a taller.")
    expect(screen.getByTestId("chart-type").getAttribute("data-source")).not.toMatch(/formularios/)
  })

  it("un período que llega a noviembre sí trae la nota del corte", () => {
    render(<MaintenanceWorkSection {...common} from="2026-11-15" to="2026-12-10" summary={summary()} includesOrders />)
    expect(screen.getByRole("region", { name: "Trabajos de mantención" }).textContent).toContain("Hasta el 30-11-2026 cuentan los formularios")
  })

  it("omite del subtítulo las fuentes en cero, y sin OT visibles no nombra las OT", () => {
    const { rerender } = render(<MaintenanceWorkSection {...common} summary={summary({ bySource: { historial: 10, ot: 0, registro: 0 } })} includesOrders />)
    expect(screen.getByText("10 del historial")).toBeTruthy()
    rerender(<MaintenanceWorkSection {...common} summary={summary({ bySource: { historial: 0, ot: 4, registro: 1 } })} includesOrders={false} />)
    expect(screen.getByText("1 registro")).toBeTruthy()
  })

  it("el enlace al historial lleva el período y la faena elegida (y omite la faena si no hay una)", () => {
    const { rerender } = render(<MaintenanceWorkSection {...common} summary={summary()} includesOrders />)
    expect(screen.getByRole("link", { name: "Historial de mantenciones" }).getAttribute("href")).toBe("/mantencion/registros/historicos?desde=2026-10-01&hasta=2026-10-31")
    rerender(<MaintenanceWorkSection {...common} worksiteId="ws-a" summary={summary()} includesOrders />)
    expect(screen.getByRole("link", { name: "Historial de mantenciones" }).getAttribute("href")).toBe("/mantencion/registros/historicos?desde=2026-10-01&hasta=2026-10-31&faena=ws-a")
  })

  it("el titular de «Días en taller por faena» nombra la faena con más días y no repite el total de la tira", () => {
    render(<MaintenanceWorkSection {...common} summary={summary()} includesOrders />)
    expect(screen.getByText(/días en taller en Faena A, la faena con más/)).toBeTruthy()
  })

  // R3 (crítica 2026-12-01): una sola faena con días en taller no dibuja una barra aislada; queda el enlace a esa faena.
  it("con una sola faena con días en taller, el titular dice la cifra y no hay barra", () => {
    render(<MaintenanceWorkSection {...common} summary={summary({ byWorksite: [{ key: "ws-a", name: "Faena A", worksiteId: "ws-a", count: 7, correctives: 2, workshopDays: 15, laborHours: 0 }] })} includesOrders />)
    expect(screen.queryByRole("img", { name: /Días en taller por faena/ })).toBeNull()
    expect(screen.getByText(/días en taller en Faena A, la única faena con días registrados/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ver sólo Faena A" }).getAttribute("href")).toBe("/mantencion/panel?desde=2026-10-01&hasta=2026-10-31&faena=ws-a")
  })

  it("sin permiso de órdenes la fuente lo dice y no hay enlace a las OT", () => {
    render(<MaintenanceWorkSection {...common} summary={summary()} includesOrders={false} />)
    expect(screen.getByTestId("chart-type").getAttribute("data-source")).toMatch(/tu perfil no ve todas las órdenes de trabajo de su alcance/)
    expect(screen.queryByRole("link", { name: "Órdenes de trabajo" })).toBeNull()
  })

  it("sin trabajos clasificados dice «Ninguna» y por qué, no 0 %", () => {
    render(<MaintenanceWorkSection {...common} summary={summary({ correctivePercent: null, classified: 0, byType: { preventiva: 0, correctiva: 0, predictiva: 0, sin_clasificar: 10 } })} includesOrders />)
    const stat = screen.getByRole("region", { name: "Trabajos de mantención" })
    expect(within(stat).getByText("Ninguna")).toBeTruthy()
    expect(within(stat).getByText(/Ningún trabajo clasificado por tipo · 10 sin clasificar/)).toBeTruthy()
  })

  it("los gráficos por faena llevan a esa faena y los equipos con más correctivas, al equipo (Chome → faena → equipo)", () => {
    render(<MaintenanceWorkSection {...common} summary={summary()} includesOrders />)
    expect(screen.getAllByRole("link", { name: "Faena A" })[0]!.getAttribute("href")).toBe("/mantencion/panel?desde=2026-10-01&hasta=2026-10-31&faena=ws-a")
    expect(screen.getAllByRole("link", { name: "KA-1 · AAAA-01" })[0]!.getAttribute("href")).toBe("/mantencion/panel?desde=2026-10-01&hasta=2026-10-31&equipo=v-1")
    // Los días en taller sólo listan faenas con días: Faena B (0) no aparece en ese gráfico.
    const days = screen.getByRole("img", { name: /Días en taller por faena/ })
    expect(within(days).queryByText(/Faena B/)).toBeNull()
  })

  it("con un equipo elegido enlaza a su ficha y no repite el reparto por faena", () => {
    render(<MaintenanceWorkSection {...common} equipment={{ id: "v-1", code: "KA-1", plate: "AAAA-01", worksiteId: "ws-a", label: "KA-1 · AAAA-01" }} summary={summary()} includesOrders />)
    expect(screen.getByRole("link", { name: "Ficha del equipo" }).getAttribute("href")).toBe("/flota/v-1/mantencion")
    expect(screen.queryByRole("img", { name: /Días en taller por faena/ })).toBeNull()
  })

  it("sin trabajos muestra un vacío con su salida, y sin datos (consulta caída) no se pinta", () => {
    const { container, rerender } = render(
      <MaintenanceWorkSection {...common} summary={summary({ total: 0, series: [{ key: "2026-10", partial: false, preventiva: 0, correctiva: 0, predictiva: 0, sin_clasificar: 0 }] })} includesOrders />,
    )
    expect(screen.getByText("No hay trabajos de mantención en este período")).toBeTruthy()
    rerender(<MaintenanceWorkSection {...common} summary={null} includesOrders />)
    expect(container.textContent).toBe("")
  })
})

describe("Pautas y hallazgos de formularios", () => {
  it("«Sin pauta definida» no se repite aquí: vive en el semáforo de la sección de pautas (una dimensión, una representación)", () => {
    render(<FormsIndicatorsSection {...common} compliance={{ checks: 4, withCompliance: 3, averagePercent: 76.7, countedUntil: null }} findings={findings()} />)
    expect(screen.getByRole("region", { name: "Pautas y hallazgos de formularios" }).textContent).not.toMatch(/Sin pauta/)
  })

  it("el cumplimiento importado va rotulado «Checklist de pauta (formularios)» y aclara que no es el semáforo", () => {
    render(<FormsIndicatorsSection {...common} compliance={{ checks: 4, withCompliance: 3, averagePercent: 76.7, countedUntil: null }} findings={findings()} />)
    const region = screen.getByRole("region", { name: "Pautas y hallazgos de formularios" })
    expect(within(region).getByText("Checklist de pauta (formularios)")).toBeTruthy()
    expect(within(region).getByText(/Promedio de 3 pautas importadas · no es el semáforo de la plataforma/)).toBeTruthy()
  })

  it("los hallazgos sin trabajo dicen el plazo, lo que aún corre y lo que no se pudo evaluar; la lista va por equipo", () => {
    render(
      <FormsIndicatorsSection
        {...common}
       
        compliance={null}
        findings={findings({ byEquipment: [
          { vehicleId: "v-2", label: "KA-2 · AAAA-02", worksiteName: "Faena A", count: 2, firstFoundOn: "2026-10-12", items: ["Frenos: Freno de servicio"] },
          { vehicleId: "v-3", label: "KA-3 · AAAA-03", worksiteName: "Faena A", count: 1, firstFoundOn: "2026-10-14", items: ["Luces: Foco"] },
        ] })}
      />,
    )
    const region = screen.getByRole("region", { name: "Pautas y hallazgos de formularios" })
    expect(within(region).getByText(/de 6 hallazgos del período; sin trabajo ni OT registrados en 7 días · 1 aún dentro del plazo · 1 sin equipo vinculado/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "KA-2 · AAAA-02" }).getAttribute("href")).toBe("/mantencion/panel?desde=2026-10-01&hasta=2026-10-31&equipo=v-2")
    // Una consulta caída se dice «Sin dato», no cero.
    expect(within(region).getAllByText("Sin dato").length).toBeGreaterThan(0)
  })

  it("sin hallazgos sin trabajo dice «Ninguno»", () => {
    render(<FormsIndicatorsSection {...common} compliance={null} findings={findings({ withoutWork: 0 })} />)
    const region = screen.getByRole("region", { name: "Pautas y hallazgos de formularios" })
    expect(within(region).getAllByText("Ninguno")).toHaveLength(1)
  })

  // R3 (crítica 2026-12-01, tercera tanda): una sección con todas sus cifras en «Datos insuficientes» o «Ninguno» y sin gráfico
  // era un bloque vacío. Se reduce a una línea que dice por qué.
  describe("sin nada que decir se reduce a una línea", () => {
    const empty = findings({ total: 0, withWork: 0, withoutWork: 0, inWindow: 0, unlinked: 0, byEquipment: [] })

    it("pocas pautas y ningún hallazgo sin trabajo: una línea, sin bloque, sin cifras en «Datos insuficientes» ni «Ninguno»", () => {
      const { container } = render(
        <FormsIndicatorsSection {...common} compliance={{ checks: 3, withCompliance: 3, averagePercent: 80, countedUntil: "2026-11-30" }} findings={empty} />,
      )
      expect(screen.queryByRole("region", { name: "Pautas y hallazgos de formularios" })).toBeNull()
      expect(container.querySelector("[data-summary-bar], table, [role=img]")).toBeNull()
      expect(container.textContent).toBe("Pautas y hallazgos de formularios: sólo 3 pautas importadas, pocas para un promedio (los formularios cuentan hasta el 30-11-2026); ningún hallazgo «mal estado» en el período.")
      expect(container.textContent).not.toMatch(/Datos insuficientes|Ninguno/)
      // El `id` de la sección se conserva (las pruebas E2E reconocen la sección por él, con encabezado o sin él).
      expect(container.querySelector("#pautas-hallazgos-formularios")).not.toBeNull()
    })

    it("sin pautas importadas en el período lo dice así", () => {
      const { container } = render(<FormsIndicatorsSection {...common} compliance={{ checks: 0, withCompliance: 0, averagePercent: null, countedUntil: null }} findings={empty} />)
      expect(container.textContent).toBe("Pautas y hallazgos de formularios: sin pautas importadas de formularios en el período; ningún hallazgo «mal estado» en el período.")
    })

    it("con hallazgos que ya tienen trabajo lo dice, con singular y plural", () => {
      const { container, rerender } = render(
        <FormsIndicatorsSection {...common} compliance={{ checks: 0, withCompliance: 0, averagePercent: null, countedUntil: null }} findings={findings({ total: 4, withWork: 4, withoutWork: 0, inWindow: 0, unlinked: 0 })} />,
      )
      expect(container.textContent).toContain("los 4 hallazgos «mal estado» del período tienen trabajo")
      rerender(<FormsIndicatorsSection {...common} compliance={{ checks: 0, withCompliance: 0, averagePercent: null, countedUntil: null }} findings={findings({ total: 1, withWork: 1, withoutWork: 0, inWindow: 0, unlinked: 0 })} />)
      expect(container.textContent).toContain("el hallazgo «mal estado» del período tiene trabajo")
    })

    it("con una cifra que decir la sección se queda: pautas suficientes, hallazgos sin trabajo, algo dentro del plazo o sin equipo", () => {
      const enough = { checks: 6, withCompliance: 6, averagePercent: 90, countedUntil: null }
      const few = { checks: 1, withCompliance: 1, averagePercent: 50, countedUntil: null }
      const cases: Array<[string, Parameters<typeof FormsIndicatorsSection>[0]["compliance"], FindingsWithoutWork]> = [
        ["pautas suficientes", enough, empty],
        ["hallazgos sin trabajo", few, findings({ total: 3, withWork: 0, withoutWork: 3, inWindow: 0, unlinked: 0 })],
        ["uno dentro del plazo", few, findings({ total: 1, withWork: 0, withoutWork: 0, inWindow: 1, unlinked: 0 })],
        ["uno sin equipo vinculado", few, findings({ total: 1, withWork: 0, withoutWork: 0, inWindow: 0, unlinked: 1 })],
      ]
      for (const [name, compliance, found] of cases) {
        render(<FormsIndicatorsSection {...common} compliance={compliance} findings={found} />)
        expect(screen.queryByRole("region", { name: "Pautas y hallazgos de formularios" }), name).not.toBeNull()
        cleanup()
      }
    })

    it("una consulta que falló no cuenta como vacía: la sección dice «No se pudo calcular»", () => {
      render(<FormsIndicatorsSection {...common} compliance={null} findings={empty} />)
      expect(screen.getByRole("region", { name: "Pautas y hallazgos de formularios" }).textContent).toContain("No se pudo calcular")
      cleanup()
      render(<FormsIndicatorsSection {...common} compliance={{ checks: 0, withCompliance: 0, averagePercent: null, countedUntil: null }} findings={null} />)
      expect(screen.getByRole("region", { name: "Pautas y hallazgos de formularios" }).textContent).toContain("No se pudo calcular")
    })
  })
})

describe("Pautas y hallazgos de formularios: período desde el corte (SIM-PAN-2)", () => {
  const after = { ...common, from: "2026-12-01", to: "2026-12-31" }

  it("sin hallazgos importados la sección no se dibuja: ni «Sin dato» ni una línea", () => {
    const { container } = render(<FormsIndicatorsSection {...after} compliance={null} findings={findings({ total: 0, withoutWork: 0, withWork: 0, inWindow: 0, unlinked: 0 })} />)
    expect(container.textContent).toBe("")
  })

  it("con hallazgos importados queda sólo su cifra, sin el checklist de pauta ni un «Sin dato» huérfano", () => {
    render(<FormsIndicatorsSection {...after} compliance={null} findings={findings()} />)
    const region = screen.getByRole("region", { name: "Pautas y hallazgos de formularios" })
    expect(region.textContent).toContain("Hallazgos «mal estado» sin trabajo")
    expect(region.textContent).not.toContain("Checklist de pauta")
    expect(region.textContent).not.toContain("Sin dato")
  })
})

describe("Panel de Hoy: la fuente va una vez, a las notas de «Ver datos» (UI-HIS-9)", () => {
  it("los rankings y las tablas de trabajos y de hallazgos no dicen la fuente en la descripción y la llevan en su hoja de datos", () => {
    vi.mocked(ChartDataExport).mockClear()
    // Con permiso de exportar hay hoja de datos («Ver datos») y, en ella, la fuente.
    render(<MaintenanceWorkSection {...common} canExport summary={summary()} includesOrders />)
    expect(screen.queryByText(/Fuente:/)).toBeNull()
    const notes = vi.mocked(ChartDataExport).mock.calls.flatMap((call) => (call[0] as { notes?: readonly string[] }).notes ?? [])
    expect(notes.some((note) => note.includes("· Fuente: historial de formularios"))).toBe(true)
    vi.mocked(ChartDataExport).mockClear()
    const withRows = findings({ byEquipment: [{ vehicleId: "v-1", label: "KA-1 · AAAA-01", worksiteName: "Faena A", count: 2, firstFoundOn: "2026-10-10", items: ["Motor: fuga"] }] })
    render(<FormsIndicatorsSection {...common} canExport compliance={null} findings={withRows} />)
    expect(screen.queryByText(/Fuente:/)).toBeNull()
    const findingNotes = vi.mocked(ChartDataExport).mock.calls.flatMap((call) => (call[0] as { notes?: readonly string[] }).notes ?? [])
    expect(findingNotes.some((note) => note.includes("Fuente: inspecciones importadas de formularios"))).toBe(true)
  })
})

describe("Panel de Hoy: cada cifra dice de qué es y lleva a su lista (UI-PAN-8, UI-PAN-9, UI-PAN-21)", () => {
  it("«Días en taller» se acota al período: muestra workshopDaysInPeriod y enlaza al Historial", () => {
    render(<MaintenanceWorkSection {...common} summary={summary({ workshopDaysInPeriod: 4 })} includesOrders />)
    const region = screen.getByRole("region", { name: "Trabajos de mantención" })
    const stat = within(region).getByRole("link", { name: /Días en taller/ })
    expect(stat.textContent).toContain("4")
    expect(stat.textContent).toContain("dentro del período")
    expect(stat.getAttribute("href")).toBe("/mantencion/registros/historicos?desde=2026-10-01&hasta=2026-10-31")
  })

  it("«Correctivas» y «Horas hombre» son enlaces: las correctivas del Historial y el Historial del período", () => {
    render(<MaintenanceWorkSection {...common} summary={summary()} includesOrders />)
    const region = screen.getByRole("region", { name: "Trabajos de mantención" })
    expect(within(region).getByRole("link", { name: /Correctivas/ }).getAttribute("href")).toBe("/mantencion/registros/historicos?desde=2026-10-01&hasta=2026-10-31&tipo=correctiva")
    expect(within(region).getByRole("link", { name: /Horas hombre/ }).getAttribute("href")).toBe("/mantencion/registros/historicos?desde=2026-10-01&hasta=2026-10-31")
  })

  // R3 (tercera tanda): «Días en taller 83», «Días fuera de servicio 41,9» y «39,7 días-equipo en nov» parecían la misma medida con
  // números distintos. Son dos: la de los trabajos y la de los equipos, y cada rótulo dice cuál es y de dónde sale.
  it("«Días en taller» dice que suma lo que duró cada trabajo, por trabajo y según sus fechas de ingreso y salida", () => {
    render(<MaintenanceWorkSection {...common} summary={summary({ workshopDaysInPeriod: 83 })} includesOrders />)
    const stat = within(screen.getByRole("region", { name: "Trabajos de mantención" })).getByRole("link", { name: /Días en taller, por trabajo/ })
    expect(stat.textContent).toContain("83")
    expect(stat.textContent).toContain("Suma de lo que duró cada trabajo en taller, dentro del período")
    // Quien no tiene fechas de ingreso y salida no ve un número: lo dice.
    cleanup()
    render(<MaintenanceWorkSection {...common} summary={summary({ workshopDaysInPeriod: null })} includesOrders />)
    expect(screen.getByRole("link", { name: /Días en taller, por trabajo/ }).textContent).toContain("Sin dato")
  })

  it("el cumplimiento de formularios se rotula «sólo formularios, hasta el …» cuando el período llega al corte", () => {
    render(<FormsIndicatorsSection {...common} compliance={{ checks: 4, withCompliance: 3, averagePercent: 76.7, countedUntil: "2026-11-30" }} findings={findings()} />)
    const region = screen.getByRole("region", { name: "Pautas y hallazgos de formularios" })
    expect(within(region).getByRole("link", { name: /Checklist de pauta/ }).textContent).toContain("Sólo formularios, hasta el 30-11-2026")
  })
})
