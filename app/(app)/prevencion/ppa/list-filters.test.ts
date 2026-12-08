import { describe, expect, it } from "vitest"
import { buildPpaDetailHref, buildPpaListFilters, buildPpaListHref, readPpaListFilterState, readPpaListPage, readPpaReturnHref } from "./list-filters"

describe("PPA list URL context", () => {
  it("serializes an active filtered page into a shareable return URL", () => {
    expect(buildPpaListHref({
      estado: "pendientes",
      resultado: "detenido",
      worksiteId: "north",
      search: "  Andrea  ",
      dateFrom: "2026-07-01",
      dateTo: "2026-07-15",
    }, 3)).toBe("/prevencion/ppa?estado=pendientes&resultado=detenido&worksiteId=north&search=Andrea&dateFrom=2026-07-01&dateTo=2026-07-15&page=3")
  })

  it("restores safe state from URL values and rejects malformed pagination or dates", () => {
    const query = {
      estado: "pendientes",
      worksiteId: "north",
      search: "riesgo",
      dateFrom: "2026-07-01",
      dateTo: "not-a-date",
      page: "0",
    }

    expect(readPpaListFilterState(query)).toEqual({
      estado: "pendientes",
      resultado: "",
      worksiteId: "north",
      search: "riesgo",
      dateFrom: "2026-07-01",
      dateTo: "",
    })
    expect(readPpaListPage(query)).toBe(1)
  })

  it("carries the list context into a detail and only accepts a PPA return URL", () => {
    const state = { estado: "pendientes", resultado: "", worksiteId: "north", search: "", dateFrom: "", dateTo: "" }
    expect(buildPpaDetailHref("ppa-1", state)).toBe("/prevencion/ppa/ppa-1?returnTo=%2Fprevencion%2Fppa%3Festado%3Dpendientes%26worksiteId%3Dnorth")
    expect(readPpaReturnHref("/prevencion/ppa?estado=pendientes")).toBe("/prevencion/ppa?estado=pendientes")
    expect(readPpaReturnHref("https://untrusted.example")).toBe("/prevencion/ppa")
  })

  it("M17: «Sólo trabajos detenidos» es el resultado y se combina con la pestaña del flujo", () => {
    // Antes el chip escribía `estado=detenido`: contaba `resultado` y filtraba
    // `estado` (15 contra 6) y pisaba la pestaña. Ahora son dos parámetros.
    const state = readPpaListFilterState({ estado: "autorizado", resultado: "detenido" })
    expect(state).toMatchObject({ estado: "autorizado", resultado: "detenido" })
    expect(buildPpaListFilters(state)).toMatchObject({ estado: "autorizado", resultado: "detenido" })
    expect(buildPpaListHref(state)).toBe("/prevencion/ppa?estado=autorizado&resultado=detenido")
  })

  it("M17: un enlace viejo con `estado=detenido` sigue significando «sólo detenidos», sin pestaña", () => {
    expect(readPpaListFilterState({ estado: "detenido" })).toMatchObject({ estado: "", resultado: "detenido" })
  })

  it("M17: sólo acepta el resultado que la lista sabe filtrar", () => {
    expect(readPpaListFilterState({ resultado: "cualquiera" }).resultado).toBe("")
    expect(buildPpaListFilters({ ...readPpaListFilterState({}) }).resultado).toBeUndefined()
  })
})
