import { describe, expect, it } from "vitest"
import type { HrActor } from "@/lib/hr/types"
import { HR_OPEN_WORKSITE, hrActor, hrUserId, hrWorkerId, type HrCastKey } from "@/lib/testing/hr-fixture"
import type { Permission } from "@/modules/permissions"
import { absenceRights, canViewAbsence, hidesKind, type AbsenceRecord } from "./absence-view"

const TODAY = "2026-12-14"
type Absence = Partial<AbsenceRecord["absence"]>

/** Vacaciones aprobadas de Ana, que parten mañana. Luis es su jefatura y Marta administra su faena; Bruno, otra. */
function record(absence: Absence = {}, person: Partial<AbsenceRecord> = {}): AbsenceRecord {
  return {
    absence: {
      id: "a1", workerId: hrWorkerId("ana"), type: "vacaciones", legalKind: null, vacationBucket: "normal", unit: "dias",
      startsOn: "2026-12-15", endsOn: "2026-12-18", status: "aprobada", approverLevel: null, approverUserId: null, requestedByUserId: null,
      source: "chome", version: 1, ...absence,
    } as AbsenceRecord["absence"],
    firstName: "Ana", lastName: "Soto", position: "Operaria", isActive: true, worksiteId: HR_OPEN_WORKSITE, worksiteName: "Faena A",
    personSource: "chome", managerWorkerId: hrWorkerId("luis"), managerUserId: null, ...person,
  }
}

const WORDS = { approve: "aprobar", reject: "rechazar", cancel: "anular", changeDates: "cambiar", attachCertificate: "certificado" }
function can(actor: HrActor, row: AbsenceRecord, certificateId: string | null = null): string {
  const rights = absenceRights(actor, row, { certificateId, today: TODAY })
  return (Object.keys(WORDS) as (keyof typeof WORDS)[]).filter((key) => rights[key]).map((key) => WORDS[key]).join(" ")
}
const EVERYONE = ["ana", "luis", "marta", "bruno", "paula"] as const
const allCan = (row: AbsenceRecord, certificateId?: string) => EVERYONE.map((key) => can(hrActor(key), row, certificateId))

/** Recursos Humanos sin uno de sus permisos. */
const paulaWithout = (permission: Permission): HrActor => ({ ...hrActor("paula"), permissions: hrActor("paula").permissions.filter((name) => name !== permission) })
/** Tiene los permisos de Recursos Humanos y se llama igual que Ana, sin estar vinculada a su ficha. */
const lookalike: HrActor = { ...hrActor("paula"), userId: hrUserId("bruno"), workerId: null, lookalikeWorkerIds: [hrWorkerId("ana")] }

const pending: Absence = { status: "solicitada", approverLevel: "jefatura", requestedByUserId: hrUserId("ana") }
const permit: Absence = { type: "permiso_con_goce", legalKind: "otro", vacationBucket: null }
const wedding: Absence = { ...permit, legalKind: "matrimonio" }
const license: Absence = { ...permit, type: "licencia_medica", legalKind: null }

describe("qué puede hacer cada quien con una ausencia de Ana", () => {
  it.each<[string, Absence, [ana: string, luis: string, marta: string, bruno: string, paula: string]]>([
    ["pedida, la tiene la jefatura", pending, ["anular", "aprobar rechazar", "aprobar rechazar", "", "aprobar rechazar anular"]],
    ["pedida, la tiene la faena", { ...pending, approverLevel: "faena" }, ["anular", "aprobar rechazar", "aprobar rechazar", "", "aprobar rechazar anular"]],
    ["pedida, la tiene Recursos Humanos", { ...pending, approverLevel: "rrhh" }, ["anular", "", "", "", "aprobar rechazar anular"]],
    ["pedida, y la da la ley", { ...pending, ...wedding, approverLevel: "rrhh" }, ["anular certificado", "", "", "", "aprobar anular certificado"]],
    ["aprobada, parte mañana", {}, ["", "anular", "anular", "", "anular cambiar"]],
    ["aprobada, parte hoy", { startsOn: TODAY }, ["", "", "", "", "anular cambiar"]],
    ["aprobada por unas horas", { ...permit, unit: "horas" }, ["", "anular", "anular", "", "anular"]],
    ["aprobada por medio día", { ...permit, unit: "medio_dia" }, ["", "anular", "anular", "", "anular"]],
    ["aprobada, y la da la ley", wedding, ["certificado", "", "", "", "anular cambiar certificado"]],
    ["licencia", license, ["", "", "", "", "anular cambiar"]],
    ["rechazada", { ...wedding, status: "rechazada" }, ["", "", "", "", ""]],
    ["anulada", { ...wedding, status: "anulada" }, ["", "", "", "", ""]],
  ])("%s", (_name, absence, expected) => {
    expect(allCan(record(absence))).toEqual(expected)
    // Mientras Talana mande en sus ausencias, nada se toca en Chome.
    expect(allCan(record(absence, { personSource: "talana" }))).toEqual(["", "", "", "", ""])
  })

  it("con el certificado puesto, la persona lo cambia sólo mientras nadie resuelve; Recursos Humanos, siempre", () => {
    expect(allCan(record({ ...pending, ...wedding, approverLevel: "rrhh" }), "doc")).toEqual(["anular certificado", "", "", "", "aprobar anular certificado"])
    expect(allCan(record(wedding), "doc")).toEqual(["", "", "", "", "anular cambiar certificado"])
  })

  it("a quien le falta un permiso no se le ofrece lo que ese permiso cuida", () => {
    expect(can(paulaWithout("rrhh:documents:view"), record(wedding))).toBe("anular cambiar")
    expect(can(paulaWithout("rrhh:health:view"), record(wedding))).toBe("anular")
    expect(can(paulaWithout("rrhh:health:view"), record())).toBe("anular cambiar")
    // Ver documentos no deja subirlos en ausencias que no gestiona.
    expect(can({ ...hrActor("marta"), permissions: [...hrActor("marta").permissions, "rrhh:documents:view", "rrhh:health:view"] }, record(wedding))).toBe("")
  })

  it("nadie resuelve ni corrige lo suyo, tampoco desde una cuenta que se llama igual", () => {
    const own = { workerId: hrWorkerId("paula") }
    expect(can(hrActor("paula"), record({ ...pending, ...own, requestedByUserId: hrUserId("paula") }))).toBe("anular")
    expect(can(hrActor("paula"), record(own))).toBe("")
    expect(can(hrActor("paula"), record({ ...own, ...wedding }))).toBe("certificado")
    expect(can(lookalike, record(pending))).toBe("anular")
    expect(can(lookalike, record())).toBe("")
    expect(can(lookalike, record(wedding), "doc")).toBe("")
    // La cuenta con que se pidió quedó sin ficha: tampoco.
    expect(can({ ...hrActor("paula"), userId: hrUserId("ana"), workerId: null }, record(pending))).toBe("anular")
  })

  it("lo pedido por quien ya no trabaja no se aprueba ni se rechaza; Recursos Humanos lo puede anular", () => {
    expect(allCan(record(pending, { isActive: false }))).toEqual(["anular", "", "", "", "anular"])
  })
})

describe("quién la ve, y quién sabe de qué es", () => {
  const see = (row: AbsenceRecord) => EVERYONE.filter((key) => canViewAbsence(hrActor(key), row))
  const know = (row: AbsenceRecord) => EVERYONE.filter((key: HrCastKey) => !hidesKind(hrActor(key), row))

  it("la persona, su jefatura, quien aprueba en su faena y Recursos Humanos", () => {
    expect(see(record())).toEqual(["ana", "luis", "marta", "paula"])
    // La jefatura también puede ser una cuenta sin ficha, de otra faena.
    expect(see(record({}, { managerWorkerId: null, managerUserId: hrUserId("bruno") }))).toEqual(["ana", "marta", "bruno", "paula"])
    expect(canViewAbsence({ ...hrActor("luis"), retired: true }, record())).toBe(false)
    // Llamarse igual nunca da acceso.
    expect(canViewAbsence({ ...lookalike, permissions: [] }, record())).toBe(false)
  })

  it("de lo que da la ley y de lo que es de salud, sólo la persona y Recursos Humanos", () => {
    expect(know(record())).toEqual([...EVERYONE])
    expect(know(record(permit))).toEqual([...EVERYONE])
    for (const absence of [wedding, license, { ...permit, legalKind: "salud" }]) expect(know(record(absence))).toEqual(["ana", "paula"])
    expect(hidesKind(paulaWithout("rrhh:health:view"), record(license))).toBe(true)
  })
})
