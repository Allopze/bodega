import { describe, expect, it } from "vitest"
import { barControlValues, filterChips, frequencyInBar } from "./filter-chips"
import { parseLookerFilters } from "./filters"
import type { LookerOptions, ResolvedCrossFilters, ResolvedEquipment } from "./types"

const TODAY = "2026-11-30"

const OPTIONS: LookerOptions = {
  worksites: [{ id: "ws-1", name: "Teno" }, { id: "ws-2", name: "Arauco" }],
  equipment: [
    {
      id: "v-1", code: "KA-143", plate: "SJFC-66", label: "KA-143 · SJFC-66", worksiteId: "ws-1", worksiteName: "Teno",
      typeName: "Camión", unit: "km", scheduleId: "s-1", scheduleName: "Camiones", intervals: [10_000, 40_000], frequency: 40_000,
    },
  ],
  frequencies: [{ value: 40_000, unit: "km", label: "40.000 km" }],
}

const EQUIPMENT: ResolvedEquipment = {
  id: "v-1", code: "KA-143", plate: "SJFC-66", label: "KA-143 · SJFC-66", worksiteId: "ws-1", worksiteName: "Teno",
  unit: "km", intervals: [40_000], frequency: 40_000,
}

const NO_CROSS: ResolvedCrossFilters = {}

function chipsOf(params: Record<string, string>, cross: ResolvedCrossFilters = NO_CROSS, options: LookerOptions = OPTIONS) {
  return filterChips(parseLookerFilters(params, TODAY), options, cross)
}

const inBar = (chips: ReturnType<typeof chipsOf>) => chips.filter((chip) => chip.inBar).map((chip) => chip.key)
const visible = (chips: ReturnType<typeof chipsOf>) => chips.filter((chip) => !chip.inBar).map((chip) => chip.key)

describe("chips con `inBar`: lo que el control de la barra ya nombra no se repite", () => {
  it("la faena, el equipo y la frecuencia únicos que el control nombra van `inBar` en Correctivo y Preventivo", () => {
    for (const pestana of ["correctivo", "preventivo"]) {
      const chips = chipsOf({ pestana, faena: "ws-1", equipo: "v-1", frecuencia: "40000" })
      expect(inBar(chips), pestana).toEqual(["faena:ws-1", "equipo:v-1", "frecuencia:40000"])
      expect(visible(chips), pestana).toEqual([])
      // Siguen siendo filtros: la barra los cuenta para «Borrar filtros».
      expect(chips, pestana).toHaveLength(3)
    }
  })

  it("en Planificación la faena y el equipo van `inBar`, pero la frecuencia (en «Más filtros») sigue en «Filtros activos»", () => {
    const chips = chipsOf({ pestana: "planificacion", faena: "ws-1", equipo: "v-1", frecuencia: "40000" })
    expect(inBar(chips)).toEqual(["faena:ws-1", "equipo:v-1"])
    expect(visible(chips)).toEqual(["frecuencia:40000"])
  })

  it("el estado y la fecha de Planificación no tienen control a la vista: sin marca", () => {
    const chips = chipsOf({ pestana: "planificacion", faena: "ws-1", estado: "vencida", fecha_hasta: "2026-12-30" })
    expect(inBar(chips)).toEqual(["faena:ws-1"])
    expect(visible(chips)).toEqual(["estado:vencida", "fecha"])
  })

  it("con varias faenas el control dice «2 seleccionados»: los chips son lo único que nombra cada una, sin marca", () => {
    const chips = chipsOf({ pestana: "correctivo", faena: "ws-1,ws-2" })
    expect(inBar(chips)).toEqual([])
    expect(visible(chips)).toEqual(["faena:ws-1", "faena:ws-2"])
  })

  it("un id que ya no está entre las opciones se queda como chip («Faena inactiva»): el control mostraría el id crudo", () => {
    const chips = chipsOf({ pestana: "correctivo", faena: "ws-9", equipo: "v-9" })
    expect(inBar(chips)).toEqual([])
    expect(chips.map((chip) => chip.displayValue)).toEqual(["Faena inactiva", "Equipo inactivo"])
  })

  it("una frecuencia sin opción conocida tampoco se da por visible", () => {
    expect(inBar(chipsOf({ pestana: "correctivo", frecuencia: "500" }))).toEqual([])
  })

  it("un filtro cruzado (un clic en un gráfico) nunca va `inBar`: sigue en «Filtros activos» aunque el control lo refleje", () => {
    const chips = chipsOf({ pestana: "correctivo", faena: "ws-1" }, {
      equipment: EQUIPMENT,
      work: { id: "ot:1", label: "OT-0001", equipmentId: "v-1", worksiteId: "ws-1" },
      conductor: { key: "juan", label: "Juan" },
      month: { key: "2026-10", label: "octubre 2026" },
      worksite: { id: "ws-1", name: "Teno" },
      mechanic: { key: "mec", label: "Mecánico" },
    })
    // La faena manual y la cruzada son la misma: el control tiene un solo valor y la nombra.
    expect(inBar(chips)).toEqual(["faena:ws-1"])
    expect(visible(chips)).toEqual(["x_equipo:v-1", "x_ot:ot:1", "x_conductor:juan", "x_mes:2026-10", "x_mecanico:mec"])
  })

  it("el clic del equipo mueve la faena y la frecuencia del control: un valor manual distinto deja de ser el único y pierde la marca", () => {
    const chips = chipsOf({ pestana: "preventivo", faena: "ws-2", frecuencia: "40000" }, { equipment: EQUIPMENT })
    // Faena del control: ws-2 (manual) + ws-1 (derivada del equipo) = «2 seleccionados».
    expect(inBar(chips)).toEqual(["frecuencia:40000"])
    expect(visible(chips)).toEqual(["faena:ws-2", "x_equipo:v-1"])
  })

  it("un valor manual y su equivalente cruzado se muestran una vez, y es el que va `inBar`", () => {
    const chips = chipsOf({ pestana: "correctivo", equipo: "v-1" }, { equipment: EQUIPMENT })
    expect(chips.map((chip) => chip.key)).toEqual(["equipo:v-1"])
    expect(chips[0]?.inBar).toBe(true)
  })

  it("sin ningún filtro no hay chips", () => {
    expect(chipsOf({ pestana: "planificacion" })).toEqual([])
  })
})

describe("barControlValues y frequencyInBar", () => {
  it("el equipo cruzado aporta su faena y su frecuencia a los controles, sin repetir lo manual", () => {
    const filters = parseLookerFilters({ pestana: "preventivo", faena: "ws-1", equipo: "v-1", frecuencia: "40000" }, TODAY)
    expect(barControlValues(filters, { equipment: EQUIPMENT })).toEqual({ worksites: ["ws-1"], equipment: ["v-1"], frequencies: ["40000"] })
  })

  it("la frecuencia es un control de la barra sólo en Correctivo y Preventivo", () => {
    expect(["hoy", "planificacion", "correctivo", "preventivo"].map((tab) => frequencyInBar(tab as "hoy"))).toEqual([false, false, true, true])
  })
})
