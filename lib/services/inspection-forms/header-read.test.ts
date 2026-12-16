/**
 * Reglas con que se propone lo manuscrito del encabezado (2026-12-10). Los
 * casos reproducen errores reales del lector sobre las 56 páginas medidas, con
 * datos inventados: códigos y horómetros de ejemplo, ninguna persona.
 */
import { describe, expect, it } from "vitest"
import {
  EMPTY_SUGGESTION,
  HEADER_READ_MAX_ATTEMPTS,
  HEADER_READ_STALE_MINUTES,
  HEADER_READER_VERSION,
  codeKey,
  headerReadView,
  headerReadWanted,
  inkGated,
  meterFits,
  normEquipo,
  normFecha,
  normHoro,
  paperDayRange,
  resolvePaperDate,
  snapTo,
  suggestFromHeader,
  suggestTurno,
  type HeaderSuggestionContext,
  type HeaderValues,
  type KnownMeterReading,
  type PaperHeaderRead,
} from "./header-read"

const TURNOS = [
  { value: "dia", label: "Día" },
  { value: "tarde", label: "Tarde" },
  { value: "noche", label: "Noche" },
]

const read = (raw: Partial<HeaderValues>, ink?: Partial<Record<keyof HeaderValues, boolean>>): Pick<PaperHeaderRead, "raw" | "ink"> => ({
  raw: { fecha: null, equipo: null, turno: null, inicio: null, termino: null, ...raw },
  ink: ink ? { fecha: true, equipo: true, turno: true, inicio: true, termino: true, ...ink } : null,
})

describe("normalización de lo leído", () => {
  it("la fecha: día y mes con cualquier separador, pegados o con letras confundidas", () => {
    expect(normFecha("2-12-26")).toEqual({ day: 2, month: 12 })
    expect(normFecha("02/12/2026")).toEqual({ day: 2, month: 12 })
    expect(normFecha("0212")).toEqual({ day: 2, month: 12 })
    expect(normFecha("M-12")).toEqual({ day: 11, month: 12 })
    expect(normFecha("O5-I2")).toEqual({ day: 5, month: 12 })
    expect(normFecha("3011-26")).toEqual({ day: 30, month: 11 })
    expect(normFecha("2026-11-30")).toBeNull()
    expect(normFecha("32-12")).toBeNull()
    expect(normFecha("null")).toBeNull()
    expect(normFecha("-")).toBeNull()
  })

  it("el código del equipo: mayúsculas, guion y dígitos confundidos", () => {
    expect(normEquipo("kpl 133")).toBe("KPL-133")
    expect(normEquipo("KPL_133")).toBe("KPL-133")
    expect(normEquipo("H-l4")).toBe("H-14")
    expect(normEquipo("N/A")).toBeNull()
    expect(codeKey("H-01")).toBe(codeKey("H1"))
  })

  it("el horómetro: sólo dígitos y un punto", () => {
    expect(normHoro("6.7O6")).toBe("6.706")
    expect(normHoro("6,706")).toBe("6.706")
    expect(normHoro("1.234.5")).toBe("1.2345")
    expect(normHoro("xx")).toBeNull()
    expect(normHoro("")).toBeNull()
  })

  it("un empate entre candidatos distintos queda en blanco", () => {
    const vehicles = [{ code: "H-13" }, { code: "H-16" }]
    expect(snapTo("H-1", vehicles, (vehicle) => vehicle.code)).toBeNull()
    expect(snapTo("H-13", vehicles, (vehicle) => vehicle.code)?.code).toBe("H-13")
    expect(snapTo("H-28", [{ code: "H-13" }], (vehicle) => vehicle.code)).toBeNull()
  })
})

describe("fecha del papel", () => {
  it("toma el año que la deja dentro de la ventana de dos semanas atrás a un día adelante", () => {
    expect(resolvePaperDate("2-12", "2026-12-10")).toBe("2026-12-02")
    expect(resolvePaperDate("11-12", "2026-12-10")).toBe("2026-12-11")
    expect(resolvePaperDate("12-12", "2026-12-10")).toBeNull()
    expect(resolvePaperDate("20-11", "2026-12-10")).toBeNull()
  })

  it("cruza el cambio de año en las dos direcciones", () => {
    expect(resolvePaperDate("30-12", "2027-01-05")).toBe("2026-12-30")
    expect(resolvePaperDate("1-1", "2026-12-31")).toBe("2027-01-01")
  })

  it("una fecha que no existe no se propone", () => {
    expect(resolvePaperDate("31-11", "2026-12-05")).toBeNull()
  })
})

describe("regla del turno", () => {
  it("lo que empieza con D es Día y con N es Noche", () => {
    expect(suggestTurno("D", TURNOS)).toBe("dia")
    expect(suggestTurno("D19", TURNOS)).toBe("dia")
    expect(suggestTurno("día", TURNOS)).toBe("dia")
    expect(suggestTurno("N", TURNOS)).toBe("noche")
    expect(suggestTurno("Nch", TURNOS)).toBe("noche")
  })

  it("lo demás se ajusta a la etiqueta a una edición; un número o un turno rotativo queda en blanco", () => {
    expect(suggestTurno("Tarde", TURNOS)).toBe("tarde")
    expect(suggestTurno("Tade", TURNOS)).toBe("tarde")
    expect(suggestTurno("B", TURNOS)).toBeNull()
    expect(suggestTurno("2", TURNOS)).toBeNull()
    expect(suggestTurno(null, TURNOS)).toBeNull()
    expect(suggestTurno("D", [])).toBeNull()
  })

  it("si dos opciones empiezan con la misma letra, la inicial no decide", () => {
    const options = [{ value: "dia", label: "Día" }, { value: "dia_largo", label: "Día largo" }]
    expect(suggestTurno("D", options)).toBeNull()
  })
})

describe("horómetro contra las lecturas conocidas", () => {
  const readings: KnownMeterReading[] = [
    { value: 1000, date: "2026-12-01" },
    { value: 1100, date: "2026-12-05" },
  ]

  it("después de una lectura puede subir hasta 24 h por día (más el margen), nunca bajar más que el margen", () => {
    const day = paperDayRange("2026-12-06", "2026-12-10")
    expect(meterFits(readings, 1100, day)).toBe(true)
    expect(meterFits(readings, 1100 + 60 + 24, day)).toBe(true)
    expect(meterFits(readings, 1100 + 60 + 25, day)).toBe(false)
    expect(meterFits(readings, 1100 - 60, day)).toBe(true)
    expect(meterFits(readings, 1100 - 61, day)).toBe(false)
  })

  it("entre dos lecturas tiene que calzar con la más cercana de cada lado, no con una lejana", () => {
    const day = paperDayRange("2026-12-03", "2026-12-10")
    expect(meterFits(readings, 1050, day)).toBe(true)
    // Desde la del 01-12 calzaría (dos días de margen), pero la del 05-12 lo deja muy abajo.
    expect(meterFits(readings, 1000 + 60 + 48 - 1, day)).toBe(true)
    expect(meterFits(readings, 900, day)).toBe(false)
  })

  it("sin fecha leída se usa toda la ventana del papel", () => {
    expect(paperDayRange(null, "2026-12-10")).toEqual({ from: "2026-11-26", to: "2026-12-11" })
    expect(meterFits(readings, 1150, paperDayRange(null, "2026-12-10"))).toBe(true)
  })

  it("sin lecturas no calza nada (no hay con qué validar)", () => {
    expect(meterFits([], 1000, paperDayRange("2026-12-06", "2026-12-10"))).toBe(false)
    expect(meterFits(undefined, 1000, paperDayRange("2026-12-06", "2026-12-10"))).toBe(false)
  })
})

describe("estado de la lectura para la pantalla", () => {
  const at = (minutesAgo: number) => new Date(Date.parse("2026-12-10T12:00:00Z") - minutesAgo * 60_000).toISOString()
  const now = Date.parse("2026-12-10T12:00:00Z")
  const header = (patch: Partial<PaperHeaderRead>): PaperHeaderRead => ({
    status: "queued", attempts: 0, updatedAt: at(0), readerVersion: HEADER_READER_VERSION, ...patch,
  })

  it("lo leído se muestra aunque después se apague el lector", () => {
    expect(headerReadView(header({ status: "done", attempts: 1 }), false, now)).toBe("done")
  })

  it("con el lector apagado y nada leído no hay nada que esperar", () => {
    expect(headerReadView(null, false, now)).toBe("off")
    expect(headerReadView(header({ status: "queued" }), false, now)).toBe("off")
  })

  it("en cola, leyendo o con intentos por delante, espera", () => {
    expect(headerReadView(null, true, now)).toBe("pending")
    expect(headerReadView(header({ status: "reading", attempts: 1 }), true, now)).toBe("pending")
    expect(headerReadView(header({ status: "failed", attempts: HEADER_READ_MAX_ATTEMPTS - 1 }), true, now)).toBe("pending")
  })

  it("se vuelve a disparar la lectura si espera o si el lector no respondía; no si ya terminó", () => {
    expect(headerReadWanted("pending")).toBe(true)
    expect(headerReadWanted("off")).toBe(true)
    expect(headerReadWanted("done")).toBe(false)
    expect(headerReadWanted("failed")).toBe(false)
  })

  it("sin intentos falla, salvo una última lectura que sigue viva", () => {
    expect(headerReadView(header({ status: "failed", attempts: HEADER_READ_MAX_ATTEMPTS }), true, now)).toBe("failed")
    expect(headerReadView(header({ status: "reading", attempts: HEADER_READ_MAX_ATTEMPTS, updatedAt: at(1) }), true, now)).toBe("pending")
    expect(headerReadView(header({ status: "reading", attempts: HEADER_READ_MAX_ATTEMPTS, updatedAt: at(HEADER_READ_STALE_MINUTES + 1) }), true, now)).toBe("failed")
  })
})

describe("propuesta para el formulario", () => {
  const vehicles = [
    { id: "v-h4", code: "H-04" },
    { id: "v-h13", code: "H-13" },
    { id: "v-h16", code: "H-16" },
    { id: "v-k133", code: "KPL-133" },
    { id: "v-k138", code: "KPL-138" },
  ]
  const context = (knownReadings: Record<string, KnownMeterReading[]> = {}): HeaderSuggestionContext => ({
    referenceDate: "2026-12-10",
    vehicles,
    turnoOptions: TURNOS,
    knownReadings: new Map(Object.entries(knownReadings)),
  })

  it("propone todo lo que calza", () => {
    const suggestion = suggestFromHeader(
      read({ fecha: "8-12-26", equipo: "h 13", turno: "D", inicio: "6702", termino: "6710" }),
      context({ "v-h13": [{ value: 6690, date: "2026-12-07" }] }),
    )
    expect(suggestion).toEqual({ date: "2026-12-08", vehicleId: "v-h13", turno: "dia", horometroInicio: "6702", horometroTermino: "6710" })
  })

  it("un campo sin tinta queda en blanco aunque el modelo haya escrito algo", () => {
    const gated = inkGated(read({ fecha: "8-12", turno: "N" }, { turno: false }))
    expect(gated).toMatchObject({ fecha: "8-12", turno: null })
    expect(suggestFromHeader(read({ turno: "N" }, { turno: false }), context()).turno).toBeNull()
  })

  it("si el horómetro no calza con el código leído, usa el único vecino a dos ediciones que calce", () => {
    const suggestion = suggestFromHeader(
      read({ fecha: "8-12", equipo: "KPL-138", inicio: "4210", termino: "4218" }),
      context({ "v-k138": [{ value: 9000, date: "2026-12-07" }], "v-k133": [{ value: 4200, date: "2026-12-07" }] }),
    )
    expect(suggestion.vehicleId).toBe("v-k133")
    expect(suggestion.horometroInicio).toBe("4210")
  })

  it("no salta a un vecino cuyo horómetro sólo calza con una lectura lejana (H-16 por H-13)", () => {
    const suggestion = suggestFromHeader(
      read({ fecha: "8-12", equipo: "H-13", inicio: "10", termino: "6710" }),
      context({
        "v-h13": [{ value: 6700, date: "2026-12-07" }],
        "v-h16": [{ value: 0, date: "2026-11-05" }, { value: 800, date: "2026-12-06" }],
      }),
    )
    expect(suggestion.vehicleId).toBe("v-h13")
    expect(suggestion.horometroInicio).toBeNull()
    expect(suggestion.horometroTermino).toBe("6710")
  })

  it("un código que no existe en la faena no se propone", () => {
    expect(suggestFromHeader(read({ equipo: "ZZ-999" }), context()).vehicleId).toBeNull()
  })

  it("un término menor que el inicio, o más de 24 h después, deja los dos en blanco", () => {
    expect(suggestFromHeader(read({ equipo: "H-04", inicio: "500", termino: "490" }), context())).toMatchObject({ horometroInicio: null, horometroTermino: null })
    expect(suggestFromHeader(read({ equipo: "H-04", inicio: "500", termino: "530" }), context())).toMatchObject({ horometroInicio: null, horometroTermino: null })
    expect(suggestFromHeader(read({ equipo: "H-04", inicio: "500", termino: "509" }), context())).toMatchObject({ horometroInicio: "500", horometroTermino: "509" })
  })

  it("sin nada leído propone nada", () => {
    expect(suggestFromHeader(read({}), context())).toEqual(EMPTY_SUGGESTION)
  })
})
