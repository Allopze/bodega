import { describe, expect, it } from "vitest"
import { computeRutDv } from "@/lib/rut"
import { parseHrAbsence, parseHrContract, parseHrPerson, parseHrVacation } from "../hr-client"
import { mapAbsence, mapContract, mapPerson, mapVacation, maskContact, type MappedAbsence } from "../hr-mapping"
import { rawAbsence, rawContract, rawPermit, rawPerson, rawVacation } from "./fake-talana"
import realVacations from "./vacaciones-reales.json"

const RUT = `91000001-${computeRutDv("91000001")}`
const vacation = (...args: Parameters<typeof rawVacation>) => mapVacation(parseHrVacation(rawVacation(...args))!) as MappedAbsence
const absence = (raw: Record<string, unknown>) => mapAbsence(parseHrAbsence(raw)!) as MappedAbsence

describe("días de vacaciones", () => {
  it("en las 641 vacaciones reales Chome cuenta lo mismo que Talana, salvo dos medios días de un sábado", () => {
    let total = 0
    const different: Array<{ from: string; mismatch: MappedAbsence["mismatch"]; count: number }> = []
    for (const [from, to, days, half, , count] of realVacations as Array<[string, string, number, 0 | 1, string, number]>) {
      const mapped = vacation(1, 1, RUT, from, to, days, { mediosDias: half === 1 })
      total += count
      if (mapped.mismatch) different.push({ from, mismatch: mapped.mismatch, count })
    }
    expect(total).toBe(641)
    expect(different.reduce((sum, row) => sum + row.count, 0)).toBe(2)
    for (const row of different) {
      expect(row.mismatch).toEqual({ chome: 0, talana: 0.5 })
      expect(new Date(`${row.from}T00:00:00Z`).getUTCDay()).toBe(6)
    }
  })

  it("si no calzan, manda Talana y queda dicho", () => {
    const mapped = vacation(5, 1, RUT, "2026-12-07", "2026-12-11", 5)
    // El martes 8 de diciembre es feriado: son cuatro hábiles.
    expect(mapped).toMatchObject({ externalId: "vac:5", values: { businessDays: 5, calendarDays: 5 }, mismatch: { chome: 4, talana: 5 } })
  })
})

describe("ausencias", () => {
  it("de una licencia guarda el tipo y las fechas, nunca el motivo", () => {
    const mapped = absence(rawAbsence(9, 1, RUT, "2026-11-02", "2026-11-12", 11))
    expect(mapped.values).toMatchObject({ type: "licencia_medica", legalKind: null, sourceReason: null, calendarDays: 11, status: "aprobada" })
    expect(mapped.mismatch).toBeNull()
  })

  it.each([
    ["diasadministrativos", "administrativo"],
    ["examanespreventivos", "examenes_preventivos"],
    ["muertefamiliar", "muerte_familiar"],
    ["matrimoniounioncivil", "matrimonio"],
    ["nacimientodelhijo", "nacimiento"],
    ["postnatal", "salud"],
    ["patología_del_embarazo", "salud"],
    // Un motivo nuevo que huele a salud no deja su nombre.
    ["control_medico", "salud"],
  ])("motivo de Talana %s → %s, sin texto", (code, legalKind) => {
    expect(absence(rawPermit(1, 1, RUT, "2026-12-07", { motivo: code, motivo__codigo: code })).values).toMatchObject({ legalKind, sourceReason: null })
  })

  it("un motivo que no es de salud conserva el nombre que trae", () => {
    expect(absence(rawPermit(1, 1, RUT, "2026-12-07")).values).toMatchObject({ legalKind: "otro", sourceReason: "Trámite personal" })
  })

  it("distingue medio día, horas y rechazadas", () => {
    expect(absence(rawPermit(1, 1, RUT, "2026-12-07", { mediosDias: true, jornada: "T" })).values)
      .toMatchObject({ unit: "medio_dia", halfDayPart: "tarde", businessDays: 0.5 })
    expect(absence(rawPermit(1, 1, RUT, "2026-12-07", { numeroDias: 0 })).values).toMatchObject({ unit: "horas", halfDayPart: null, businessDays: 0 })
    expect(absence(rawPermit(1, 1, RUT, "2026-12-07", { estado: "Rechazada", aprobada: false })).values.status).toBe("rechazada")
  })

  it("un tipo o un estado que no conoce no se adivinan", () => {
    expect(mapAbsence(parseHrAbsence(rawAbsence(1, 1, RUT, "2026-12-07", "2026-12-07", 1, { tipoAusencia: "reposo" }))!)).toBe("tipo_desconocido")
    expect(mapAbsence(parseHrAbsence(rawAbsence(1, 1, RUT, "2026-12-07", "2026-12-07", 1, { estado: "En revisión" }))!)).toBe("estado_desconocido")
    expect(mapVacation(parseHrVacation(rawVacation(1, 1, RUT, "2026-12-07", "2026-12-07", 1, { tipoVacaciones: "otras" }))!)).toBe("tipo_desconocido")
  })
})

describe("ficha y contratos", () => {
  const contract = (extra: Record<string, unknown> = {}) => parseHrContract(rawContract(1, 1, RUT, extra))!

  it("la antigüedad sale de lo reconocido o de la contratación, y cero meses de otros empleadores no es un dato", () => {
    const person = parseHrPerson(rawPerson({ id: 1, rut: RUT, email: "PERSONA@Correo.test" }), "2026-12-10")!
    expect(mapPerson(person, contract())).toMatchObject({ personalEmail: "persona@correo.test", seniorityOn: "2022-02-01", priorYears: null })
    expect(mapPerson(person, contract({ vacacionesReconocidoDesde: "2019-05-01", mesesImponiblesreconocidos: 150 })))
      .toMatchObject({ seniorityOn: "2019-05-01", priorYears: 10 })
    expect(mapPerson({ ...person, personalEmail: "no tiene" }, contract()).personalEmail).toBeNull()
  })

  it("tipo y estado del contrato", () => {
    const map = (extra: Record<string, unknown>) => mapContract(contract(extra), (name) => (name === "Biodiversa" ? "ws" : null))
    expect(map({})).toMatchObject({ kind: "contrato", contractType: "indefinido", status: "vigente", worksiteId: "ws", scheduleLabel: "Turno 7x7" })
    expect(map({ tipoContratoDetails: { nombre: "Plazo Fijo" }, activo: false, finiquitado: true, documentoEsContratoOAnexo: "anexo", centroCosto: null }))
      .toMatchObject({ kind: "anexo", contractType: "plazo_fijo", status: "finiquitado", worksiteId: null })
    expect(map({ tipoContratoDetails: undefined, activo: false })).toMatchObject({ contractType: "otro", status: "terminado" })
  })

  it("enmascarar conserva la forma y no a la persona", () => {
    expect(maskContact("personalEmail", "ana.soto@gmail.com")).toBe("a•••@gmail.com")
    expect(maskContact("mobile", "+56 9 8765 4321")).toBe("+569••••4321")
    expect(maskContact("address", "Los Aromos 120")).toBe("L•••")
    expect(maskContact("birthDate", "1985-06-20")).toBe("1985-01-01")
    expect(maskContact("seniorityOn", "2022-02-01")).toBe("2022-02-01")
    expect(maskContact("personalEmail", null)).toBeNull()
  })
})
