// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PdtpDashboardCharts, WorksiteTick, worksiteAdvanceDetail, type WorksiteComplianceData } from "./pdtp-dashboard-charts"

/**
 * A11 (PD-1): el avance anual por faena dice el denominador junto a la barra y rotula «Sin plan» a la faena a la
 * que el programa no le planificó nada. Esa faena no dibuja barra (no es un 0 %), así que sin el rótulo quedaba un
 * nombre suelto y dos cifras distintas del mismo programa (100 % aquí, 13 % en Inicio) sin explicación.
 */
const data: WorksiteComplianceData[] = [
  { name: "Faena E2E", percent: 100, executed: 1, scheduled: 1 },
  { name: "Biodiversa", percent: null, executed: 0, scheduled: 0 },
  { name: "Oficina Central de Operaciones", percent: 25, executed: 2, scheduled: 8 },
]

describe("worksiteAdvanceDetail", () => {
  it("dice «X de Y» con plan y «Sin plan» sin él", () => {
    expect(worksiteAdvanceDetail(data[0]!)).toBe("1 de 1")
    expect(worksiteAdvanceDetail(data[2]!)).toBe("2 de 8")
    expect(worksiteAdvanceDetail(data[1]!)).toBe("Sin plan")
  })

  it("un plan de 0 actividades es «Sin plan» aunque el porcentaje no venga nulo", () => {
    expect(worksiteAdvanceDetail({ percent: 0, executed: 0, scheduled: 0 })).toBe("Sin plan")
  })
})

describe("WorksiteTick", () => {
  function tick(name: string) {
    return render(<svg><WorksiteTick x={100} y={20} payload={{ value: name }} data={data} /></svg>)
  }

  it("pone el denominador bajo el nombre de la faena con plan", () => {
    const { container } = tick("Faena E2E")
    expect(container.textContent).toContain("Faena E2E")
    expect(container.querySelector("[data-worksite-detail]")?.textContent).toBe("1 de 1")
  })

  it("rotula «Sin plan» a la faena sin barra", () => {
    const { container } = tick("Biodiversa")
    expect(container.querySelector("[data-worksite-detail]")?.textContent).toBe("Sin plan")
  })

  it("acorta un nombre largo, pero el nombre completo queda en el título", () => {
    const { container } = tick("Oficina Central de Operaciones")
    expect(container.querySelector("title")?.textContent).toBe("Oficina Central de Operaciones")
    expect(container.textContent).toContain("Oficina Central…")
    expect(container.querySelector("[data-worksite-detail]")?.textContent).toBe("2 de 8")
  })
})

describe("Avance por objetivo", () => {
  const unassigned = { category: "Sin objetivo asignado", unassigned: true, scheduled: 4, executed: 1, percent: 25 }
  function charts(categoryBreakdown: React.ComponentProps<typeof PdtpDashboardCharts>["categoryBreakdown"]) {
    return render(<PdtpDashboardCharts monthlyTrend={[]} worksiteCompliance={[]} categoryBreakdown={categoryBreakdown} operationalHref="/x" />)
  }

  it("respeta el orden de los objetivos y deja sin objetivo al final, sin cortar nombres", () => {
    const { container } = charts([
      { category: "Primer objetivo del programa", scheduled: 4, executed: 1, percent: 25 },
      { category: "Segundo objetivo", scheduled: 4, executed: 4, percent: 100 },
      unassigned,
    ])
    const names = [...container.querySelectorAll("ol li > span:first-child")]
    expect(names.map((node) => node.textContent)).toEqual(["Primer objetivo del programa", "Segundo objetivo", "Sin objetivo asignado"])
    expect(names[0]!.className).not.toContain("truncate")
  })

  it("no se muestra si ninguna actividad tiene objetivo", () => {
    expect(charts([unassigned]).container.textContent).not.toContain("Avance por objetivo")
  })
})
