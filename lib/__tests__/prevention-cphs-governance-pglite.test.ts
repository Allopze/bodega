/**
 * Línea 2-B del plan normativo contra la migración real (0418): elección y
 * registro en la DT (art. 36 DS 44), curso de orientación (art. 32), reunión
 * extraordinaria con sugerencia desde un incidente grave (art. 39), descarte con
 * motivo, entrega manual de documentación (art. 46), entrega del acta a la
 * gerencia con acuse y pronunciamiento sobre negligencia inexcusable (art. 47).
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import { todayInChile } from "@/lib/utils"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const previousKey = process.env.PREVENTION_DATA_ENCRYPTION_KEY
const previousKeyVersion = process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION
process.env.PREVENTION_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 17).toString("base64")
process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION = "cphs-governance-test-v1"

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const cphs = await import("@/lib/services/prevention-cphs")
const { listPendingMeetingSuggestions } = await import("@/lib/services/prevention-cphs-deliveries")
const { reportPreventionIncident } = await import("@/lib/services/prevention-incidents")

afterAll(async () => {
  delete testGlobal.__db
  if (previousKey === undefined) delete process.env.PREVENTION_DATA_ENCRYPTION_KEY
  else process.env.PREVENTION_DATA_ENCRYPTION_KEY = previousKey
  if (previousKeyVersion === undefined) delete process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION
  else process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION = previousKeyVersion
  await pg.close()
})

const ACCESS = {
  userId: "u-prev",
  scope: { mode: "all" as const, ids: [] as [] },
  permissions: ["prevention:cphs:view", "prevention:cphs:manage"],
}
const SHA = "a".repeat(64)
const HEX = (n: number) => `${n}`.padStart(2, "0").repeat(32)

async function upload(file: string, domain: "cphs" | "signature" = "cphs", userId = "u-prev") {
  const dir = domain === "cphs" ? "cphs-evidence" : "signature-evidence"
  const filePath = `storage/${dir}/${file}`
  await inMemoryDb.insert(schema.preventionEvidenceUploads).values({
    path: filePath, domain, uploadedByUserId: userId, sha256: file.length > 0 ? HEX(file.length) : SHA, sizeBytes: 100, mimeType: domain === "signature" ? "image/png" : "application/pdf", createdAt: new Date().toISOString(),
  })
  return filePath
}

beforeEach(async () => {
  // Todo lo que cuelga de personas y faenas; las tablas sembradas por la migración quedan.
  await pg.exec("TRUNCATE TABLE users, worksites, prevention_evidence_uploads CASCADE")
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-1", name: "Faena A", code: "FA", isActive: true },
    { id: "ws-2", name: "Faena B", code: "FB", isActive: true },
  ])
  await inMemoryDb.insert(schema.users).values([{ id: "u-prev", name: "Prevencionista", email: "prev@example.test", hashedPassword: "x" }])
  await inMemoryDb.insert(schema.preventionCommittees).values({ id: "c-1", worksiteId: "ws-1", name: "CPHS Faena A", constitutedOn: "2026-01-10", mandateEndsOn: "2028-01-10", createdByUserId: "u-prev" })
  await inMemoryDb.insert(schema.workers).values([
    { id: "w-1", rut: "11111111-1", firstName: "Ana", lastName: "Pérez", worksiteId: "ws-1" },
    { id: "w-2", rut: "22222222-2", firstName: "Luis", lastName: "Soto", worksiteId: "ws-1" },
    { id: "w-3", rut: "33333333-3", firstName: "Eva", lastName: "Rojas", worksiteId: "ws-2" },
  ] as never)
})

describe("elección y registro del acta en la DT", () => {
  it("guarda la elección con el plazo de 15 días hábiles y exige el acta subida", async () => {
    const minutesPath = await upload("acta-eleccion.pdf")
    const election = await cphs.recordCommitteeElection({
      committeeId: "c-1", heldOn: "2026-03-02", minutesPath, eligibleVoters: 30, votesCast: 25,
      results: [{ workerId: "w-1", votes: 12, seat: "titular" }, { workerId: "w-2", votes: 8, seat: "suplente" }],
    }, ACCESS)
    expect(election.dtRegistrationDueOn).toBe("2026-03-23")
    expect(election.results).toEqual([
      { workerId: "w-1", name: "Pérez, Ana", votes: 12, seat: "titular" },
      { workerId: "w-2", name: "Soto, Luis", votes: 8, seat: "suplente" },
    ])

    // Un archivo que no pasó por la subida no vale como acta.
    await expect(cphs.recordCommitteeElection({
      committeeId: "c-1", heldOn: "2026-03-02", minutesPath: "storage/cphs-evidence/inventado.pdf", eligibleVoters: 30, votesCast: 25,
      results: [{ workerId: "w-1", votes: 12, seat: "titular" }],
    }, ACCESS)).rejects.toThrow(/subido a la plataforma/)
  })

  it("rechaza votos que no cuadran y personas de otra faena", async () => {
    const minutesPath = await upload("acta-2.pdf")
    await expect(cphs.recordCommitteeElection({
      committeeId: "c-1", heldOn: "2026-03-02", minutesPath, eligibleVoters: 10, votesCast: 11,
      results: [{ workerId: "w-1", votes: 5, seat: "titular" }],
    }, ACCESS)).rejects.toThrow(/superar/)
    await expect(cphs.recordCommitteeElection({
      committeeId: "c-1", heldOn: "2026-03-02", minutesPath, eligibleVoters: 30, votesCast: 25,
      results: [{ workerId: "w-3", votes: 5, seat: "titular" }],
    }, ACCESS)).rejects.toThrow(/faena del comité/)
  })

  it("registrar en la DT cierra la elección pendiente y no admite fecha anterior a la elección", async () => {
    const minutesPath = await upload("acta-3.pdf")
    await cphs.recordCommitteeElection({
      committeeId: "c-1", heldOn: "2026-03-02", minutesPath, eligibleVoters: 30, votesCast: 25,
      results: [{ workerId: "w-1", votes: 12, seat: "titular" }],
    }, ACCESS)
    await expect(cphs.recordCommitteeDtRegistration({ committeeId: "c-1", dtRegisteredOn: "2026-03-01", dtRegistrationReference: "DT-1" }, ACCESS)).rejects.toThrow()
    await cphs.recordCommitteeDtRegistration({ committeeId: "c-1", dtRegisteredOn: "2026-03-20", dtRegistrationReference: "DT-2026-77" }, ACCESS)
    const [election] = await cphs.listCommitteeElections("c-1", ACCESS)
    expect(election).toMatchObject({ dtRegisteredOn: "2026-03-20", dtReference: "DT-2026-77" })
    expect(election!.dtAssessment.status).toBe("en_plazo")
  })
})

describe("curso de orientación", () => {
  async function addMember() {
    return cphs.addCommitteeMember({ committeeId: "c-1", workerId: "w-1", representation: "workers", seat: "titular" }, ACCESS)
  }

  it("sin archivo se rechaza y con archivo queda registrado", async () => {
    const member = await addMember()
    await expect(cphs.recordMemberOrientationCourse({ memberId: member.id, courseOn: "2026-02-01" }, ACCESS)).rejects.toThrow()
    await expect(cphs.recordMemberOrientationCourse({ memberId: member.id, courseOn: "2026-02-01", evidencePath: "" }, ACCESS)).rejects.toThrow()

    const evidencePath = await upload("curso.pdf")
    const updated = await cphs.recordMemberOrientationCourse({ memberId: member.id, courseOn: "2026-02-01", evidencePath }, ACCESS)
    expect(updated).toMatchObject({ orientationCourseOn: "2026-02-01", orientationCoursePath: evidencePath })
  })

  it("toma como respaldo la sesión de orientación de Capacitación, con su certificado", async () => {
    const member = await addMember()
    const certificate = await upload("cert-sesion.pdf")
    await inMemoryDb.insert(schema.preventionCourseSessions).values({
      id: "s-1", worksiteId: "ws-1", kind: "orientacion_cphs", title: "Orientación CPHS", startsOn: "2026-02-03", endsOn: "2026-02-03", durationMinutes: 240,
      facilitatorName: "Relator", certificatePath: certificate, status: "cerrada", createdByUserId: "u-prev",
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never)
    await inMemoryDb.insert(schema.preventionCourseAttendees).values({ id: "a-1", sessionId: "s-1", workerId: "w-1", attended: true, createdAt: new Date().toISOString() })

    const bySession = await cphs.listOrientationSessionsByWorker(["w-1"])
    expect(bySession.get("w-1")?.sessionId).toBe("s-1")
    const updated = await cphs.adoptOrientationSessionForMember({ memberId: member.id, sessionId: "s-1" }, ACCESS)
    expect(updated).toMatchObject({ orientationCourseOn: "2026-02-03", orientationCoursePath: certificate })
  })
})

describe("reunión extraordinaria", () => {
  const incident = {
    clientSubmissionId: "inc-grave-1",
    worksiteId: "ws-1",
    companyName: "Chome",
    eventType: "work_accident" as const,
    occurredAt: "2026-08-10T12:00:00.000Z",
    knownAt: "2026-08-10T12:30:00.000Z",
    location: "Frente de trabajo",
    initialNarrative: "Caída de altura con lesión grave de una persona trabajadora.",
    actualSeverity: "serious" as const,
    potentialSeverity: "high" as const,
    operationsSuspended: true,
    evacuated: false,
    isFatalOrSerious: true,
    immediateMeasures: "Se suspendió la faena y se evacuó a la persona.",
    people: [],
  }
  const incidentAccess = { ctx: { userId: "u-prev" }, scope: { mode: "all" as const, ids: [] as [] }, permissions: ["prevention:incidents:view", "prevention:incidents:report"] }

  it("un incidente grave deja UNA sugerencia, idempotente, y la reunión citada la resuelve", async () => {
    const first = await reportPreventionIncident({ input: incident, access: incidentAccess as never })
    await reportPreventionIncident({ input: incident, access: incidentAccess as never })
    const pending = await listPendingMeetingSuggestions(inMemoryDb as never, "c-1")
    expect(pending).toHaveLength(1)
    expect(pending[0]).toMatchObject({ reason: "accidente_grave", sourceRef: `incident:${first.incident.id}` })

    const meeting = await cphs.scheduleCommitteeMeeting({
      committeeId: "c-1", meetingType: "extraordinary", scheduledFor: "2026-08-12T15:00:00.000Z", agenda: "Accidente grave del 10 de agosto",
      extraordinaryReason: "accidente_grave", triggerRef: pending[0]!.sourceRef, suggestionId: pending[0]!.id,
    }, ACCESS)
    expect(meeting).toMatchObject({ meetingType: "extraordinary", extraordinaryReason: "accidente_grave", triggerRef: `incident:${first.incident.id}` })
    expect(await listPendingMeetingSuggestions(inMemoryDb as never, "c-1")).toHaveLength(0)
    const [resolved] = await inMemoryDb.select().from(schema.preventionCommitteeMeetingSuggestions)
    expect(resolved!.resolvedMeetingId).toBe(meeting.id)
  })

  it("una extraordinaria exige motivo y una ordinaria no lo admite", async () => {
    await expect(cphs.scheduleCommitteeMeeting({ committeeId: "c-1", meetingType: "extraordinary", scheduledFor: "2026-08-12T15:00:00.000Z", agenda: "Reunión sin motivo declarado" }, ACCESS)).rejects.toThrow()
    await expect(cphs.scheduleCommitteeMeeting({ committeeId: "c-1", meetingType: "ordinary", scheduledFor: "2026-08-12T15:00:00.000Z", agenda: "Sesión ordinaria con motivo", extraordinaryReason: "accidente_fatal" }, ACCESS)).rejects.toThrow()
  })

  it("descartar exige un motivo de al menos 5 caracteres y la saca de pendientes", async () => {
    await reportPreventionIncident({ input: { ...incident, clientSubmissionId: "inc-grave-2" }, access: incidentAccess as never })
    const [pending] = await listPendingMeetingSuggestions(inMemoryDb as never, "c-1")
    await expect(cphs.dismissMeetingSuggestion({ suggestionId: pending!.id, reason: "no" }, ACCESS)).rejects.toThrow()
    await cphs.dismissMeetingSuggestion({ suggestionId: pending!.id, reason: "Ya se trató en la sesión ordinaria" }, ACCESS)
    expect(await listPendingMeetingSuggestions(inMemoryDb as never, "c-1")).toHaveLength(0)
    await expect(cphs.dismissMeetingSuggestion({ suggestionId: pending!.id, reason: "Otro motivo cualquiera" }, ACCESS)).rejects.toThrow(/ya fue/)
  })
})

describe("documentación recibida por el comité", () => {
  it("registra una entrega manual con quién la recibió y la lista como manual", async () => {
    await cphs.registerCommitteeDelivery({ committeeId: "c-1", kind: "miper", title: "Matriz de riesgos, versión 3", deliveredOn: "2026-11-02", receivedByName: "Ana Pérez" }, ACCESS)
    const side = await cphs.getCommitteeSideData("c-1", ACCESS)
    expect(side?.deliveries).toHaveLength(1)
    expect(side?.deliveries[0]).toMatchObject({ kind: "miper", title: "Matriz de riesgos, versión 3", receivedByName: "Ana Pérez", automatic: false })
    await expect(cphs.registerCommitteeDelivery({ committeeId: "c-1", kind: "miper", title: "Sin receptor", deliveredOn: "2026-11-02", receivedByName: "" }, ACCESS)).rejects.toThrow()
    await expect(cphs.registerCommitteeDelivery({ committeeId: "c-1", kind: "miper", title: "Futura", deliveredOn: "2999-01-01", receivedByName: "Ana Pérez" }, ACCESS)).rejects.toThrow(/futura/)
  })
})

describe("acta: entrega a la gerencia y negligencia inexcusable", () => {
  async function closedMeeting() {
    const company = await cphs.addCommitteeMember({ committeeId: "c-1", workerId: "w-1", representation: "company", seat: "titular" }, ACCESS)
    const workers = await cphs.addCommitteeMember({ committeeId: "c-1", workerId: "w-2", representation: "workers", seat: "titular" }, ACCESS)
    const meeting = await cphs.scheduleCommitteeMeeting({ committeeId: "c-1", meetingType: "ordinary", scheduledFor: "2026-06-10T15:00:00.000Z", agenda: "Sesión ordinaria de junio" }, ACCESS)
    const heldAt = "2026-06-10T15:30:00.000Z"
    expect(Date.parse(heldAt)).toBeLessThan(Date.now())
    const result = await cphs.closeCommitteeMeeting({
      meetingId: meeting.id, expectedVersion: meeting.version, heldAt, minutes: "Se revisaron los incidentes del mes y se tomaron acuerdos.",
      minutesPath: await upload("acta-firmada-cierre.pdf"),
      attendedMemberIds: [company.id, workers.id],
      negligenceRulings: [{ subject: "Incidente EV-2026-0001", decision: "no_hubo", note: "Falla del equipo" }],
    }, ACCESS)
    return result.meeting
  }

  it("el pronunciamiento queda como acuerdo tipificado, sin CAPA, y sale en el acta", async () => {
    const meeting = await closedMeeting()
    const doc = await cphs.getCommitteeMinutesDocument(meeting.id, ACCESS)
    expect(doc?.agreements).toHaveLength(1)
    expect(doc?.agreements[0]).toMatchObject({ description: expect.stringContaining("[Negligencia inexcusable] No hubo negligencia inexcusable · Incidente EV-2026-0001"), targetDate: null })
    expect(doc?.attendance.filter((row) => row.attended)).toHaveLength(2)
  })

  it("entrega el acta a la gerencia con el acuse en papel una sola vez", async () => {
    const meeting = await closedMeeting()
    const paperPath = await upload("acuse.png", "signature")
    const sent = await cphs.markMinutesSentToManagement({
      meetingId: meeting.id, receiverSignature: { method: "papel", signerName: "Gerente General", paperEvidencePath: paperPath },
    }, ACCESS)
    expect(sent.sentToManagementAt).not.toBeNull()
    const signatures = await inMemoryDb.select().from(schema.preventionSignatures).where(eq(schema.preventionSignatures.subjectId, meeting.id))
    expect(signatures).toHaveLength(1)
    expect(signatures[0]).toMatchObject({ subjectType: "committee_minutes", role: "receptor", method: "papel" })
    await expect(cphs.markMinutesSentToManagement({ meetingId: meeting.id }, ACCESS)).rejects.toThrow(/ya fue entregada/)
  })

  it("no entrega un acta que no está cerrada", async () => {
    const meeting = await cphs.scheduleCommitteeMeeting({ committeeId: "c-1", meetingType: "ordinary", scheduledFor: "2026-06-10T15:00:00.000Z", agenda: "Sesión todavía abierta" }, ACCESS)
    await expect(cphs.markMinutesSentToManagement({ meetingId: meeting.id }, ACCESS)).rejects.toThrow(/cerrada/)
  })
})

describe("alcance", () => {
  it("sin permiso de gestión no registra nada", async () => {
    const viewer = { ...ACCESS, permissions: ["prevention:cphs:view"] }
    await expect(cphs.registerCommitteeDelivery({ committeeId: "c-1", kind: "otro", title: "Documento", deliveredOn: todayInChile(), receivedByName: "Ana Pérez" }, viewer)).rejects.toThrow()
  })
})

describe("cierre normativo: mandato, asistente de elección, acta firmada y pronunciamiento con incidente", () => {
  it("CTL-06: el mandato no pasa de 2 años desde la constitución", async () => {
    await expect(cphs.constituteCommittee({
      worksiteId: "ws-2", name: "CPHS Faena B", constitutedOn: "2026-03-01", mandateEndsOn: "2028-03-02",
    }, ACCESS)).rejects.toThrow(/2 años/)
    const ok = await cphs.constituteCommittee({
      worksiteId: "ws-2", name: "CPHS Faena B", constitutedOn: "2026-03-01", mandateEndsOn: "2028-03-01",
    }, ACCESS)
    expect(ok.mandateEndsOn).toBe("2028-03-01")
  })

  it("CTL-06: la elección guarda convocatoria, modalidad y designación patronal; la convocatoria exige 15 días", async () => {
    const minutesPath = await upload("acta-eleccion-asistente.pdf")
    const base = {
      committeeId: "c-1", heldOn: "2026-03-20", minutesPath, eligibleVoters: 30, votesCast: 25,
      results: [{ workerId: "w-1", votes: 12, seat: "titular" as const }],
    }
    await expect(cphs.recordCommitteeElection({ ...base, convenedOn: "2026-03-10", modality: "presencial" }, ACCESS)).rejects.toThrow(/15 días de anticipación/)
    const election = await cphs.recordCommitteeElection({
      ...base, convenedOn: "2026-03-05", modality: "mixta",
      employerDesignation: [{ name: "Gerente de Operaciones", seat: "titular" }, { name: "Jefa de Taller", seat: "suplente" }],
    }, ACCESS)
    expect(election).toMatchObject({ convenedOn: "2026-03-05", modality: "mixta" })
    expect(election.employerDesignation).toEqual([
      { name: "Gerente de Operaciones", seat: "titular", userId: null },
      { name: "Jefa de Taller", seat: "suplente", userId: null },
    ])
    await expect(cphs.recordCommitteeElection({ ...base, convenedOn: "2026-03-05", modality: "telepatica" as never }, ACCESS)).rejects.toThrow()
  })

  async function quorumMembers() {
    const company = await cphs.addCommitteeMember({ committeeId: "c-1", workerId: "w-1", representation: "company", seat: "titular" }, ACCESS)
    const workers = await cphs.addCommitteeMember({ committeeId: "c-1", workerId: "w-2", representation: "workers", seat: "titular" }, ACCESS)
    return [company.id, workers.id]
  }
  const HELD_AT = "2026-06-10T15:30:00.000Z"
  const MINUTES = "Se revisaron los incidentes del mes y se tomaron acuerdos."

  it("CTL-09: cerrar sin acta firmada se rechaza y con ella queda guardada", async () => {
    const attended = await quorumMembers()
    const meeting = await cphs.scheduleCommitteeMeeting({ committeeId: "c-1", meetingType: "ordinary", scheduledFor: "2026-06-10T15:00:00.000Z", agenda: "Sesión ordinaria de junio" }, ACCESS)
    // El corte se fija por la fecha de creación: una reunión creada ahora es posterior.
    await inMemoryDb.update(schema.preventionCommitteeMeetings).set({ createdAt: "2027-01-05T12:00:00.000Z" }).where(eq(schema.preventionCommitteeMeetings.id, meeting.id))
    const input = { meetingId: meeting.id, expectedVersion: meeting.version, heldAt: HELD_AT, minutes: MINUTES, attendedMemberIds: attended }

    await expect(cphs.closeCommitteeMeeting(input, ACCESS)).rejects.toThrow(/acta firmada/)
    // Un archivo que no pasó por la subida no vale.
    await expect(cphs.closeCommitteeMeeting({ ...input, minutesPath: "storage/cphs-evidence/inventada.pdf" }, ACCESS)).rejects.toThrow(/subido a la plataforma/)

    const minutesPath = await upload("acta-firmada-ctl09.pdf")
    const closed = await cphs.closeCommitteeMeeting({ ...input, minutesPath }, ACCESS)
    expect(closed.meeting).toMatchObject({ status: "closed", minutesPath })
  })

  it("CTL-09: una reunión anterior al corte se cierra como antes, sin acta firmada", async () => {
    const attended = await quorumMembers()
    const meeting = await cphs.scheduleCommitteeMeeting({ committeeId: "c-1", meetingType: "ordinary", scheduledFor: "2026-06-10T15:00:00.000Z", agenda: "Sesión ordinaria de junio" }, ACCESS)
    await inMemoryDb.update(schema.preventionCommitteeMeetings).set({ createdAt: "2026-06-01T12:00:00.000Z" }).where(eq(schema.preventionCommitteeMeetings.id, meeting.id))
    const closed = await cphs.closeCommitteeMeeting({
      meetingId: meeting.id, expectedVersion: meeting.version, heldAt: HELD_AT, minutes: MINUTES, attendedMemberIds: attended,
    }, ACCESS)
    expect(closed.meeting).toMatchObject({ status: "closed", minutesPath: null })
  })

  it("CTL-11: el pronunciamiento guarda el incidente de la reunión y la ficha lo lee", async () => {
    const attended = await quorumMembers()
    const incidentAccess = { ctx: { userId: "u-prev" }, scope: { mode: "all" as const, ids: [] as [] }, permissions: ["prevention:incidents:view", "prevention:incidents:report"] }
    const reported = await reportPreventionIncident({
      input: {
        clientSubmissionId: "inc-ctl11", worksiteId: "ws-1", companyName: "Chome", eventType: "work_accident" as const,
        occurredAt: "2026-06-09T12:00:00.000Z", knownAt: "2026-06-09T12:30:00.000Z", location: "Frente de trabajo",
        initialNarrative: "Caída de altura con lesión grave de una persona trabajadora.", actualSeverity: "serious" as const,
        potentialSeverity: "high" as const, operationsSuspended: true, evacuated: false, isFatalOrSerious: true,
        immediateMeasures: "Se suspendió la faena y se evacuó a la persona.", people: [],
      },
      access: incidentAccess as never,
    })
    const incidentId = reported.incident.id
    const meeting = await cphs.scheduleCommitteeMeeting({
      committeeId: "c-1", meetingType: "extraordinary", scheduledFor: "2026-06-10T15:00:00.000Z", agenda: "Accidente grave del 9 de junio",
      extraordinaryReason: "accidente_grave", triggerRef: `incident:${incidentId}`,
    }, ACCESS)
    await inMemoryDb.update(schema.preventionCommitteeMeetings).set({ createdAt: "2026-06-01T12:00:00.000Z" }).where(eq(schema.preventionCommitteeMeetings.id, meeting.id))
    await cphs.closeCommitteeMeeting({
      meetingId: meeting.id, expectedVersion: meeting.version, heldAt: HELD_AT, minutes: MINUTES, attendedMemberIds: attended,
      negligenceRulings: [{ subject: "Caída de altura", decision: "no_hubo", note: "Falla del arnés" }],
    }, ACCESS)

    const [agreement] = await inMemoryDb.select().from(schema.preventionCommitteeAgreements)
    expect(agreement!.incidentId).toBe(incidentId)
    const rulings = await cphs.listIncidentCphsRulings(incidentId, ACCESS)
    expect(rulings).toHaveLength(1)
    expect(rulings[0]).toMatchObject({ meetingId: meeting.id, committeeName: "CPHS Faena A" })
    // Sin permiso de CPHS o fuera de alcance, la ficha no ve nada.
    expect(await cphs.listIncidentCphsRulings(incidentId, { ...ACCESS, permissions: [] })).toEqual([])
    expect(await cphs.listIncidentCphsRulings(incidentId, { ...ACCESS, scope: { mode: "some", ids: ["ws-2"] } })).toEqual([])
  })
})

describe("IR-14 (F77): los rechazos del acta hablan de negocio", () => {
  const closing = (agreements: unknown[]) => ({
    meetingId: "no-importa", expectedVersion: 1, heldAt: "2026-06-10T15:30:00.000Z",
    minutes: "Se revisaron los incidentes del mes y se tomaron acuerdos.", agreements,
  })

  it("un acuerdo sin plazo dice qué falta y no «Cadena inválida: debe coincidir con el patrón»", async () => {
    const attempt = cphs.closeCommitteeMeeting(closing([{ description: "Reforzar la señalética", actionDescription: "Instalar letreros", targetDate: "" }]), ACCESS)
    await expect(attempt).rejects.toThrow(/Indica el plazo del acuerdo/)
    await expect(attempt).rejects.not.toThrow(/patr[oó]n|pattern/i)
  })

  it("un plazo que no existe en el calendario también se rechaza con el mismo texto", async () => {
    await expect(cphs.closeCommitteeMeeting(closing([{ description: "Reforzar la señalética", actionDescription: "Instalar letreros", targetDate: "2026-02-31" }]), ACCESS))
      .rejects.toThrow(/Indica el plazo del acuerdo/)
  })

  it("las demás fechas del comité dicen cuál falta", async () => {
    await expect(cphs.constituteCommittee({ worksiteId: "ws-2", name: "CPHS Faena B", constitutedOn: "", mandateEndsOn: "2028-03-01" }, ACCESS))
      .rejects.toThrow(/Indica la fecha de constitución del comité/)
  })
})
