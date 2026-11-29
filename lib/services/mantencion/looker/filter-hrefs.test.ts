import { describe, expect, it } from "vitest"
import { TAB_CARRY_PARAMS, tabHref } from "./filter-hrefs"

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

  it("«Hoy» sigue sin `pestana` y con el equipo en la URL", () => {
    expect(tabHref(PANEL, "hoy", { equipo: "v-1" })).toBe(`${PANEL}?equipo=v-1`)
  })
})
