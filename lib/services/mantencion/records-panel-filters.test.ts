import { describe, expect, it } from "vitest"
import {
  RECORD_FILTER_PARAMS, advancedFilterCount, compactSearchKey, hasRecordFilters, parseRecordFilters, parseRecordListContext, parseRecordQuery, recordDetailHref,
  correctionHref, recordFiltersToParams, recordListHref, recordQueryToParams,
} from "./records-filters"

describe("filtros de Registros en la URL", () => {
  it("los parámetros fuera de las listas cerradas se descartan en vez de filtrar por algo que no existe", () => {
    expect(parseRecordFilters({ tipo: "X", estado: "borrado", alerta: "otra", hecho: "x:1", desde: "ayer", orden: "evil" })).toEqual({})
  })

  it("lee cada filtro, con el primer valor si llega repetido", () => {
    const filters = parseRecordFilters({
      faena: "ws-1", tipo: "C", equipo: " KA-135 ", hecho: "u:user-1", registro: "user-2", desde: "2026-10-01", hasta: ["2026-10-31", "2026-11-30"],
      estado: "anulado", revision: "observado", alerta: "salto", situacion: "en_taller",
    })
    expect(filters).toEqual({
      worksiteId: "ws-1", kind: "C", equipment: "KA-135", executor: "u:user-1", registeredBy: "user-2", from: "2026-10-01", to: "2026-10-31",
      status: "anulado", review: "observado", alert: "salto", situation: "en_taller",
    })
    // Ida y vuelta: lo que se escribe en la URL se lee igual.
    expect(parseRecordFilters(Object.fromEntries(recordFiltersToParams(filters)))).toEqual(filters)
  })

  it("orden, sentido y página: la fecha parte de lo más reciente y el resto de la A a la Z", () => {
    expect(parseRecordQuery({ orden: "folio", dir: "desc", page: "3" })).toMatchObject({ sort: "folio", dir: "desc", page: 3 })
    expect(parseRecordQuery({})).toMatchObject({ sort: "fecha", dir: "desc", page: 1 })
    expect(parseRecordQuery({ orden: "equipo" })).toMatchObject({ sort: "equipo", dir: "asc" })
    expect(parseRecordQuery({ orden: "evil", page: "-4" })).toMatchObject({ sort: "fecha", dir: "desc", page: 1 })
  })

  it("el contador de «Más filtros» sólo cuenta los secundarios, y la revisión no: tiene sus pestañas", () => {
    expect(advancedFilterCount({ kind: "P", equipment: "KA", from: "2026-10-01" })).toBe(0)
    expect(advancedFilterCount({ registeredBy: "u", status: "vigente", review: "pendiente", alert: "salto", situation: "en_taller" })).toBe(4)
    expect(advancedFilterCount({ review: "pendiente" })).toBe(0)
    expect(hasRecordFilters({})).toBe(false)
    expect(hasRecordFilters({ kind: "P" })).toBe(true)
  })

  it("«Limpiar filtros» suelta los filtros de la barra pero no la revisión ni el orden", () => {
    expect(RECORD_FILTER_PARAMS).not.toContain("revision")
    expect(RECORD_FILTER_PARAMS).not.toContain("orden")
    expect(RECORD_FILTER_PARAMS).toEqual(expect.arrayContaining(["faena", "tipo", "equipo", "hecho", "registro", "desde", "hasta", "estado", "alerta", "situacion"]))
  })
})

describe("clave de búsqueda por folio, código o patente", () => {
  it("deja sólo letras y números en minúscula: sin guiones, espacios, signos ni tildes", () => {
    expect(compactSearchKey("MP-STF-0147")).toBe("mpstf0147")
    expect(compactSearchKey(" ka 91 ")).toBe("ka91")
    expect(compactSearchKey("KA-91 · BCDF-12")).toBe("ka91bcdf12")
    expect(compactSearchKey("Ká–91")).toBe("ka91")
    expect(compactSearchKey("OT_BIO.0001")).toBe("otbio0001")
  })

  it("dos escrituras del mismo folio o equipo dan la misma clave", () => {
    expect(compactSearchKey("mp-stf-0147")).toBe(compactSearchKey("MP STF 0147"))
    expect(compactSearchKey("ka91")).toBe(compactSearchKey("KA-91"))
  })

  it("una búsqueda de sólo signos queda vacía: quien llama no la trata como «cualquier cosa»", () => {
    expect(compactSearchKey("-- ·")).toBe("")
    expect(compactSearchKey("%_")).toBe("")
  })
})

describe("fechas de los filtros de Registros", () => {
  it("descarta una fecha que el calendario no tiene en vez de pasarla cruda a SQL", () => {
    expect(parseRecordFilters({ desde: "2026-02-31", hasta: "2026-13-01" })).toEqual({})
    expect(parseRecordFilters({ desde: "2026-02-28", hasta: "2028-02-29" })).toEqual({ from: "2026-02-28", to: "2028-02-29" })
    expect(parseRecordFilters({ desde: "2027-02-29" })).toEqual({})
  })
})

describe("la lista que viaja al detalle (?lista=)", () => {
  it("la misma lista produce el mismo texto: lo que ya es el valor por omisión no se escribe", () => {
    expect(recordQueryToParams(parseRecordQuery({})).toString()).toBe("")
    expect(recordQueryToParams(parseRecordQuery({ orden: "fecha", dir: "desc" })).toString()).toBe("")
    expect(recordQueryToParams(parseRecordQuery({ orden: "folio" })).toString()).toBe("orden=folio")
    expect(recordQueryToParams(parseRecordQuery({ orden: "folio", dir: "desc", revision: "pendiente", tipo: "P", page: "4" })).toString())
      .toBe("tipo=P&revision=pendiente&orden=folio&dir=desc")
  })

  it("«Por revisar» se ordena por alerta si nadie eligió otro orden; el orden elegido manda y viaja", () => {
    expect(parseRecordQuery({ revision: "pendiente" })).toMatchObject({ sort: "alerta", dir: "desc" })
    expect(parseRecordQuery({ revision: "observado" })).toMatchObject({ sort: "fecha", dir: "desc" })
    expect(parseRecordQuery({ revision: "todos" })).toMatchObject({ sort: "fecha", dir: "desc" })
    expect(parseRecordQuery({ revision: "pendiente", orden: "fecha" })).toMatchObject({ sort: "fecha", dir: "desc" })
    expect(parseRecordQuery({ orden: "alerta" })).toMatchObject({ sort: "alerta", dir: "desc" })
    // Lo que ya es el valor por omisión de la pestaña no se escribe; lo elegido, sí.
    expect(recordQueryToParams(parseRecordQuery({ revision: "pendiente" })).toString()).toBe("revision=pendiente")
    expect(recordQueryToParams(parseRecordQuery({ revision: "pendiente", orden: "fecha" })).toString()).toBe("revision=pendiente&orden=fecha")
    expect(recordQueryToParams(parseRecordQuery({ revision: "pendiente", orden: "alerta", dir: "asc" })).toString()).toBe("revision=pendiente&dir=asc")
    expect(recordQueryToParams(parseRecordQuery({ orden: "alerta" })).toString()).toBe("orden=alerta")
    // La lista que viaja al detalle se vuelve a leer igual: anterior y siguiente siguen el orden de la cola.
    expect(parseRecordListContext({ lista: "revision=pendiente" })?.query).toMatchObject({ sort: "alerta", dir: "desc" })
  })

  it("el enlace al detalle lleva la lista; la lista vacía también viaja", () => {
    expect(recordDetailHref("rec 1", null)).toBe("/mantencion/registros/rec%201")
    expect(recordDetailHref("rec-1", "")).toBe("/mantencion/registros/rec-1?lista=")
    expect(recordDetailHref("rec-1", "revision=pendiente&tipo=P")).toBe("/mantencion/registros/rec-1?lista=revision%3Dpendiente%26tipo%3DP")
  })

  it("lee la lista de la URL con las mismas reglas de la lista: lo que no se entiende no se reenvía", () => {
    expect(parseRecordListContext({})).toBeNull()
    expect(parseRecordListContext({ lista: "" })).toEqual({ query: parseRecordQuery({}), listQuery: "" })
    const context = parseRecordListContext({ lista: "revision=pendiente&tipo=X&orden=evil&page=7&otro=1" })
    expect(context?.query.filters).toEqual({ review: "pendiente" })
    expect(context?.listQuery).toBe("revision=pendiente")
    expect(parseRecordListContext({ lista: ["tipo=C", "tipo=P"] })?.listQuery).toBe("tipo=C")
  })

  it("«Volver a la lista» cae en la página donde estaba el registro", () => {
    expect(recordListHref("revision=todos", null)).toBe("/mantencion/registros?revision=todos")
    expect(recordListHref("revision=pendiente", 3)).toBe("/mantencion/registros?revision=pendiente")
    expect(recordListHref("revision=pendiente", 25)).toBe("/mantencion/registros?revision=pendiente")
    expect(recordListHref("revision=pendiente", 26)).toBe("/mantencion/registros?revision=pendiente&page=2")
    expect(recordListHref("revision=todos", 80)).toBe("/mantencion/registros?revision=todos&page=4")
  })

  it("«Todos» no es un filtro: sin pestaña explícita la lista del detalle vuelve a «Todos», no a «Por revisar» (UI-REG-1)", () => {
    // Quien llega desde «Todos» tiene una lista sin `revision` en sus filtros: el destino tiene que decirla.
    expect(recordListHref("", null)).toBe("/mantencion/registros?revision=todos")
    expect(recordListHref("", 80)).toBe("/mantencion/registros?revision=todos&page=4")
    expect(recordListHref("tipo=C", null)).toBe("/mantencion/registros?tipo=C&revision=todos")
    // Con su pestaña, no se toca.
    expect(recordListHref("revision=observado&tipo=C", null)).toBe("/mantencion/registros?revision=observado&tipo=C")
  })

  it("el enlace de «Crear registro corregido» lleva la OT del registro cuando la tiene (UI-APP-11)", () => {
    expect(correctionHref("rec-1", "ot-9")).toBe("/m/mantencion?corregir=rec-1&ot=ot-9")
    expect(correctionHref("rec-1", null)).toBe("/m/mantencion?corregir=rec-1")
  })
})
