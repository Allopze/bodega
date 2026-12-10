// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { LookerContext, PlanningData, PlanningRow } from "@/lib/services/mantencion/looker/types"
import type { MantViewer } from "@/lib/services/mantencion/access"

const data = vi.hoisted(() => ({ load: vi.fn(), search: { current: "pestana=planificacion" }, nextThreshold: 0.15 }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/panel",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(data.search.current),
}))
vi.mock("@/lib/services/mantencion/looker/work-data", () => ({ loadPlanningTabData: data.load }))
// El umbral de «Próxima» es el ajuste `mant.next_threshold_pct`: el server component lo lee y lo pasa a la tira de
// cifras y a las barras. Aquí se fija para no depender de la base; una prueba lo mueve para ver el texto cambiar.
vi.mock("@/lib/settings/maintenance", () => ({ getMantNextThreshold: async () => data.nextThreshold }))

import { PlanificacionTab } from "./planificacion-tab"

const VIEWER = { userId: "u-1", email: null, permissions: ["mant:records:view_all"], worksiteIds: [], isGlobal: true } as unknown as MantViewer
const contextOf = (overrides: Record<string, unknown> = {}) => ({
  filters: {
    tab: "planificacion", unit: "km", from: "2026-11-01", to: "2026-11-30", requestedFrom: "2026-11-01", requestedTo: "2026-11-30", invalidPeriod: false,
    worksiteIds: [], equipmentIds: [], frequencies: [], page: 1, cross: {}, planningState: null, dateField: "proxima", dateFrom: null, dateTo: null,
    invalidDateRange: false, ...overrides,
  },
  options: { worksites: [], equipment: [], frequencies: [] },
  cross: {},
}) as unknown as LookerContext

function planningRow(overrides: Partial<PlanningRow> = {}): PlanningRow {
  return {
    vehicleId: "v-1", code: "KA-135", plate: "RBYD98", label: "KA-135 · RBYD98", typeName: "Camión", worksiteId: "ws-1", worksiteName: "Cabrero", unit: "km",
    scheduleName: "Camiones y tractos", intervals: [10_000], frequency: 10_000, lastDate: "2026-03-10", programmed: 10_000, real: 10_350, current: 15_000, next: 20_000,
    delta: -350, remaining: 5_000, base: 10_000, state: "al_dia", declared: false, evidence: null, manual: false, manualReason: null, covered: 10_000, milestoneBasis: "pendiente", milestoneToConfirm: false, outOfRange: false,
    dailyUsage: 240, estimatedDate: "2026-12-16", estimateNote: null, ...overrides,
  }
}

function planning(rows: PlanningRow[], overrides: Partial<PlanningData> = {}): PlanningData {
  const counts = { total: rows.length, vencida: 0, proxima: 0, al_dia: rows.length, sin_dato: 0 }
  return { rows, counts, selectedId: null, ...overrides }
}

async function renderTab(context = contextOf()) {
  render(await PlanificacionTab({ context, viewer: VIEWER }))
}

beforeEach(() => {
  data.load.mockReset()
  data.search.current = "pestana=planificacion"
  data.nextThreshold = 0.15
})
afterEach(cleanup)

describe("pestaña Planificación · sin período (PAN4-6)", () => {
  it("el vacío de los dos gráficos dice lo que mide, sin hablar de un período que esta pestaña no tiene", async () => {
    data.load.mockResolvedValue(planning([]))
    await renderTab()
    expect(screen.getByText("Ningún equipo tiene pauta y lectura para calcular lo que le falta.")).toBeTruthy()
    expect(screen.getByText("No hay mantenciones con lectura programada y real.")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/en el período/i)
  })

  it("la pregunta de cada sección dice qué mide; la leyenda de la barra va al gráfico de faltantes (UI-PAN-14)", async () => {
    data.load.mockResolvedValue(planning([]))
    await renderTab()
    // El detalle por equipo dice en una línea de dónde sale la fecha estimada (crítica P2, 2026-12-01).
    expect(screen.getByText("La fecha estimada sale del uso diario de los últimos 30 días.")).toBeTruthy()
    expect(screen.getByText(/La barra es lo recorrido del intervalo/)).toBeTruthy()
  })

  it("una última mantención lejana se muestra sin la nota de «fuera de rango» al pasar el cursor", async () => {
    data.load.mockResolvedValue(planning([planningRow({ lastDate: "2025-01-15", outOfRange: true })]))
    await renderTab()
    const table = within(screen.getByRole("table", { name: /Detalle por equipo/ }))
    const date = table.getByText("15-01-2025")
    expect(date.getAttribute("title")).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/fuera del rango/)
  })
})

describe("pestaña Planificación · secciones", () => {
  it("responde dos preguntas en un solo panel de gráficos y deja el detalle en su propio panel", async () => {
    data.load.mockResolvedValue(planning([planningRow()]))
    await renderTab()
    expect(screen.getByRole("heading", { level: 2, name: "¿Cuánto le falta a cada equipo?" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "Detalle por equipo" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 3, name: "Avance hacia la próxima mantención" })).toBeTruthy()
    expect(screen.getByRole("heading", { level: 3, name: "¿Se hizo a tiempo la última mantención?" })).toBeTruthy()
    expect(document.querySelectorAll("[data-dashboard-panel]")).toHaveLength(2)
    // La leyenda del gráfico de faltantes es una línea y el título de la sección, sólo para lectores de pantalla.
    expect(screen.getByText("La barra es lo recorrido del intervalo: cuanto más larga, menos falta. La línea marca cuando toca, la marca el 85 % y lo vencido sigue a la derecha.")).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "¿Cuánto le falta a cada equipo?" }).className).toContain("sr-only")
    expect(screen.queryByText(/Clic en un equipo lo filtra/)).toBeNull()
  })

  it("el umbral de «Próxima» sale del ajuste, no de un 15 % fijo (WS3)", async () => {
    data.nextThreshold = 0.2
    data.load.mockResolvedValue(planning([planningRow()]))
    await renderTab()
    expect(screen.getByText("La barra es lo recorrido del intervalo: cuanto más larga, menos falta. La línea marca cuando toca, la marca el 80 % y lo vencido sigue a la derecha.")).toBeTruthy()
    const strip = within(document.querySelector("[data-planning-summary]") as HTMLElement)
    expect(strip.getByText("dentro del 20 % final")).toBeTruthy()
  })

  it("la tira de cifras filtra por estado con enlaces que reemplazan y marca la vigente", async () => {
    data.search.current = "pestana=planificacion&estado=vencida"
    data.load.mockResolvedValue(planning([planningRow({ remaining: -2_000 })], { counts: { total: 3, vencida: 1, proxima: 1, al_dia: 1, sin_dato: 0 } }))
    await renderTab()
    const strip = within(document.querySelector("[data-planning-summary]") as HTMLElement)
    const links = strip.getAllByRole("link")
    expect(links).toHaveLength(5)
    const vencidas = strip.getByRole("link", { name: /Vencidas/ })
    expect(vencidas.getAttribute("aria-current")).toBe("true")
    // Segundo clic sobre la vigente: quita el estado.
    expect(vencidas.getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion")
    expect(strip.getByRole("link", { name: /Próximas/ }).getAttribute("href")).toContain("estado=proxima")
    expect(strip.getByRole("link", { name: /Equipos controlados/ }).getAttribute("href")).toBe("/mantencion/panel?pestana=planificacion")
    expect(strip.getByText("por kilómetros")).toBeTruthy()
    expect(strip.getByText("filtrando")).toBeTruthy()
  })
})

describe("pestaña Planificación · faltantes y «¿a tiempo?»", () => {
  it("cada equipo dice cuánto falta o cuánto lleva vencido; la fecha estimada va en su nombre accesible y su title", async () => {
    data.load.mockResolvedValue(planning([
      planningRow({ vehicleId: "v-1", plate: "AAAA11", code: "KA-1", remaining: -11_801, estimatedDate: "2026-10-09" }),
      planningRow({ vehicleId: "v-2", plate: "BBBB22", code: "KA-2", remaining: 3_144, estimatedDate: "2026-12-16" }),
      planningRow({ vehicleId: "v-3", plate: "CCCC33", code: "KA-3", remaining: 6_000, estimatedDate: null, estimateNote: "El equipo no registra uso en los últimos 30 días" }),
      planningRow({ vehicleId: "v-4", plate: "DDDD44", code: "KA-4", remaining: null, next: null, base: null }),
    ]))
    await renderTab()
    const group = within(screen.getByRole("group", { name: "Avance hacia la próxima mantención por equipo" }))
    expect(group.getAllByRole("button")).toHaveLength(3)
    expect(group.getByText("pasada por 11.801 km")).toBeTruthy()
    expect(group.getByText("faltan 3.144 km")).toBeTruthy()
    // Una sola línea por equipo: la fecha ya no es una segunda línea de la fila, ni hay un «—» fila por fila.
    expect(group.queryByText(/≈/)).toBeNull()
    expect(group.queryByText("—")).toBeNull()
    expect(group.getByRole("button", { name: /KA-1: pasada por 11\.801 km\. Fecha estimada desde ≈ 09-10-2026/ })).toBeTruthy()
    expect(group.getByRole("button", { name: /KA-2: faltan 3\.144 km\. Fecha estimada ≈ 16-12-2026/ }).getAttribute("title")).toBe("KA-135 · RBYD98 · Cabrero · Fecha estimada ≈ 16-12-2026")
    const undated = group.getByRole("button", { name: /KA-3: faltan 6\.000 km\. Sin fecha estimada/ })
    expect(undated.getAttribute("title")).toContain("Sin fecha estimada: El equipo no registra uso en los últimos 30 días")
    // La leyenda sólo avisa de los que no tienen fecha; los sin pauta o lectura ya están en la tira de cifras y no se dibujan.
    expect(screen.getByText(/1 equipo sin fecha estimada\./)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/sin pauta o lectura no aparece/)
    expect(group.queryByText(/DDDD44/)).toBeNull()
  })

  it("«¿a tiempo?» usa los textos de tarde, antes y a tiempo", async () => {
    data.load.mockResolvedValue(planning([
      planningRow({ vehicleId: "v-1", plate: "AAAA11", code: "KA-1", programmed: 400_000, real: 414_394, delta: -14_394, base: 40_000 }),
      planningRow({ vehicleId: "v-2", plate: "BBBB22", code: "KA-2", programmed: 10_000, real: 9_640, delta: 360, base: 10_000 }),
      planningRow({ vehicleId: "v-3", plate: "CCCC33", code: "KA-3", programmed: 10_000, real: 10_050, delta: -50, base: 10_000 }),
    ]))
    await renderTab()
    const group = within(screen.getByRole("group", { name: /Diferencia entre cuando tocaba y cuando se hizo/ }))
    expect(group.getByRole("button", { name: "KA-1: 14.394 km tarde" })).toBeTruthy()
    expect(group.getByRole("button", { name: "KA-2: 360 km antes" })).toBeTruthy()
    expect(group.getByRole("button", { name: "KA-3: A tiempo" })).toBeTruthy()
    expect(group.getByRole("button", { name: "KA-1: 14.394 km tarde" }).getAttribute("title")).toContain("Tocaba a los 400.000 km y se hizo a los 414.394 km")
  })

  it("en horas habla de horas", async () => {
    data.load.mockResolvedValue(planning([planningRow({ unit: "h", remaining: 80, dailyUsage: 8 })]))
    await renderTab(contextOf({ unit: "h" }))
    expect(screen.getByText(/^Diferencia en horas entre cuando tocaba y cuando se hizo/)).toBeTruthy()
  })
})

/** Los códigos de los botones de un grupo de barras, en el orden en que se dibujan. */
const codesOf = (group: HTMLElement) => within(group).getAllByRole("button").map((button) => button.getAttribute("aria-label")!.split(":")[0])

describe("pestaña Planificación · los dos gráficos son de los mismos equipos", () => {
  const rows = () => [
    // Fuera de orden a propósito: el orden de las filas es el de «Faltantes» (lo más vencido arriba), no el de la magnitud del desvío.
    planningRow({ vehicleId: "v-1", plate: "AAAA11", code: "KA-1", remaining: -2_000, delta: -100 }),
    planningRow({ vehicleId: "v-2", plate: "BBBB22", code: "KA-2", remaining: 1_000, delta: -9_000, base: 10_000 }),
    planningRow({ vehicleId: "v-3", plate: "CCCC33", code: "KA-3", remaining: 4_000, delta: null, programmed: null, real: null }),
    planningRow({ vehicleId: "v-4", plate: "DDDD44", code: "KA-4", remaining: 8_000, delta: 5_000 }),
    // Sin pauta o lectura: no se dibuja en ninguno de los dos.
    planningRow({ vehicleId: "v-5", plate: "EEEE55", code: "KA-5", remaining: null, next: null, base: null, delta: -50_000 }),
  ]
  const groups = () => ({
    remaining: screen.getByRole("group", { name: "Avance hacia la próxima mantención por equipo" }),
    timing: screen.getByRole("group", { name: /Diferencia entre cuando tocaba y cuando se hizo/ }),
  })

  it("mismas filas en el mismo orden; el equipo sin dato ocupa su fila con «Sin dato» y sin barra", async () => {
    data.load.mockResolvedValue(planning(rows()))
    await renderTab()
    const { remaining, timing } = groups()
    expect(codesOf(remaining)).toEqual(["KA-1", "KA-2", "KA-3", "KA-4"])
    expect(codesOf(timing)).toEqual(codesOf(remaining))
    // Con desvío 9.000 en KA-2 y 100 en KA-1, el orden por magnitud habría puesto a KA-2 primero y a KA-3 fuera.
    const noData = within(timing).getByRole("button", { name: "KA-3: Sin dato" })
    expect(noData.textContent).toBe("KA-3Sin dato")
    expect(noData.querySelector("[style]")).toBeNull()
    expect(noData.querySelector(".text-\\[var\\(--color-text-muted\\)\\]")).toBeTruthy()
    expect(within(timing).queryByText(/KA-5/)).toBeNull()
  })

  it("con más de 15 equipos los dos dibujan los mismos 15 primeros y dicen cuántos hay", async () => {
    const many = Array.from({ length: 20 }, (_, i) => planningRow({
      vehicleId: `v-${i}`, plate: `P${String(i).padStart(5, "0")}`, code: `KA-${i + 1}`, remaining: i * 100 - 500, delta: i % 3 === 0 ? null : -(i * 10),
    }))
    data.load.mockResolvedValue(planning(many))
    await renderTab()
    const { remaining, timing } = groups()
    expect(codesOf(remaining)).toHaveLength(15)
    expect(codesOf(timing)).toEqual(codesOf(remaining))
    expect(screen.getByText("15 de 20; ordena por lo que falta.")).toBeTruthy()
    expect(screen.getByText("15 de 20; mismo orden que Faltantes.")).toBeTruthy()
  })

  it("cada fila tiene la misma anatomía y la misma altura mínima en uno y otro", async () => {
    data.load.mockResolvedValue(planning(rows()))
    await renderTab()
    const { remaining, timing } = groups()
    const buttons = [...within(remaining).getAllByRole("button"), ...within(timing).getAllByRole("button")]
    for (const button of buttons) {
      expect(button.className).toContain("min-h-11")
      expect(button.className).toContain("sm:min-h-8")
      // rótulo · pista · cifra
      expect(button.children).toHaveLength(3)
      expect(button.children[1]!.className).toContain("max-w-md")
    }
    // El grupo devuelve el `px-1` de las filas al borde: el rótulo parte en la x del título del gráfico.
    expect(remaining.className).toContain("-mx-1")
    expect(timing.className).toContain("-mx-1")
  })

  it("la alerta «próxima» y «algo tarde» usa el mismo relleno en los dos gráficos", async () => {
    data.load.mockResolvedValue(planning([
      planningRow({ vehicleId: "v-1", code: "KA-1", plate: "AAAA11", remaining: 1_000, base: 10_000, delta: -300, programmed: 10_000, real: 10_300 }),
    ]))
    await renderTab()
    const { remaining, timing } = groups()
    const fillOf = (group: HTMLElement) => {
      const bar = group.querySelector("button [style*='mant-orange']") as HTMLElement
      return [bar.style.background, bar.style.border]
    }
    expect(fillOf(remaining)).toEqual(fillOf(timing))
    expect(fillOf(remaining)[0]).toBe("var(--mant-orange)")
    expect(fillOf(remaining)[1]).toContain("var(--mant-orange-edge)")
    // El texto en alerta sigue siendo la tinta de advertencia (AA), no el relleno.
    expect(within(remaining).getByText("faltan 1.000 km").className).toContain("text-[var(--color-warning-ink)]")
    expect(within(timing).getByText("300 km tarde").className).toContain("text-[var(--color-warning-ink)]")
  })
})

describe("pestaña Planificación · faltantes no satura", () => {
  const overdueWidth = (button: HTMLElement) => parseFloat((button.querySelector("[data-remaining-overdue]") as HTMLElement).style.width)

  it("dos vencidos distintos (36.251 y 30.447 km) dan barras de vencido distintas, proporcionales al mayor", async () => {
    data.load.mockResolvedValue(planning([
      planningRow({ vehicleId: "v-1", code: "KA-1", plate: "AAAA11", remaining: -36_251, base: 40_000 }),
      planningRow({ vehicleId: "v-2", code: "KA-2", plate: "BBBB22", remaining: -30_447, base: 40_000 }),
      planningRow({ vehicleId: "v-3", code: "KA-3", plate: "CCCC33", remaining: -3_625, base: 40_000 }),
    ]))
    await renderTab()
    const group = within(screen.getByRole("group", { name: "Avance hacia la próxima mantención por equipo" }))
    const [first, second, third] = ["KA-1", "KA-2", "KA-3"].map((code) => group.getByRole("button", { name: new RegExp(`^${code}:`) }))
    // El mayor vencido ocupa todo el tramo de la derecha de la línea (30 % de la pista) y los demás, su proporción.
    expect(overdueWidth(first!)).toBeCloseTo(30, 5)
    expect(overdueWidth(second!)).toBeCloseTo(30 * 30_447 / 36_251, 5)
    expect(overdueWidth(second!)).toBeLessThan(overdueWidth(first!))
    expect(overdueWidth(third!)).toBeCloseTo(30 * 3_625 / 36_251, 5)
    // Lo recorrido del intervalo se llena entero hasta la línea (70 %) en las tres.
    for (const button of [first!, second!, third!]) expect((button.querySelector("[data-remaining-done]") as HTMLElement).style.width).toBe("70%")
    expect(first!.textContent).toContain("pasada por 36.251 km")
    expect(second!.textContent).toContain("pasada por 30.447 km")
  })

  it("lo que aún no vence se llena sólo a la izquierda de la línea, sin barra de vencido", async () => {
    data.load.mockResolvedValue(planning([
      planningRow({ vehicleId: "v-1", code: "KA-1", plate: "AAAA11", remaining: 5_000, base: 10_000 }),
    ]))
    await renderTab()
    const button = within(screen.getByRole("group", { name: "Avance hacia la próxima mantención por equipo" })).getByRole("button")
    expect((button.querySelector("[data-remaining-done]") as HTMLElement).style.width).toBe("35%")
    expect(button.querySelector("[data-remaining-overdue]")).toBeNull()
  })
})

describe("pestaña Planificación · detalle por equipo", () => {
  it("una fila por equipo con la patente que abre el historial y un embudo aparte que filtra", async () => {
    data.load.mockResolvedValue(planning([planningRow()]))
    await renderTab()
    const table = within(screen.getByRole("table", { name: /Detalle por equipo/ }))
    // Ocho columnas y «Estado» junto al equipo: «Tocaba a los» y «Se hizo a los» viven dentro de «¿A tiempo?» (crítica P2).
    expect(table.getAllByRole("columnheader").map((th) => th.textContent?.trim())).toEqual(
      ["Equipo", "Estado", "Última mantención", "¿La última fue a tiempo?", "Lectura actual (km)", "Próxima a los (km)", "Faltan (km)", "Fecha estimada"],
    )
    const link = table.getByRole("link", { name: /KA-135/ })
    expect(link.getAttribute("href")).toContain("/mantencion/registros/historicos")
    expect(link.getAttribute("href")).toContain("equipo=v-1")
    // El embudo se explica solo: su `title` repite el nombre accesible.
    expect(table.getByRole("button", { name: "Filtrar el panel por KA-135" }).getAttribute("title")).toBe("Filtrar el panel por KA-135")
    expect(table.getByText("Cada 10.000 km")).toBeTruthy()
    expect(table.getByText("≈ 240 km/día")).toBeTruthy()
    expect(table.getByText("≈ 16-12-2026")).toBeTruthy()
    expect(table.getByText("Última: 350 km tarde")).toBeTruthy()
    expect(table.getByText("Al día")).toBeTruthy()
    expect(screen.getByText("1 equipo")).toBeTruthy()
    // Debajo del veredicto, cuándo tocaba y cuándo se hizo; la celda lo dice entero en su `title`.
    const timing = table.getByText("Última: 350 km tarde").closest("td")!
    expect(timing.textContent).toContain("Tocaba 10.000 · se hizo 10.350")
    expect(timing.getAttribute("title")).toBe("Tocaba a los 10.000 km y se hizo a los 10.350 km")
    // La nota de la sección dice en una línea de dónde sale la fecha, sin explicar la interfaz.
    expect(screen.getByText("La fecha estimada sale del uso diario de los últimos 30 días.")).toBeTruthy()
    expect(document.body.textContent).not.toContain("La patente abre su historial")
  })

  it("las palabras van en sans tenue y las cifras en mono (DESIGN.md)", async () => {
    data.load.mockResolvedValue(planning([
      planningRow({ vehicleId: "v-2", code: "KA-2", lastDate: null, current: null, delta: null, programmed: null, milestoneToConfirm: true, real: 9_000 }),
    ]))
    await renderTab()
    const table = within(screen.getByRole("table", { name: /Detalle por equipo/ }))
    for (const word of ["Sin mantención", "Sin lectura", "Por confirmar"]) {
      const node = table.getByText(word)
      expect(node.closest(".font-mono")).toBeNull()
    }
    expect(table.getByText("Cada 10.000 km").closest(".font-mono")).toBeNull()
    expect(table.getByText("9.000").className).toContain("font-mono")
  })

  it("la tabla lleva la pista de desplazamiento horizontal y la primera columna fija", async () => {
    data.load.mockResolvedValue(planning([planningRow()]))
    await renderTab()
    const region = screen.getByRole("table", { name: /Detalle por equipo/ }).closest("[role=region]")!
    expect(region.getAttribute("data-sticky-col")).toBe("true")
    expect(region.parentElement?.hasAttribute("data-scroll-hint-root")).toBe(true)
  })

  it("un equipo sin estimación muestra «—» con la razón y conserva las marcas de ajuste y declarada", async () => {
    data.load.mockResolvedValue(planning([
      planningRow({ estimatedDate: null, dailyUsage: null, estimateNote: "Sin lecturas suficientes en los últimos 30 días para calcular el uso diario", manual: true, manualReason: "Terreno difícil", declared: true, evidence: "Planilla 2026" }),
    ]))
    await renderTab()
    const table = within(screen.getByRole("table", { name: /Detalle por equipo/ }))
    expect(table.getAllByText("—").some((node) => node.getAttribute("title")?.startsWith("Sin lecturas suficientes"))).toBe(true)
    expect(table.getByText("Salto")).toBeTruthy()
    expect(table.getByText("Declarada")).toBeTruthy()
  })

  it("sin equipos dice qué probar; con un estado sin coincidencias, que lo quite", async () => {
    data.load.mockResolvedValue(planning([]))
    await renderTab()
    expect(screen.getAllByText("Sin equipos por kilómetros con estos filtros").length).toBeGreaterThan(0)
    cleanup()
    data.load.mockResolvedValue(planning([], { counts: { total: 4, vencida: 0, proxima: 0, al_dia: 4, sin_dato: 0 } }))
    await renderTab(contextOf({ planningState: "vencida" }))
    expect(screen.getAllByText("Ningún equipo está en estado «Vencidas»").length).toBeGreaterThan(0)
  })
})
