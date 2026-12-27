import { describe, expect, it } from "vitest"
import { hrFileProblem } from "../document-file"
import { mayBeSamePerson, nameTokens } from "../names"
import {
  adjustVacationSchema, changeAbsenceDatesSchema, decideAbsenceSchema, registerAbsenceSchema, requestAbsenceSchema,
  updateHrPersonSchema, updateMyContactSchema, uploadHrDocumentSchema,
} from "../schemas"

type Schema = { safeParse: (value: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } } }
/** Lo que se lee bajo cada campo. */
const errorsOf = (schema: Schema, value: object) =>
  Object.fromEntries((schema.safeParse(value).error?.issues ?? []).map((issue) => [issue.path.join("."), issue.message]))

describe("entradas", () => {
  const vacation = { type: "vacaciones" as const, startsOn: "2027-01-04", endsOn: "2027-01-08" }
  it("acepta vacaciones sin más datos", () => {
    expect(requestAbsenceSchema.parse(vacation)).toMatchObject({ unit: "dias", bucket: "normal" })
  })
  it("desde el teléfono no se pide una licencia", () => {
    expect(requestAbsenceSchema.safeParse({ ...vacation, type: "licencia_medica" }).success).toBe(false)
  })
  it("rechaza fechas al revés, medio día sin jornada y permiso sin motivo", () => {
    expect(requestAbsenceSchema.safeParse({ ...vacation, endsOn: "2027-01-01" }).success).toBe(false)
    expect(requestAbsenceSchema.safeParse({ ...vacation, endsOn: vacation.startsOn, unit: "medio_dia" }).success).toBe(false)
    expect(requestAbsenceSchema.safeParse({ ...vacation, type: "permiso_con_goce" }).success).toBe(false)
    expect(requestAbsenceSchema.safeParse({ ...vacation, type: "permiso_con_goce", legalKind: "otro" }).success).toBe(false)
  })
  it("por horas es sólo un permiso, de un día y con sus dos horas en orden", () => {
    const messages = (input: object) => {
      const result = registerAbsenceSchema.safeParse({ workerId: "w1", type: "permiso_con_goce", legalKind: "otro", startsOn: "2027-01-04", endsOn: "2027-01-04", unit: "horas", startTime: "09:00", endTime: "11:00", ...input })
      return result.success ? [] : result.error.issues.map((issue) => issue.message)
    }
    expect(messages({})).toEqual([])
    expect(messages({ type: "vacaciones", legalKind: undefined })).toEqual(["Sólo un permiso puede ser por horas"])
    expect(messages({ endsOn: "2027-01-05" })).toEqual(["Medio día y por horas son de un solo día"])
    for (const missing of ["startTime", "endTime"]) expect(messages({ [missing]: undefined })).toEqual(["Indica desde y hasta qué hora"])
    for (const endTime of ["08:00", "09:00"]) expect(messages({ endTime })).toEqual(["La hora de término debe ser posterior"])
    expect(messages({ type: "vacaciones", unit: "dias" })).toEqual(["El motivo sólo va en un permiso"])
  })
  it("rechazar pide decir por qué; aprobar, no", () => {
    const decide = (decision: string, reason?: string) => decideAbsenceSchema.safeParse({ absenceId: "a", expectedVersion: 1, decision, reason }).success
    expect([decide("aprobar"), decide("rechazar"), decide("rechazar", " no "), decide("rechazar", "Dotación mínima")]).toEqual([true, false, false, true])
  })
  it("un dato vacío de la ficha se borra, y se acreditan hasta diez años", () => {
    const person = (input: object) => updateHrPersonSchema.safeParse({ workerId: "w1", expectedVersion: 1, ...input })
    expect(person({ mobile: "  ", personalEmail: "", commune: " Coronel " }).data).toMatchObject({ mobile: null, personalEmail: null, commune: "Coronel" })
    expect(person({ personalEmail: "sin-arroba" }).success).toBe(false)
    expect([10, 11].map((priorYears) => person({ priorYears }).success)).toEqual([true, false])
  })
  it("un documento se muestra a la persona, salvo que se diga que no", () => {
    const visible = (visibleToWorker?: string) => uploadHrDocumentSchema.parse({ workerId: "w1", kind: "contrato", title: "Contrato", visibleToWorker }).visibleToWorker
    expect([visible(), visible("true"), visible("false")]).toEqual([true, true, false])
  })
  it("no deja escribir el motivo de una licencia", () => {
    const leave = { workerId: "w1", type: "licencia_medica" as const, startsOn: "2027-01-04", endsOn: "2027-01-10" }
    expect(registerAbsenceSchema.safeParse(leave).success).toBe(true)
    expect(registerAbsenceSchema.safeParse({ ...leave, comment: "lumbago" }).success).toBe(false)
    const doctor = { ...vacation, type: "permiso_con_goce" as const, legalKind: "salud" as const }
    expect(requestAbsenceSchema.safeParse(doctor).success).toBe(true)
    expect(requestAbsenceSchema.safeParse({ ...doctor, comment: "lumbago" }).success).toBe(false)
  })
  it("un permiso lleva su motivo, también si lo registra Recursos Humanos", () => {
    const permit = { workerId: "w1", startsOn: "2027-01-04", endsOn: "2027-01-04" }
    for (const type of ["permiso_con_goce", "permiso_sin_goce"]) {
      expect(errorsOf(registerAbsenceSchema, { ...permit, type })).toEqual({ legalKind: "Elige el motivo" })
      expect(errorsOf(registerAbsenceSchema, { ...permit, type, legalKind: "otro" })).toEqual({})
    }
  })
  it("cambiar las fechas acepta un solo día y no las acepta al revés ni sin motivo", () => {
    const dates = { absenceId: "a", expectedVersion: 1, startsOn: "2027-01-04", endsOn: "2027-01-04", reason: "Lo pidió" }
    expect(errorsOf(changeAbsenceDatesSchema, dates)).toEqual({})
    expect(errorsOf(changeAbsenceDatesSchema, { ...dates, endsOn: "2027-01-03" })).toEqual({ endsOn: "El último día no puede ser anterior al primero" })
    expect(["No", "Ley"].map((reason) => errorsOf(changeAbsenceDatesSchema, { ...dates, reason }).reason)).toEqual(["Escribe el motivo", undefined])
  })
  it("el saldo se ajusta en cuartos de día, hasta 60 y nunca en cero", () => {
    const adjust = (days: string) => errorsOf(adjustVacationSchema, { workerId: "w1", bucket: "normal", days, effectiveOn: "2027-01-04", reason: "Error de carga" }).days
    expect(["2", "-1.5", "0.25", "60", "-60"].map(adjust)).toEqual(Array(5).fill(undefined))
    expect(["60.25", "-60.25"].map(adjust)).toEqual(["Máximo 60 días", "Máximo 60 días"])
    expect(["0", ""].map(adjust)).toEqual(Array(2).fill("Escribe cuántos días sumar o restar"))
    expect(adjust("1.2")).toBe("Usa días enteros, medios o cuartos")
  })
  it("el correo de la ficha es uno que existe o el que dejó tapado el traslado", () => {
    const email = (personalEmail: string) => updateHrPersonSchema.safeParse({ workerId: "w1", expectedVersion: 1, personalEmail })
    expect(email(" Ana.Rojas@Gmail.com ").data?.personalEmail).toBe("ana.rojas@gmail.com")
    expect(email("a•••@gmail.com").data?.personalEmail).toBe("a•••@gmail.com")
    expect(email("ana@gmail").success).toBe(false)
  })
})

describe("lo que se lee cuando falta algo o está mal escrito", () => {
  const long = "x".repeat(600)
  const day = { startsOn: "2027-01-04", endsOn: "2027-01-04" }
  const contact = { mobile: [long], phone: [long], address: [long], commune: [long] }
  // Un formulario bien llenado y, por campo, lo que puede quedar escrito. Vacío viaja como texto vacío o no viaja.
  const forms: Record<string, [Schema, object, Record<string, unknown[]>]> = {
    pedir: [requestAbsenceSchema, { ...day, type: "permiso_con_goce", legalKind: "otro", comment: "Trámite" }, {
      startsOn: ["", undefined, "ayer"], endsOn: ["", undefined], legalKind: [undefined], comment: ["", undefined, long],
    }],
    registrar: [registerAbsenceSchema, { ...day, workerId: "w1", type: "permiso_con_goce", legalKind: "otro" }, {
      startsOn: ["", undefined], endsOn: ["", undefined], legalKind: [undefined], comment: [long],
    }],
    "medio día": [registerAbsenceSchema, { ...day, workerId: "w1", type: "vacaciones", unit: "medio_dia", halfDayPart: "tarde" }, {
      startsOn: [undefined], halfDayPart: [undefined],
    }],
    horas: [registerAbsenceSchema, { ...day, workerId: "w1", type: "permiso_con_goce", legalKind: "otro", unit: "horas", startTime: "09:00", endTime: "11:00" }, {
      startTime: ["", undefined, "9"], endTime: ["", "11"],
    }],
    "cambiar fechas": [changeAbsenceDatesSchema, { ...day, absenceId: "a", expectedVersion: 1, reason: "Lo pidió" }, {
      startsOn: ["", undefined], endsOn: ["", undefined], reason: ["", undefined, long],
    }],
    rechazar: [decideAbsenceSchema, { absenceId: "a", expectedVersion: 1, decision: "rechazar", reason: "Dotación" }, { reason: ["", undefined, long] }],
    "ajustar saldo": [adjustVacationSchema, { workerId: "w1", bucket: "normal", days: "2", effectiveOn: "2027-01-04", reason: "Error" }, {
      days: ["", undefined, "dos", "-", "2 días"], effectiveOn: ["", undefined], reason: ["", undefined, long],
    }],
    ficha: [updateHrPersonSchema, { workerId: "w1", expectedVersion: 1 }, {
      ...contact, nationality: [long], priorYears: ["tres", "3.5", "-1", "11"], personalEmail: ["ana", long], birthDate: ["ayer"], seniorityOn: ["ayer"],
    }],
    "mis datos": [updateMyContactSchema, { expectedVersion: 1 }, contact],
    documento: [uploadHrDocumentSchema, { workerId: "w1", kind: "liquidacion", title: "Diciembre" }, { title: ["", undefined, long], period: ["enero", "2027-13"] }],
  }
  it.each(Object.entries(forms))("%s: en español y bajo el campo", (_name, [schema, filled, wrong]) => {
    expect(errorsOf(schema, filled)).toEqual({})
    for (const [field, values] of Object.entries(wrong)) {
      for (const value of values) {
        const messages = errorsOf(schema, { ...filled, [field]: value })
        expect(Object.keys(messages), `${field}: ${String(value).slice(0, 20)}`).toContain(field)
        expect(Object.values(messages).join("\n")).not.toMatch(/invalid (input|option|string)|expected|received|too (big|small)/i)
      }
    }
  })
})

describe("el archivo que se sube", () => {
  const file = { name: "contrato.pdf", size: 1000, type: "application/pdf" }
  it("dice qué tiene de malo antes de subirlo", () => {
    expect(hrFileProblem({ ...file, name: "", size: 0 })).toBe("Elige un archivo.")
    expect(hrFileProblem({ ...file, size: 0 })).toBe("El archivo está vacío. Elige otro.")
    expect(hrFileProblem({ ...file, type: "application/zip" })).toMatch("Sólo se puede subir un PDF o una foto")
    expect(hrFileProblem({ ...file, size: 10 * 1024 * 1024 + 1 })).toMatch("más de 10 MB")
  })
  it("acepta PDF y fotos hasta 10 MB, y el que no dice su tipo", () => {
    for (const type of ["application/pdf", "image/jpeg", "image/png", "image/webp", ""]) {
      expect(hrFileProblem({ ...file, type, size: 10 * 1024 * 1024 })).toBeNull()
    }
  })
})

describe("nombres que pueden ser la misma persona", () => {
  const same = (a: string, b: string) => mayBeSamePerson(nameTokens(a), nameTokens(b))
  it("el corto cabe entero en el largo, sin mirar tildes, orden ni partículas", () => {
    expect(same("Luis Campos", "Luis Alberto Campos Pérez")).toBe(true)
    expect(same("Luis Alberto Campos Pérez", "Campos Luis")).toBe(true)
    expect(same("José Muñoz", "JOSE MUNOZ")).toBe(true)
    expect(same("Juan de la Cruz", "Juan Cruz Soto")).toBe(true)
    expect(same("Ana Paz", "Ana María Paz Soto")).toBe(true)
  })
  it("no basta con un nombre ni con que calce sólo una parte", () => {
    expect(same("Luis", "Luis Campos")).toBe(false)
    expect(same("Luis Campos", "Luis Rojas Soto")).toBe(false)
  })
})
