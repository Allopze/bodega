import { describe, expect, it } from "vitest"
import { LEGAL_KIND_RULES } from "@/lib/hr/catalog"
import { hrFileProblem } from "@/lib/hr/document-file"
import { buildRequest, EMPTY_DRAFT, latestOnly, previewInput, SELECTABLE_KINDS, type RequestDraft } from "./request-input"

const draft = (changes: Partial<RequestDraft>): RequestDraft => ({ ...EMPTY_DRAFT, startsOn: "2027-01-04", endsOn: "2027-01-04", ...changes })
const input = (changes: Partial<RequestDraft>) => {
  const built = buildRequest(draft(changes))
  if (!built.ok) throw new Error(built.missing)
  return built.input
}

describe("qué se envía al pedir", () => {
  it("vacaciones: su saldo, sin motivo ni horas que hayan quedado de antes", () => {
    expect(input({ what: "vacaciones", endsOn: "2027-01-08", legalKind: "otro", paid: "sin", comment: "x", dayMode: "tarde" })).toEqual({
      type: "vacaciones", bucket: "normal", startsOn: "2027-01-04", endsOn: "2027-01-08", unit: "dias",
    })
    expect(input({ what: "vacaciones", dayMode: "manana", bucket: "progresivo" })).toMatchObject({ unit: "medio_dia", halfDayPart: "manana", bucket: "progresivo" })
  })

  it("permiso de ley: con goce y el último día lo pone la regla, no lo que quedó elegido", () => {
    expect(input({ what: "permiso", legalKind: "matrimonio", paid: "sin", endsOn: "2027-03-01", comment: "x", bucket: "progresivo" })).toEqual({
      type: "permiso_con_goce", legalKind: "matrimonio", startsOn: "2027-01-04", endsOn: "2027-01-08", unit: "dias",
    })
  })

  it("nacimiento partido: manda el último día elegido", () => {
    expect(input({ what: "permiso", legalKind: "nacimiento", splitDays: true, endsOn: "2027-01-05" })).toMatchObject({ endsOn: "2027-01-05" })
    expect(input({ what: "permiso", legalKind: "nacimiento", endsOn: "2027-01-05" })).toMatchObject({ endsOn: "2027-01-08" })
  })

  it("medio día de ley pide mañana o tarde", () => {
    expect(buildRequest(draft({ what: "permiso", legalKind: "vacunacion", startsOn: "" }))).toEqual({ ok: false, missing: "Elige el día" })
    expect(buildRequest(draft({ what: "permiso", legalKind: "vacunacion" }))).toEqual({ ok: false, missing: "Elige mañana o tarde" })
    expect(input({ what: "permiso", legalKind: "vacunacion", dayMode: "tarde" })).toMatchObject({ unit: "medio_dia", halfDayPart: "tarde" })
  })

  it("otro motivo: con o sin goce, para qué, y por horas sólo en un día", () => {
    const other = { what: "permiso", legalKind: "otro", comment: " Trámite " } as const
    expect(buildRequest(draft(other))).toEqual({ ok: false, missing: "Elige con o sin goce de sueldo" })
    expect(buildRequest(draft({ ...other, paid: "sin", comment: "  " }))).toEqual({ ok: false, missing: "Cuenta para qué es" })
    expect(input({ ...other, paid: "sin", dayMode: "horas", startTime: "09:00", endTime: "11:00" })).toEqual({
      type: "permiso_sin_goce", legalKind: "otro", startsOn: "2027-01-04", endsOn: "2027-01-04", comment: "Trámite",
      unit: "horas", startTime: "09:00", endTime: "11:00",
    })
    expect(input({ ...other, paid: "con", dayMode: "horas", endsOn: "2027-01-06" })).toMatchObject({ unit: "dias" })
  })

  it("motivo de salud: se piden fechas, horas y goce, y nunca viaja un texto", () => {
    const health = { what: "permiso", legalKind: "salud", comment: "lumbago" } as const
    expect(buildRequest(draft(health))).toEqual({ ok: false, missing: "Elige con o sin goce de sueldo" })
    expect(input({ ...health, paid: "con", dayMode: "horas", startTime: "09:00", endTime: "11:00" })).toEqual({
      type: "permiso_con_goce", legalKind: "salud", startsOn: "2027-01-04", endsOn: "2027-01-04", unit: "horas", startTime: "09:00", endTime: "11:00",
    })
    expect(input({ ...health, paid: "sin", endsOn: "2027-01-05" })).not.toHaveProperty("comment")
  })

  it("para calcular no viaja lo escrito", () => {
    expect(previewInput(draft({ what: "permiso", legalKind: "otro", paid: "con", comment: "algo privado" }))).toMatchObject({ comment: "Por escribir" })
  })
})

it("los motivos parten por lo que se pide a menudo y terminan en los duelos", () => {
  expect(SELECTABLE_KINDS.slice(0, 2)).toEqual(["salud", "otro"])
  const bereavement = SELECTABLE_KINDS.map((kind) => LEGAL_KIND_RULES[kind].article === "66")
  expect(bereavement).toEqual([...bereavement].sort((a, b) => Number(a) - Number(b)))
})

describe("vistas previas viejas", () => {
  it("sólo la última respuesta vale", () => {
    const gate = latestOnly()
    const first = gate.take()
    const second = gate.take()
    expect(first()).toBe(false)
    expect(second()).toBe(true)
  })
})

describe("certificado", () => {
  it("PDF o foto de hasta 10 MB", () => {
    const file = { name: "certificado.pdf", size: 1024, type: "application/pdf" }
    expect(hrFileProblem(file)).toBeNull()
    expect(hrFileProblem({ ...file, size: 10 * 1024 * 1024 + 1 })).toMatch("10 MB")
    expect(hrFileProblem({ ...file, type: "text/html" })).toMatch("PDF o una foto")
    // Hay teléfonos que no dicen el tipo: lo decide el contenido, en el servidor.
    expect(hrFileProblem({ ...file, type: "" })).toBeNull()
    expect(hrFileProblem({ name: "", size: 0, type: "application/octet-stream" })).toMatch("Elige un archivo")
  })
})
