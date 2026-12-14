/**
 * CPHS-5 (F50, D45): «Registrar sesión realizada» convoca y cierra el acta en UNA transacción, para la sesión que ya
 * ocurrió. Contra Postgres real (PGlite): el folio, la atomicidad, que no se avise a nadie y que la actividad del programa
 * se complete dentro de la misma transacción.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime.
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const mocks = vi.hoisted(() => ({ createNotifications: vi.fn(async (..._args: unknown[]) => {}) }))
vi.mock("@/lib/services/notifications", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notifications")>()),
  createNotifications: mocks.createNotifications,
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
const cphs = await import("@/lib/services/prevention-cphs")
const { activateProgram, addProgramActivity, createProgram } = await import("@/lib/services/prevention-cphs-program")
afterAll(async () => { delete testGlobal.__db; await pg.close() })

const ALL: WorksiteScope = { mode: "all", ids: [] }
const MANAGER = { userId: "u-held", scope: ALL, permissions: ["prevention:cphs:view", "prevention:cphs:manage"] }
const VIEWER = { userId: "u-held", scope: ALL, permissions: ["prevention:cphs:view"] }

const HELD_AT = "2026-08-10T14:00:00.000Z"
const MINUTES = "Se revisaron las condiciones de trabajo y se acordó reforzar la señalización del patio."
const SIGNED = "storage/cphs-evidence/acta-firmada-1.pdf"

beforeEach(async () => {
  await pg.exec("TRUNCATE TABLE users, worksites, workers, prevention_evidence_uploads CASCADE")
  mocks.createNotifications.mockClear()
  await inMemoryDb.insert(schema.users).values({ id: "u-held", name: "Prevencionista", email: "held@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.preventionEvidenceUploads).values([1, 2, 3, 4, 5, 6].map((n) => ({
    path: `storage/cphs-evidence/acta-firmada-${n}.pdf`, domain: "cphs", uploadedByUserId: "u-held", worksiteId: null,
    sha256: "a".repeat(64), sizeBytes: 10, mimeType: "application/pdf", createdAt: new Date().toISOString(),
  })))
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-held", name: "Faena Held", code: "HLD", isActive: true },
    { id: "ws-otra", name: "Faena ajena", code: "OTR", isActive: true },
  ])
  await inMemoryDb.insert(schema.workers).values([
    { id: "wk-1", firstName: "Ana", lastName: "Rojas", worksiteId: "ws-held", isActive: true, createdAt: new Date().toISOString() },
    { id: "wk-2", firstName: "Luis", lastName: "Soto", worksiteId: "ws-held", isActive: true, createdAt: new Date().toISOString() },
  ])
  await inMemoryDb.insert(schema.preventionCommittees).values({
    id: "cphs-held", worksiteId: "ws-held", name: "CPHS Held", constitutedOn: "2026-01-15", mandateEndsOn: "2028-01-15", createdByUserId: "u-held",
  })
  await inMemoryDb.insert(schema.preventionCommitteeMembers).values([
    { id: "m-workers", committeeId: "cphs-held", workerId: "wk-1", representation: "workers", seat: "titular", status: "active" },
    { id: "m-company", committeeId: "cphs-held", workerId: "wk-2", representation: "company", seat: "titular", status: "active" },
  ])
})

const input = (extra: Record<string, unknown> = {}) => ({
  committeeId: "cphs-held", meetingType: "ordinary", heldAt: HELD_AT, minutes: MINUTES, minutesPath: SIGNED,
  attendedMemberIds: ["m-workers", "m-company"], ...extra,
})
const meetings = () => inMemoryDb.select().from(schema.preventionCommitteeMeetings)

describe("«Registrar sesión realizada» en un solo paso", () => {
  it("deja la sesión cerrada con su asistencia y su acta, sin convocarla ni avisar a nadie", async () => {
    const result = await cphs.recordHeldCommitteeMeeting(input({
      agreements: [{ description: "Reforzar la señalización", actionDescription: "Instalar letreros", targetDate: "2026-09-09" }],
    }), MANAGER)

    expect(result.meeting).toMatchObject({ status: "closed", meetingType: "ordinary", minutes: MINUTES, minutesPath: SIGNED, quorumReached: true })
    // PGlite devuelve el instante en la zona del proceso: se compara como instante, no como texto.
    expect(new Date(result.meeting.heldAt!).toISOString()).toBe(HELD_AT)
    expect(new Date(result.meeting.scheduledFor).toISOString()).toBe(HELD_AT)
    expect(result.meeting.code).toMatch(/^CPHS-\d{4}-\d{4}$/)
    expect(result.agreementsCreated).toBe(1)
    const attendance = await inMemoryDb.select().from(schema.preventionCommitteeAttendance).where(eq(schema.preventionCommitteeAttendance.meetingId, result.meeting.id))
    expect(attendance.map((row) => row.attended)).toEqual([true, true])
    // El acuerdo nace como CAPA con su plazo, igual que al cerrar un acta convocada.
    const agreement = await inMemoryDb.select().from(schema.preventionCommitteeAgreements).where(eq(schema.preventionCommitteeAgreements.meetingId, result.meeting.id))
    expect(agreement).toHaveLength(1)
    const [capa] = await inMemoryDb.select().from(schema.preventionCapaActions).where(eq(schema.preventionCapaActions.sourceId, result.meeting.id))
    expect(capa).toMatchObject({ sourceType: "cphs", targetDate: "2026-09-09" })

    // No se convoca a una sesión que ya ocurrió: ningún aviso de convocatoria.
    await new Promise((resolve) => setTimeout(resolve, 20))
    const conveningNotices = mocks.createNotifications.mock.calls.filter(([, payload]) => (payload as { dedupeKey?: string }).dedupeKey?.startsWith("cphs-meeting-convened:"))
    expect(conveningNotices).toHaveLength(0)
  })

  it("sin tabla deja «Sesión … realizada el …», y con tabla la respeta", async () => {
    const first = await cphs.recordHeldCommitteeMeeting(input(), MANAGER)
    expect(first.meeting.agenda).toMatch(/^Sesión ordinaria realizada el \d{2}-\d{2}-\d{4}\.$/)
    const second = await cphs.recordHeldCommitteeMeeting(input({ agenda: "Revisión del accidente del 7 de agosto", minutes: `${MINUTES} Segunda sesión.`, minutesPath: "storage/cphs-evidence/acta-firmada-2.pdf" }), MANAGER)
    expect(second.meeting.agenda).toBe("Revisión del accidente del 7 de agosto")
    await expect(cphs.recordHeldCommitteeMeeting(input({ agenda: "Corta", minutes: `${MINUTES} Tercera.`, minutesPath: "storage/cphs-evidence/acta-firmada-3.pdf" }), MANAGER)).rejects.toThrow(/al menos 10 caracteres/)
  })

  it("una sesión rechazada por quórum, acta firmada o asistentes no deja nada a medias y no consume folios (ver también la suite Postgres)", async () => {
    const folioOf = (code: string) => Number(code.slice(-4))
    const first = await cphs.recordHeldCommitteeMeeting(input(), MANAGER)
    // Sin quórum (sólo la representación de los trabajadores): se rechaza ANTES de reservar el folio.
    await expect(cphs.recordHeldCommitteeMeeting(input({ attendedMemberIds: ["m-workers"] }), MANAGER)).rejects.toThrow(/quórum/)
    // Sin acta firmada.
    await expect(cphs.recordHeldCommitteeMeeting(input({ minutesPath: null }), MANAGER)).rejects.toThrow(/acta firmada/)
    // Asistente que no integra el comité.
    await expect(cphs.recordHeldCommitteeMeeting(input({ attendedMemberIds: ["m-workers", "m-company", "m-ajeno"] }), MANAGER)).rejects.toThrow(/integrantes de este comité/)
    expect(await meetings()).toHaveLength(1)

    // El siguiente folio es el que sigue al primero: los rechazos previsibles no consumieron números.
    const next = await cphs.recordHeldCommitteeMeeting(input({ minutes: `${MINUTES} Otra sesión.`, minutesPath: "storage/cphs-evidence/acta-firmada-2.pdf" }), MANAGER)
    expect(folioOf(next.meeting.code)).toBe(folioOf(first.meeting.code) + 1)
  })

  it("el archivo ajeno, el incidente inexistente, el responsable inexistente y la sugerencia vencida se rechazan ANTES de reservar el folio", async () => {
    const folioOf = (code: string) => Number(code.slice(-4))
    const agreement = { description: "Reforzar la señalización", actionDescription: "Instalar letreros", targetDate: "2026-09-09" }
    const first = await cphs.recordHeldCommitteeMeeting(input({ agreements: [agreement] }), MANAGER)
    const [firstCapa] = await inMemoryDb.select().from(schema.preventionCapaActions).where(eq(schema.preventionCapaActions.sourceId, first.meeting.id))
    // Un acta que ya respalda un registro de OTRA faena no se reutiliza aquí.
    await inMemoryDb.update(schema.preventionEvidenceUploads).set({ worksiteId: "ws-otra", claimedAt: new Date().toISOString() }).where(eq(schema.preventionEvidenceUploads.path, "storage/cphs-evidence/acta-firmada-4.pdf"))
    const base = (extra: Record<string, unknown>) => input({ minutes: `${MINUTES} Intento ${Math.random()}.`, ...extra })
    await expect(cphs.recordHeldCommitteeMeeting(base({ minutesPath: "storage/cphs-evidence/acta-firmada-4.pdf" }), MANAGER)).rejects.toThrow(/otra faena/)
    await expect(cphs.recordHeldCommitteeMeeting(base({ minutesPath: "storage/cphs-evidence/inventada.pdf" }), MANAGER)).rejects.toThrow(/subido a la plataforma/)
    await expect(cphs.recordHeldCommitteeMeeting(base({
      minutesPath: "storage/cphs-evidence/acta-firmada-5.pdf",
      negligenceRulings: [{ incidentId: "inc-no-existe", subject: "Caída de altura", decision: "no_hubo" }],
    }), MANAGER)).rejects.toThrow(/incidente del pronunciamiento no existe/)
    await expect(cphs.recordHeldCommitteeMeeting(base({
      minutesPath: "storage/cphs-evidence/acta-firmada-5.pdf",
      agreements: [
        { description: "Reforzar la señalización", actionDescription: "Instalar letreros", targetDate: "2026-09-09" },
        { description: "Revisar los extintores", actionDescription: "Cambiar los vencidos", responsibleUserId: "u-no-existe", targetDate: "2026-09-09" },
      ],
    }), MANAGER)).rejects.toThrow(/responsable no existe/)
    await expect(cphs.recordHeldCommitteeMeeting(base({
      minutesPath: "storage/cphs-evidence/acta-firmada-5.pdf", meetingType: "extraordinary", extraordinaryReason: "accidente_grave", suggestionId: "sg-no-existe",
    }), MANAGER)).rejects.toThrow(/ya fue resuelta o descartada/)

    expect(await meetings()).toHaveLength(1)
    // Ninguno dejó una sesión ni una CAPA, y los folios siguen a los últimos emitidos. PGlite no reproduce el hueco de una
    // SEQUENCE nativa tras un rollback: la prueba de que no se reservan folios está en `prevention-cphs-held-meeting-postgres`.
    const next = await cphs.recordHeldCommitteeMeeting(input({
      minutes: `${MINUTES} Otra más.`, minutesPath: "storage/cphs-evidence/acta-firmada-5.pdf", agreements: [agreement],
    }), MANAGER)
    expect(folioOf(next.meeting.code)).toBe(folioOf(first.meeting.code) + 1)
    const [nextCapa] = await inMemoryDb.select().from(schema.preventionCapaActions).where(eq(schema.preventionCapaActions.sourceId, next.meeting.id))
    expect(folioOf(nextCapa!.code)).toBe(folioOf(firstCapa!.code) + 1)
  })

  it("una sugerencia de reunión extraordinaria pendiente se resuelve con la sesión registrada", async () => {
    await inMemoryDb.insert(schema.preventionCommitteeMeetingSuggestions).values({
      id: "sg-held-1", committeeId: "cphs-held", worksiteId: "ws-held", reason: "accidente_grave", sourceRef: "incident:inc-1",
    })
    const result = await cphs.recordHeldCommitteeMeeting(input({
      meetingType: "extraordinary", extraordinaryReason: "accidente_grave", triggerRef: "incident:inc-1", suggestionId: "sg-held-1",
    }), MANAGER)
    const [resolved] = await inMemoryDb.select().from(schema.preventionCommitteeMeetingSuggestions).where(eq(schema.preventionCommitteeMeetingSuggestions.id, "sg-held-1"))
    expect(resolved!.resolvedMeetingId).toBe(result.meeting.id)
    // Resuelta una vez, no se puede resolver otra vez.
    await expect(cphs.recordHeldCommitteeMeeting(input({
      minutes: `${MINUTES} Otra.`, minutesPath: "storage/cphs-evidence/acta-firmada-2.pdf",
      meetingType: "extraordinary", extraordinaryReason: "accidente_grave", triggerRef: "incident:inc-1", suggestionId: "sg-held-1",
    }), MANAGER)).rejects.toThrow(/ya fue resuelta o descartada/)
  })

  it("si algo falla DESPUÉS de convocar, todo se revierte: la sesión no queda convocada", async () => {
    // El acuerdo con un responsable inexistente falla dentro de la derivación a CAPA, ya con la sesión creada.
    await expect(cphs.recordHeldCommitteeMeeting(input({
      agreements: [{ description: "Reforzar la señalización", actionDescription: "Instalar letreros", responsibleUserId: "u-no-existe", targetDate: "2026-09-09" }],
    }), MANAGER)).rejects.toThrow()
    expect(await meetings()).toHaveLength(0)
    expect(await inMemoryDb.select().from(schema.preventionCommitteeAttendance)).toHaveLength(0)
  })

  it("la sesión ordinaria mandatoria del programa se completa en la misma transacción", async () => {
    const program = await createProgram({ committeeId: "cphs-held", year: 2026 }, MANAGER)
    await addProgramActivity({ programId: program.id, title: "Difusión inicial del programa preventivo", plannedMonth: 1 }, MANAGER)
    await activateProgram({ programId: program.id, expectedVersion: program.version }, MANAGER)

    const result = await cphs.recordHeldCommitteeMeeting(input(), MANAGER)
    const [august] = await inMemoryDb.select().from(schema.preventionCommitteeProgramActivities).where(and(
      eq(schema.preventionCommitteeProgramActivities.programId, program.id),
      eq(schema.preventionCommitteeProgramActivities.plannedMonth, 8),
      eq(schema.preventionCommitteeProgramActivities.isMandatorySession, true),
    ))
    expect(august).toMatchObject({ status: "done", reviewedInMeetingId: result.meeting.id })
  })

  it("un reintento idéntico (la señal cayó tras guardar) no registra la sesión dos veces", async () => {
    const first = await cphs.recordHeldCommitteeMeeting(input(), MANAGER)
    await expect(cphs.recordHeldCommitteeMeeting(input({ minutesPath: "storage/cphs-evidence/acta-firmada-2.pdf" }), MANAGER))
      .rejects.toThrow(new RegExp(`ya quedó registrada como ${first.meeting.code}`))
    expect(await meetings()).toHaveLength(1)
    // Otra sesión el mismo día con otra acta sí es otra sesión.
    await cphs.recordHeldCommitteeMeeting(input({ minutes: `${MINUTES} Segunda sesión del día.`, minutesPath: "storage/cphs-evidence/acta-firmada-3.pdf" }), MANAGER)
    expect(await meetings()).toHaveLength(2)
  })

  it("exige motivo si es extraordinaria, rechaza lo futuro y pide el permiso de convocar", async () => {
    await expect(cphs.recordHeldCommitteeMeeting(input({ meetingType: "extraordinary" }), MANAGER)).rejects.toThrow(/motivo de la reunión extraordinaria/)
    const extraordinary = await cphs.recordHeldCommitteeMeeting(input({ meetingType: "extraordinary", extraordinaryReason: "accidente_grave", triggerRef: "incident:inc-1" }), MANAGER)
    expect(extraordinary.meeting).toMatchObject({ meetingType: "extraordinary", extraordinaryReason: "accidente_grave", triggerRef: "incident:inc-1", status: "closed" })
    await expect(cphs.recordHeldCommitteeMeeting(input({ heldAt: new Date(Date.now() + 3 * 86_400_000).toISOString() }), MANAGER)).rejects.toThrow(/futuro/)
    await expect(cphs.recordHeldCommitteeMeeting(input(), VIEWER)).rejects.toThrow()
  })
})
