/**
 * Recursos Humanos (migraciones 0440 y 0441): lo que la base impide aunque el servicio se equivoque o escriba un
 * importador, un script o una versión vieja de la app. Las que más pesan:
 *
 * - de una licencia no se guarda texto: ahí cabría un diagnóstico;
 * - una ausencia rechazada en Chome lleva motivo;
 * - un saldo inicial por persona y tipo de vacaciones, y un solo abono progresivo por año;
 * - una ausencia se reemplaza, se devuelve al saldo y se respalda con un certificado una sola vez;
 * - lo trasladado lleva su id de Talana, y `vac:` y `aus:` no se confunden;
 * - un archivo de RR. HH. entra al almacén cifrado con su dominio propio.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { beforeAll, describe, expect, it } from "vitest"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema })

const USER = "u-hrc"
const WORKSITE = "ws-hrc"
const ANA = "w-hrc-ana"
const LUIS = "w-hrc-luis"
const NOW = "2026-12-26T12:00:00Z"

/** El nombre de la restricción viaja en la causa que levanta Postgres; sin mirarla, cualquier fallo haría pasar la prueba. */
async function violation(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause ?? error
    return `${(cause as { constraint?: string }).constraint ?? ""} ${(cause as Error).message ?? ""}`
  }
  throw new Error("La escritura no fue rechazada")
}

let sequence = 0
function absence(extra: Partial<typeof schema.hrAbsences.$inferInsert>): typeof schema.hrAbsences.$inferInsert {
  sequence += 1
  return {
    id: `abs-${sequence}`, workerId: ANA, type: "vacaciones", vacationBucket: "normal", startsOn: "2027-01-04", endsOn: "2027-01-08",
    businessDays: 5, calendarDays: 5, status: "aprobada", source: "chome",
    ...extra,
  }
}
const insertAbsence = (extra: Partial<typeof schema.hrAbsences.$inferInsert>) => testDb.insert(schema.hrAbsences).values(absence(extra))

function file(id: string, domain: string): typeof schema.preventionSensitiveFiles.$inferInsert {
  return {
    id, domain, entityId: `doc-${id}`, subjectWorkerId: ANA, worksiteId: WORKSITE, fileName: "contrato.pdf", mimeType: "application/pdf",
    fileSize: 10, encryptedFilePath: `hr/${id}.enc`, sourceChecksum: "a".repeat(64), encryptedChecksum: "b".repeat(64), iv: "iv", authTag: "tag",
    keyVersion: "v1", createdByUserId: USER, createdAt: NOW,
  }
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.users).values({ id: USER, name: "Recursos Humanos", email: "rrhh-hrc@chome.test", hashedPassword: "hash", isActive: true, createdAt: NOW, updatedAt: NOW })
  await testDb.insert(schema.worksites).values({ id: WORKSITE, name: "Faena A", code: "HRC-A", isActive: true, createdAt: NOW, updatedAt: NOW })
  await testDb.insert(schema.workers).values([
    { id: ANA, firstName: "Ana", lastName: "Prueba", worksiteId: WORKSITE },
    { id: LUIS, firstName: "Luis", lastName: "Prueba", worksiteId: WORKSITE },
  ])
})

describe("hr_people y hr_worksites", () => {
  it("una persona tiene a lo más una jefatura, y no es ella misma", async () => {
    await testDb.insert(schema.hrPeople).values({ workerId: ANA, managerWorkerId: LUIS })
    const both = testDb.insert(schema.hrPeople).values({ workerId: LUIS, managerWorkerId: ANA, managerUserId: USER })
    expect(await violation(both)).toContain("hr_people_single_manager")
    const itself = testDb.insert(schema.hrPeople).values({ workerId: LUIS, managerWorkerId: LUIS })
    expect(await violation(itself)).toContain("hr_people_not_own_manager")
  })

  it("pasar a Chome deja la fecha, en la persona y en la faena", async () => {
    expect(await violation(testDb.insert(schema.hrPeople).values({ workerId: LUIS, absencesSource: "chome" }))).toContain("hr_people_switched_has_date")
    expect(await violation(testDb.insert(schema.hrWorksites).values({ worksiteId: WORKSITE, absencesSource: "chome" }))).toContain("hr_worksites_open_has_date")
  })

  it("acredita entre 0 y 10 años de otros empleadores", async () => {
    expect(await violation(testDb.insert(schema.hrPeople).values({ workerId: LUIS, priorYears: 11 }))).toContain("hr_people_prior_years_valid")
  })
})

describe("hr_absences · salud", () => {
  it("una licencia se guarda sin comentario ni motivo", async () => {
    await insertAbsence({ type: "licencia_medica", vacationBucket: null })
    expect(await violation(insertAbsence({ type: "licencia_medica", vacationBucket: null, comment: "Operación" }))).toContain("hr_absences_health_without_text")
    expect(await violation(insertAbsence({ type: "licencia_maternal", vacationBucket: null, sourceReason: "Postnatal" }))).toContain("hr_absences_health_without_text")
  })

  it("un permiso por salud tampoco lleva texto, y otro permiso sí", async () => {
    expect(await violation(insertAbsence({ type: "permiso_con_goce", vacationBucket: null, legalKind: "salud", comment: "Control" }))).toContain("hr_absences_health_without_text")
    await insertAbsence({ type: "permiso_con_goce", vacationBucket: null, legalKind: "otro", comment: "Trámite notarial" })
    // Sin motivo legal (nulo) la comparación no puede quedar en «desconocido» y dejar pasar o rechazar por azar.
    await insertAbsence({ type: "permiso_sin_goce", vacationBucket: null, comment: "Viaje" })
  })
})

describe("hr_absences · forma", () => {
  it("las vacaciones llevan saldo de origen y nada más lo lleva", async () => {
    expect(await violation(insertAbsence({ vacationBucket: null }))).toContain("hr_absences_bucket_valid")
    expect(await violation(insertAbsence({ type: "permiso_con_goce", vacationBucket: "normal" }))).toContain("hr_absences_bucket_valid")
  })

  it("el motivo legal sólo va en un permiso", async () => {
    expect(await violation(insertAbsence({ legalKind: "matrimonio" }))).toContain("hr_absences_legal_kind_valid")
    expect(await violation(insertAbsence({ type: "licencia_medica", vacationBucket: null, legalKind: "salud" }))).toContain("hr_absences_legal_kind_valid")
  })

  it("medio día y por horas son de un solo día, y las horas van de a dos", async () => {
    const permit = { type: "permiso_con_goce", vacationBucket: null, endsOn: "2027-01-04", calendarDays: 1 } as const
    await insertAbsence({ ...permit, unit: "medio_dia", halfDayPart: "tarde", businessDays: 0.5 })
    await insertAbsence({ ...permit, unit: "horas", businessDays: 0 })
    await insertAbsence({ ...permit, unit: "horas", businessDays: 0, startTime: "09:00", endTime: "11:30" })
    expect(await violation(insertAbsence({ unit: "medio_dia", businessDays: 0.5 }))).toContain("hr_absences_partial_day_valid")
    expect(await violation(insertAbsence({ ...permit, unit: "horas", businessDays: 0, startTime: "09:00" }))).toContain("hr_absences_times_valid")
    expect(await violation(insertAbsence({ ...permit, unit: "horas", businessDays: 0, startTime: "11:00", endTime: "09:00" }))).toContain("hr_absences_times_valid")
    expect(await violation(insertAbsence({ ...permit, startTime: "09:00", endTime: "11:00" }))).toContain("hr_absences_times_valid")
    await insertAbsence({ ...permit, unit: "horas", businessDays: 0, startTime: "20:00", endTime: "23:59" })
    expect(await violation(insertAbsence({ ...permit, unit: "horas", businessDays: 0, startTime: "20:00", endTime: "24:30" }))).toContain("hr_absences_times_valid")
  })

  it("a una ausencia la reemplaza una sola", async () => {
    const old = absence({ status: "anulada" })
    await testDb.insert(schema.hrAbsences).values(old)
    await insertAbsence({ replacesAbsenceId: old.id })
    expect(await violation(insertAbsence({ replacesAbsenceId: old.id }))).toContain("hr_absences_replaces_unique")
  })

  it("lo pendiente dice a quién le toca y un rechazo en Chome dice por qué", async () => {
    expect(await violation(insertAbsence({ status: "solicitada" }))).toContain("hr_absences_pending_has_approver")
    await insertAbsence({ status: "solicitada", approverLevel: "jefatura", approverUserId: USER })
    expect(await violation(insertAbsence({ status: "rechazada" }))).toContain("hr_absences_rejected_has_reason")
    expect(await violation(insertAbsence({ status: "rechazada", decisionReason: "  " }))).toContain("hr_absences_rejected_has_reason")
    await insertAbsence({ status: "rechazada", source: "talana", externalId: "vac:900" })
  })

  it("lo que viene de Talana trae su id, y vacaciones y ausencias son dos numeraciones", async () => {
    expect(await violation(insertAbsence({ source: "talana" }))).toContain("hr_absences_talana_has_id")
    await insertAbsence({ source: "talana", externalId: "vac:77" })
    await insertAbsence({ source: "talana", externalId: "aus:77", type: "licencia_medica", vacationBucket: null })
    expect(await violation(insertAbsence({ source: "talana", externalId: "vac:77" }))).toContain("hr_absences_external_id_unique")
    expect(await violation(insertAbsence({ source: "talana", externalId: "77" }))).toContain("hr_absences_external_id_valid")
  })
})

describe("hr_vacation_entries", () => {
  const entry = (id: string, extra: Partial<typeof schema.hrVacationEntries.$inferInsert>) => testDb.insert(schema.hrVacationEntries)
    .values({ id, workerId: ANA, bucket: "normal", kind: "apertura", days: 12.4583, effectiveOn: "2026-12-26", ...extra })

  it("un saldo inicial por persona y tipo, con sus cuatro decimales", async () => {
    await entry("e1", {})
    await entry("e2", { bucket: "progresivo", days: 1 })
    expect(await violation(entry("e3", {}))).toContain("hr_vacation_entries_opening_unique")
    const rows = await testDb.select({ id: schema.hrVacationEntries.id, days: schema.hrVacationEntries.days }).from(schema.hrVacationEntries)
    expect(rows.find((row) => row.id === "e1")?.days).toBe(12.4583)
  })

  it("los días progresivos se abonan una vez por año, aunque cambie el aniversario, y en su saldo", async () => {
    await entry("p1", { bucket: "progresivo", kind: "progresivo_anual", days: 2, effectiveOn: "2027-03-01" })
    expect(await violation(entry("p2", { bucket: "progresivo", kind: "progresivo_anual", days: 2, effectiveOn: "2027-05-15" }))).toContain("hr_vacation_entries_progressive_unique")
    await entry("p2", { bucket: "progresivo", kind: "progresivo_anual", days: 2, effectiveOn: "2028-03-01" })
    expect(await violation(entry("p3", { kind: "progresivo_anual", days: 2, effectiveOn: "2028-03-01" }))).toContain("hr_vacation_entries_progressive_bucket")
  })

  it("un ajuste dice por qué y no es cero", async () => {
    expect(await violation(entry("a1", { kind: "ajuste", days: 1 }))).toContain("hr_vacation_entries_adjustment_valid")
    expect(await violation(entry("a2", { kind: "ajuste", days: 0, reason: "Corrección" }))).toContain("hr_vacation_entries_adjustment_valid")
    await entry("a3", { kind: "ajuste", days: -0.5, reason: "Medio día mal contado" })
  })

  it("los días de una ausencia anulada vuelven una sola vez", async () => {
    const voided = absence({ status: "anulada", inOpening: true })
    await testDb.insert(schema.hrAbsences).values(voided)
    const refund = { kind: "ajuste", days: 5, reason: "Devolución", absenceId: voided.id }
    await entry("r1", refund)
    expect(await violation(entry("r2", refund))).toContain("hr_vacation_entries_refund_unique")
  })
})

describe("hr_documents y almacén cifrado", () => {
  it("el almacén acepta el dominio de RR. HH. y su lectura queda en el registro de accesos", async () => {
    await testDb.insert(schema.preventionSensitiveFiles).values(file("f1", "hr"))
    expect(await violation(testDb.insert(schema.preventionSensitiveFiles).values(file("f2", "rrhh")))).toContain("prevention_sensitive_file_domain_valid")
    await testDb.insert(schema.preventionSensitiveAccessAudit).values({
      id: "sa1", domain: "hr", entityId: "doc-f1", subjectWorkerId: ANA, worksiteId: WORKSITE, actorUserId: USER,
      action: "read_hr_document", purpose: "Ver documento laboral", outcome: "granted", createdAt: NOW,
    })
  })

  it("un documento anulado dice cuándo, y un comprobante de Talana entra una sola vez", async () => {
    const document = (id: string, extra: Partial<typeof schema.hrDocuments.$inferInsert>) => testDb.insert(schema.hrDocuments)
      .values({ id, workerId: ANA, kind: "comprobante_vacaciones", title: "Comprobante", fileId: "f1", source: "talana", externalId: "cvac:77", ...extra })
    await document("d1", {})
    expect(await violation(document("d2", {}))).toContain("hr_documents_external_id_unique")
    expect(await violation(document("d3", { externalId: "vac:78" }))).toContain("hr_documents_external_id_valid")
    expect(await violation(document("d4", { externalId: "cvac:79", status: "anulado" }))).toContain("hr_documents_void_valid")
  })

  it("una ausencia tiene un solo certificado vigente", async () => {
    const permit = absence({ type: "permiso_con_goce", vacationBucket: null, legalKind: "matrimonio" })
    await testDb.insert(schema.hrAbsences).values(permit)
    const certificate = (id: string, extra: Partial<typeof schema.hrDocuments.$inferInsert> = {}) => testDb.insert(schema.hrDocuments)
      .values({ id, workerId: ANA, kind: "certificado", title: "Certificado", fileId: "f1", source: "chome", absenceId: permit.id, ...extra })
    await certificate("c1", { status: "anulado", voidedAt: NOW })
    await certificate("c2")
    expect(await violation(certificate("c3"))).toContain("hr_documents_certificate_unique")
  })
})

describe("traslado y envío a Talana", () => {
  it("una corrida bloqueada dice por qué y una fallida lleva código", async () => {
    const run = (id: string, extra: Partial<typeof schema.hrTransferRuns.$inferInsert>) => testDb.insert(schema.hrTransferRuns)
      .values({ id, trigger: "manual", mode: "simulate", ...extra })
    await run("r1", {})
    expect(await violation(run("r2", { status: "blocked" }))).toContain("hr_transfer_runs_blocked_has_reason")
    expect(await violation(run("r3", { status: "failed" }))).toContain("hr_transfer_runs_failed_has_code")
    expect(await violation(run("r4", { status: "failed", errorCode: "timeout" }))).toContain("hr_transfer_runs_error_code_valid")
    await run("r5", { status: "failed", errorCode: "TALANA_RATE_LIMITED" })
  })

  it("cada ausencia se crea y se anula en Talana una sola vez", async () => {
    const [target] = await testDb.insert(schema.hrAbsences).values(absence({ startsOn: "2027-02-01", endsOn: "2027-02-05" })).returning({ id: schema.hrAbsences.id })
    const send = (id: string, extra: Partial<typeof schema.hrTalanaOutbox.$inferInsert> = {}) => testDb.insert(schema.hrTalanaOutbox)
      .values({ id, absenceId: target!.id, operation: "crear", ...extra })
    await send("o1")
    await send("o2", { operation: "anular" })
    expect(await violation(send("o3"))).toContain("hr_talana_outbox_absence_operation_unique")
    expect(await violation(testDb.update(schema.hrTalanaOutbox).set({ status: "confirmado" }))).toContain("hr_talana_outbox_confirmed_has_date")
  })
})
