/**
 * Reglas con que se propone lo manuscrito fuera del encabezado y se cruzan las
 * observaciones con las filas del papel (2026-12-16). Las frases imitan las de
 * los papeles reales de nov–dic 2026; los nombres son inventados.
 */
import { describe, expect, it } from "vitest"
import {
  reportableFragments,
  DETAIL_CONTROL_FIELDS,
  DETAIL_FIELDS,
  EMPTY_DETAIL_VALUES,
  detailInkGated,
  detailReadView,
  matchObservationRows,
  normArea,
  normFreeText,
  normHour,
  normNumber,
  normPersonName,
  observationComment,
  observationsByRow,
  snapArea,
  snapName,
  snapText,
  splitObservations,
  suggestFromDetail,
  type DetailValues,
  type PaperDetailRead,
} from "./detail-read"

const read = (raw: Partial<DetailValues>, ink?: PaperDetailRead["ink"]): Pick<PaperDetailRead, "raw" | "ink"> => ({
  raw: { ...EMPTY_DETAIL_VALUES, ...raw },
  ink: ink ?? null,
})

describe("campos del detalle", () => {
  it("los del control de mantención son los ítems de la plantilla", () => {
    expect(DETAIL_CONTROL_FIELDS).toContain("carga_combustible")
    expect(DETAIL_FIELDS).toEqual(["operador", "area", ...DETAIL_CONTROL_FIELDS, "observaciones", "solucionado"])
  })
})

describe("normalización", () => {
  it("nombres: mayúscula inicial, partículas en minúscula, sin basura", () => {
    expect(normPersonName("JUAN avendaño l.")).toBe("Juan Avendaño L.")
    expect(normPersonName("  pedro   de la  fuente ")).toBe("Pedro de la Fuente")
    expect(normPersonName("Luis 3 Soto")).toBe("Luis Soto")
    expect(normPersonName("null")).toBeNull()
    expect(normPersonName("-")).toBeNull()
    expect(normPersonName("x")).toBeNull()
  })

  it("área: frase con mayúscula inicial", () => {
    expect(normArea("TRANSVERSAL planta")).toBe("Transversal planta")
    expect(normArea("Patio #2")).toBe("Patio #2")
    expect(normArea("N/A")).toBeNull()
  })

  it("números del control: unidades fuera, letras confundidas a dígitos, coma decimal", () => {
    expect(normNumber("34")).toBe("34")
    expect(normNumber("34 lts")).toBe("34")
    expect(normNumber("120 L")).toBe("120")
    expect(normNumber("25O")).toBe("250")
    expect(normNumber("12,5")).toBe("12.5")
    expect(normNumber("abc")).toBeNull()
    expect(normNumber("123456789")).toBeNull()
  })

  it("horas del día como HH:MM", () => {
    expect(normHour("10:30")).toBe("10:30")
    expect(normHour("10.30")).toBe("10:30")
    expect(normHour("1030")).toBe("10:30")
    expect(normHour("830")).toBe("08:30")
    expect(normHour("8")).toBe("08:00")
    expect(normHour("8 hrs")).toBe("08:00")
    expect(normHour("25:00")).toBeNull()
    expect(normHour("10:75")).toBeNull()
    expect(normHour("tarde")).toBeNull()
  })

  it("texto libre: renglones limpios y sin vacíos", () => {
    expect(normFreeText("  Bocina   no funciona \n\n alarma mala ")).toBe("Bocina no funciona\nalarma mala")
    expect(normFreeText("null")).toBeNull()
    expect(normFreeText("x".repeat(3000))?.length).toBe(2000)
  })

  it("el operador se ajusta al registrado cuando falla la letra de un apellido, nunca a otra persona", () => {
    const known = ["Javier Garcés C.", "Javier Garcés Contreras", "Luis Montanares", "Luis Montanares S.", "Juan Avendaño L"]
    expect(snapName("Javier Garrido C.", known)).toBe("Javier Garcés C.")
    expect(snapName("Danilo Garcés C.", known)).toBe("Javier Garcés C.")
    expect(snapName("Luis Montalvara", known)).toBe("Luis Montanares")
    // Otra inicial de apellido es otra persona: queda como se leyó.
    expect(snapName("Luis Orellana S.", known)).toBe("Luis Orellana S.")
    expect(snapName("Pedro Soto", known)).toBe("Pedro Soto")
    expect(snapName("Javier Garces", [])).toBe("Javier Garces")
  })

  it("el área se ajusta con más holgura, pero no si cambian los números", () => {
    const known = ["Transversal", "Transversal Planta", "General Planta", "Planta en general", "CMPC"]
    expect(snapArea("Tranque sal", known)).toBe("Transversal")
    expect(snapArea("Gemomi planta", known)).toBe("General Planta")
    expect(snapArea("Plata en general", known)).toBe("Planta en general")
    expect(snapArea("Bodega", known)).toBe("Bodega")
    expect(snapArea("Patio 2", ["Patio 1"])).toBe("Patio 2")
  })

  it("ajusta a lo conocido con pocas ediciones y deja el valor si dos empatan o ninguno calza", () => {
    expect(snapText("Javier Garces", ["Javier Garcés C.", "Juan Avendaño L."])).toBe("Javier Garcés C.")
    expect(snapText("Juan Aveudaño I", ["Juan Avendaño L.", "Luis Soto"])).toBe("Juan Avendaño L.")
    expect(snapText("Luis Sotu", ["Luis Soto", "Luis Sota"])).toBe("Luis Sotu")
    expect(snapText("Pedro Pérez", ["Juan Avendaño L."])).toBe("Pedro Pérez")
    expect(snapText(null, ["Luis Soto"])).toBeNull()
  })
})

describe("propuesta", () => {
  it("propone operador, área, control, observaciones y solucionado, ajustados a la faena", () => {
    const suggestion = suggestFromDetail(read({
      operador: "javier garces c",
      area: "TRANSVERSAL",
      carga_combustible: "34 lts",
      lavado_hora_1: "10.30",
      faltante_ac_motor: "null",
      observaciones: "Codigo de falla = #522736-4.",
      solucionado: null,
    }), { operators: ["Javier Garcés C."], areas: ["Transversal"] })
    expect(suggestion).toEqual({
      operador: "Javier Garcés C.",
      area: "Transversal",
      controlMantencion: { carga_combustible: "34", lavado_hora_1: "10:30" },
      observaciones: "Codigo de falla = #522736-4.",
      solucionado: null,
    })
  })

  it("lo que el detector dice que no tiene tinta queda en blanco aunque el modelo transcriba algo", () => {
    const gated = detailInkGated(read(
      { operador: "Luis Soto", area: "Patio", carga_combustible: "40", observaciones: "Bocina mala", solucionado: "Se cambió" },
      { operador: true, area: false, control: false, observaciones: true, solucionado: false },
    ))
    expect(gated.operador).toBe("Luis Soto")
    expect(gated.area).toBeNull()
    expect(gated.carga_combustible).toBeNull()
    expect(gated.observaciones).toBe("Bocina mala")
    expect(gated.solucionado).toBeNull()
    // Sin medición (null) no se filtra.
    expect(detailInkGated(read({ area: "Patio" }, { area: null })).area).toBe("Patio")
  })

  it("el estado de la lectura sigue la regla del encabezado", () => {
    const now = Date.parse("2026-12-16T12:00:00Z")
    expect(detailReadView(null, true, now)).toBe("pending")
    expect(detailReadView(null, false, now)).toBe("off")
    expect(detailReadView({ status: "done", attempts: 1, updatedAt: "2026-12-16T11:59:00Z", readerVersion: "x" }, false, now)).toBe("done")
    expect(detailReadView({ status: "failed", attempts: 3, updatedAt: "2026-12-16T11:00:00Z", readerVersion: "x" }, true, now)).toBe("failed")
  })
})

describe("las fallas en las observaciones", () => {
  it("parte por renglón, guion entre espacios, coma y punto, sin romper números ni códigos", () => {
    expect(splitObservations("Falta espejo retrovisor - Cadena de levante más holgada.\nAl echar la parrilla a pecho, esta se devuelve")).toEqual([
      "Falta espejo retrovisor", "Cadena de levante más holgada", "Al echar la parrilla a pecho", "esta se devuelve",
    ])
    expect(splitObservations("Código de falla = #522736-4.")).toEqual(["Código de falla = #522736-4"])
    expect(splitObservations("horómetro 6.706, neumático 2,5 mm")).toEqual(["horómetro 6.706", "neumático 2,5 mm"])
  })

  it("asigna cada trozo a su fila y dice si es una falla", () => {
    expect(matchObservationRows("Máquina consta caudalímetro malo, vidrio trizado frontal,\nAlarma de retroceso mala")).toEqual([
      { itemId: "estado_carroceria", fragment: "vidrio trizado frontal", failure: true },
      { itemId: "alarma_retroceso", fragment: "Alarma de retroceso mala", failure: true },
    ])
    expect(matchObservationRows("Falta espejo retrovisor - Cadena de levante más holgada")).toEqual([
      { itemId: "espejos", fragment: "Falta espejo retrovisor", failure: true },
    ])
    expect(matchObservationRows("- Código de falla = #522736-4.")).toEqual([
      { itemId: "tableros_instrumentos", fragment: "Código de falla = #522736-4", failure: true },
    ])
  })

  it("lo que no es una fila del papel no se asigna", () => {
    expect(matchObservationRows("Problemas de arranque, cuesta que parta.")).toEqual([])
    expect(matchObservationRows("Rodamientos malos de la torre. Se gotea con lluvia, calefa mala")).toEqual([])
    expect(matchObservationRows(null)).toEqual([])
  })

  it("una mención sin falla («ok», «sin novedad») no cuenta como falla", () => {
    expect(matchObservationRows("Luces ok")).toEqual([{ itemId: "luces", fragment: "Luces ok", failure: false }])
    expect(matchObservationRows("Frenos sin fallas")).toEqual([{ itemId: "freno_servicio", fragment: "Frenos sin fallas", failure: false }])
    expect(matchObservationRows("Bocina no funciona")).toEqual([{ itemId: "bocina", fragment: "Bocina no funciona", failure: true }])
  })

  it("desambigua frenos, ruedas y aceite", () => {
    expect(matchObservationRows("Freno de mano no sujeta").map((match) => match.itemId)).toEqual(["freno_estacionamiento"])
    expect(matchObservationRows("Luz de freno quemada").map((match) => match.itemId)).toEqual(["luces"])
    expect(matchObservationRows("Frenos débiles").map((match) => match.itemId)).toEqual(["freno_servicio"])
    expect(matchObservationRows("Perno de rueda suelto").map((match) => match.itemId)).toEqual(["pernos_tuercas_rueda"])
    expect(matchObservationRows("Rueda delantera baja").map((match) => match.itemId)).toEqual(["neumaticos_llantas"])
    expect(matchObservationRows("Bota aceite hidráulico").map((match) => match.itemId)).toEqual(["fuga_aceite_frenos", "nivel_aceite_hidraulico"])
    expect(matchObservationRows("Nivel de aceite bajo")).toEqual([])
  })

  it("tolera las faltas del papel, que el lector transcribe tal cual (medido 2026-12-16 con Claude)", () => {
    expect(matchObservationRows("Máquina con parabriza trizado")).toEqual([
      { itemId: "estado_carroceria", fragment: "Máquina con parabriza trizado", failure: true },
    ])
    expect(matchObservationRows("Vidrio parabrisa trisado").map((match) => match.failure)).toEqual([true])
    expect(matchObservationRows("Vidrio trizdo lado izquierdo")[0]).toMatchObject({ itemId: "estado_carroceria", failure: true })
    expect(matchObservationRows("Código Fallo tablero = 522736-4")).toEqual([
      { itemId: "tableros_instrumentos", fragment: "Código Fallo tablero = 522736-4", failure: true },
    ])
    // La tolerancia es sólo en raíces largas: «motor» no es «rotor» ni «barra» es «garra».
    expect(matchObservationRows("Problemas de motor, barra suelta")).toEqual([])
  })

  it("con las frases que se repiten en los papeles de las grúas", () => {
    const rows = (text: string) => matchObservationRows(text).map((match) => `${match.itemId}${match.failure ? "!" : ""}`)
    // El limpiaparabrisas no tiene fila: no es la carrocería.
    expect(rows("limpia parabriza malo")).toEqual([])
    expect(rows("Limpia paribrisas no fuciona")).toEqual([])
    // El cilindro hidráulico tampoco es el nivel de aceite; con fugas sí es una fuga.
    expect(rows("Cilindro hidráulico con juego")).toEqual([])
    expect(rows("Cilindro hidráulico con fugas")).toEqual(["fuga_aceite_frenos!"])
    expect(rows("neumáticos gastado")).toEqual(["neumaticos_llantas!"])
    expect(rows("techo de máquina en mal estado se gotea")).toEqual(["estado_carroceria!"])
    expect(rows("ampolleta lado izquierdo quemada")).toEqual(["luces!"])
    // La luz del check es el tablero, y anotarla ya es un aviso.
    expect(rows("Luz del check prendida")).toEqual(["tableros_instrumentos!"])
    expect(rows("Todo normal")).toEqual([])
  })

  it("agrupa por fila y arma el comentario", () => {
    const byRow = observationsByRow("Luces ok. Luces traseras quemadas")
    expect(byRow.get("luces")).toEqual({ fragments: ["Luces ok", "Luces traseras quemadas"], failure: true })
    const failing = observationsByRow("Bocina mala; bocina suelta")
    expect(failing.get("bocina")).toEqual({ fragments: ["Bocina mala", "bocina suelta"], failure: true })
    expect(observationComment(["Bocina mala", "bocina suelta"])).toBe("Bocina mala; bocina suelta")
    expect(observationComment(["x".repeat(600)])).toHaveLength(500)
  })
})

describe("lo escrito que una persona tiene que leer", () => {
  it("todo lo que informa algo, use o no una palabra de falla", () => {
    // Conservador: «luces ok» nombra una fila y no es un «sin novedad», así que también se lee.
    expect(reportableFragments("Cadena de levante mala; luces ok")).toEqual(["Cadena de levante mala", "luces ok"])
    // El caso real que una lista de fallas no ve (07-12, p. 4).
    expect(reportableFragments("Máquina queda pegado pedal de acercamiento")).toEqual(["Máquina queda pegado pedal de acercamiento"])
    expect(reportableFragments("Equipo fuera de servicio")).toEqual(["Equipo fuera de servicio"])
    expect(reportableFragments("Cambio de aceite realizado")).toEqual(["Cambio de aceite realizado"])
  })

  it("lo que dice que no hay nada que informar no cuenta", () => {
    for (const text of ["Sin novedad", "Sin novedades, equipo operativo", "S/O", "OK.", "Todo bien", "Máquina operativa", "Sin observaciones", "N/A", "Sin fallas", "Ninguna"]) {
      expect(reportableFragments(text), text).toEqual([])
    }
    expect(reportableFragments(null)).toEqual([])
    expect(reportableFragments("   ")).toEqual([])
  })
})
