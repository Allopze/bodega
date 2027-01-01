import { describe, expect, it } from "vitest"
import { DEFAULT_PORTAL_BLOCKS, normalizePortalBlocks, PORTAL_BLOCK_GROUPS, PORTAL_BLOCKS, PORTAL_SECTIONS, sectionsFor } from "./blocks"
import { availabilityByWorksite, daysOfMonth, recentMonths } from "./operation-view"

describe("los bloques del portal", () => {
  it("lo que nadie ha elegido no sale: de partida va sólo lo que el portal ya mostraba", () => {
    expect(DEFAULT_PORTAL_BLOCKS).toEqual(["equipos", "documentos", "mantencion", "informes"])
  })
  it("todos se pueden elegir y todos tienen dónde mostrarse", () => {
    expect(PORTAL_BLOCK_GROUPS.flatMap((group) => group.blocks)).toEqual([...PORTAL_BLOCKS])
    const inSections = PORTAL_SECTIONS.flatMap((section) => section.blocks as readonly string[])
    expect(PORTAL_BLOCKS.filter((block) => !inSections.includes(block))).toEqual(["documentos", "mantencion"])
  })
  it("sin «Equipos» no quedan sus documentos ni su mantención; lo desconocido se ignora", () => {
    expect(normalizePortalBlocks(["mantencion", "documentos", "uso", "inventado", "uso"])).toEqual(["uso"])
    expect(sectionsFor(["uso", "cursos"]).map((section) => section.key)).toEqual(["operacion", "personal"])
  })
})

describe("la disponibilidad del mes", () => {
  const NOW = new Date("2026-06-11T04:00:00Z") // 11 de junio a las 00:00 en Chile
  const days = daysOfMonth("2026-06", "2026-06-10")
  const base = { days, now: NOW, isExcludedDay: () => false }
  const span = { vehicleId: "v1", worksiteName: "Cholguán", validFrom: "2026-01-01", validTo: null }
  const interval = (status: string, from: string, to: string | null) => ({ vehicleId: "v1", status, startedAt: `${from}T04:00:00Z`, endedAt: to && `${to}T04:00:00Z` })

  it("cuenta hasta hoy y no el resto del mes", () => {
    expect(days).toHaveLength(10)
    expect(availabilityByWorksite({ ...base, spans: [span], intervals: [interval("operativo", "2026-05-01", "2026-06-03"), interval("reparacion", "2026-06-03", "2026-06-05"), interval("operativo", "2026-06-05", null)] }))
      .toEqual([{ worksiteName: "Cholguán", equipment: 1, percent: 80, stoppedDays: 2, partial: false }])
  })
  it("de un equipo que llegó a mitad de mes cuentan sus días con el mandante", () => {
    const intervals = [interval("reparacion", "2026-05-01", "2026-06-06"), interval("operativo", "2026-06-06", null)]
    expect(availabilityByWorksite({ ...base, spans: [{ ...span, validFrom: "2026-06-06" }], intervals })[0]).toMatchObject({ percent: 100, stoppedDays: 0 })
  })
  it("sin historial no inventa un 100 %, y con poco lo avisa", () => {
    expect(availabilityByWorksite({ ...base, spans: [span], intervals: [] })[0]).toMatchObject({ percent: null, partial: false })
    expect(availabilityByWorksite({ ...base, spans: [span], intervals: [interval("operativo", "2026-06-08", null)] })[0]).toMatchObject({ percent: 100, partial: true })
  })
  it("los días de uso personal no cuentan", () => {
    const intervals = [interval("reparacion", "2026-06-01", "2026-06-03"), interval("operativo", "2026-06-03", null)]
    expect(availabilityByWorksite({ ...base, spans: [span], intervals, isExcludedDay: (_id, day) => day <= "2026-06-02" })[0]).toMatchObject({ percent: 100 })
  })
  it("ofrece los últimos seis meses, también al cruzar el año", () => {
    expect(recentMonths("2027-01-01")).toEqual(["2027-01", "2026-12", "2026-11", "2026-10", "2026-09", "2026-08"])
  })
})
