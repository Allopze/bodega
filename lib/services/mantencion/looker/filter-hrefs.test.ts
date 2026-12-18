import { describe, expect, it } from "vitest"
import { TAB_CARRY_PARAMS, tabHref, widerPeriodAction } from "./filter-hrefs"

/**
 * UI-PAN-12: el equipo elegido viaja al cambiar de pestaña (en «Hoy» y en las otras tres), igual que la unidad, el
 * período y la faena. La frecuencia, los filtros cruzados, la página, el estado de Planificación y la ficha se quedan.
 */
const PANEL = "/mantencion/panel"
const queryOf = (href: string) => new URLSearchParams(href.split("?")[1])

describe("tabHref · el equipo viaja entre pestañas (UI-PAN-12)", () => {
  it("incluye `equipo` en los parámetros que se conservan, después de la faena", () => {
    expect(TAB_CARRY_PARAMS).toEqual(["unidad", "desde", "hasta", "faena", "equipo"])
  })

  it("lleva el equipo elegido en «Hoy» y en las tres pestañas Looker", () => {
    const current = { unidad: "h", desde: "2026-01-01", hasta: "2026-10-31", faena: "ws-1", equipo: "v-1" }
    for (const tab of ["hoy", "planificacion", "correctivo", "preventivo"] as const) {
      const params = queryOf(tabHref(PANEL, tab, current))
      expect(params.get("equipo"), tab).toBe("v-1")
      expect(params.get("faena"), tab).toBe("ws-1")
    }
  })

  it("con varios equipos (`equipo=a,b` de la barra) viajan igual, sin partirlos", () => {
    const params = queryOf(tabHref(PANEL, "correctivo", { equipo: "v-1,v-2" }))
    expect(params.get("equipo")).toBe("v-1,v-2")
  })

  it("un equipo repetido (`?equipo=a&equipo=b`) sigue repetido y los vacíos no viajan", () => {
    const href = tabHref(PANEL, "preventivo", { equipo: ["v-1", "", "v-2"] })
    expect(queryOf(href).getAll("equipo")).toEqual(["v-1", "v-2"])
    expect(tabHref(PANEL, "hoy", { equipo: "" })).toBe(PANEL)
  })

  it("no lleva la frecuencia, los filtros cruzados, la página, el estado ni la ficha", () => {
    const current = {
      equipo: "v-1", frecuencia: "40000", page: "3", estado: "vencida", fecha_hasta: "2026-12-27",
      ficha: "v-1", pauta: "h:1", x_equipo: "v-1", x_ot: "ot:1", x_check: "h:1", x_mes: "2026-10",
    }
    for (const tab of ["planificacion", "correctivo", "preventivo"] as const) {
      expect([...queryOf(tabHref(PANEL, tab, current)).keys()], tab).toEqual(["pestana", "equipo"])
    }
    // «Hoy» no lleva `pestana`: sólo queda el equipo.
    expect([...queryOf(tabHref(PANEL, "hoy", current)).keys()]).toEqual(["equipo"])
  })

  it("«Hoy» es de selección única: de varias faenas o equipos sólo viaja el primero (SIM-PAN-5)", () => {
    const params = queryOf(tabHref(PANEL, "hoy", { faena: "ws-1,ws-2", equipo: ["v-1,v-2", "v-3"], unidad: "h" }))
    expect(params.getAll("faena")).toEqual(["ws-1"])
    expect(params.getAll("equipo")).toEqual(["v-1"])
    expect(params.get("unidad")).toBe("h")
    // Las otras pestañas conservan la selección múltiple.
    expect(queryOf(tabHref(PANEL, "correctivo", { faena: "ws-1,ws-2" })).get("faena")).toBe("ws-1,ws-2")
  })

  it("«Hoy» sigue sin `pestana` y con el equipo en la URL", () => {
    expect(tabHref(PANEL, "hoy", { equipo: "v-1" })).toBe(`${PANEL}?equipo=v-1`)
  })
})

// Crítica 2026-12-01 (R2): cada vacío por período ofrece un rango más amplio que conserva faena y equipo.
describe("widerPeriodAction · el vacío por período ofrece un rango más amplio", () => {
  const TODAY = "2026-12-01"
  const params = (query: string) => new URLSearchParams(query)

  it("con el mes en curso ofrece los últimos 30 días y conserva pestaña, faena y equipo", () => {
    const action = widerPeriodAction("/mantencion/panel", params("pestana=preventivo&desde=2026-12-01&hasta=2026-12-31&faena=f1&equipo=e1&page=3&x_mes=2026-12"), { from: "2026-12-01", to: "2026-12-31" }, TODAY)
    expect(action?.label).toBe("Ver últimos 30 días")
    const next = new URL(action!.href, "http://x").searchParams
    expect(Object.fromEntries(next)).toEqual({ pestana: "preventivo", desde: "2026-11-02", hasta: "2026-12-01", faena: "f1", equipo: "e1" })
  })

  it("ya en los últimos 30 días ofrece los 90; con 90 o más, nada", () => {
    expect(widerPeriodAction("/p", params(""), { from: "2026-11-02", to: "2026-12-01" }, TODAY)).toEqual({ label: "Ver últimos 90 días", href: "/p?desde=2026-09-03&hasta=2026-12-01" })
    expect(widerPeriodAction("/p", params(""), { from: "2026-09-01", to: "2026-12-01" }, TODAY)).toBeNull()
  })

  it("un mes pasado no cubre los últimos 30 días: los ofrece", () => {
    expect(widerPeriodAction("/p", params("desde=2026-10-01&hasta=2026-10-31"), { from: "2026-10-01", to: "2026-10-31" }, TODAY)?.label).toBe("Ver últimos 30 días")
  })
})
