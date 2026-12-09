/**
 * 0-B (Prevención normativa) — avisos inmediatos a la DT y la SEREMI, registro
 * de un aviso ya hecho con su hora real, exclusión del accidente de trayecto,
 * hora y responsable de la suspensión, y carril opcional al mandante.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { IncidentAccess } from "@/lib/services/prevention-incidents"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite compatibility
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

const previousKey = process.env.PREVENTION_DATA_ENCRYPTION_KEY
const previousKeyVersion = process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION
process.env.PREVENTION_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 41).toString("base64")
process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION = "incident-notices-test-v1"

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  if (previousKey === undefined) delete process.env.PREVENTION_DATA_ENCRYPTION_KEY
  else process.env.PREVENTION_DATA_ENCRYPTION_KEY = previousKey
  if (previousKeyVersion === undefined) delete process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION
  else process.env.PREVENTION_DATA_ENCRYPTION_KEY_VERSION = previousKeyVersion
  await pg.close()
})

const USER_ID = "u-notices-1"
const OTHER_USER_ID = "u-notices-2"
const WS_ID = "ws-notices-1"
const FOREIGN_WS_ID = "ws-notices-foreign"

const ALL_PERMISSIONS = [
  "prevention:incidents:view", "prevention:incidents:report", "prevention:incidents:triage",
  "prevention:incidents:investigate", "prevention:incidents:notify", "prevention:incidents:close",
  "prevention:incidents:diffuse", "prevention:capa:manage",
]

function access(permissions: string[] = ALL_PERMISSIONS, userId = USER_ID, ids = [WS_ID]): IncidentAccess {
  return { ctx: { userId }, scope: { mode: "some", ids }, permissions }
}

const OCCURRED_AT = new Date(Date.now() - 60 * 60_000).toISOString()
const KNOWN_AT = new Date(Date.now() - 50 * 60_000).toISOString()

beforeEach(async () => {
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.preventionSensitiveAccessAudit)
  await inMemoryDb.delete(schema.preventionRiskReviewTriggers)
  await inMemoryDb.delete(schema.preventionIncidentShiftDiffusions)
  await inMemoryDb.delete(schema.preventionIncidentInvestigations)
  await inMemoryDb.delete(schema.preventionIncidentNotifications)
  await inMemoryDb.delete(schema.preventionIncidentPeople)
  await inMemoryDb.delete(schema.preventionIncidents)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values([
    { id: USER_ID, name: "Prevencionista", email: "notices-1@example.test", hashedPassword: "x" },
    { id: OTHER_USER_ID, name: "Jefe de terreno", email: "notices-2@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS_ID, name: "Faena Brechas", code: "FGAP", isActive: true },
    { id: FOREIGN_WS_ID, name: "Faena Ajena", code: "FGAPX", isActive: true },
  ])
})

afterEach(() => {
  vi.useRealTimers()
})

let submission = 0
async function report(overrides: Record<string, unknown> = {}) {
  const { reportPreventionIncident } = await import("@/lib/services/prevention-incidents")
  submission += 1
  const { incident } = await reportPreventionIncident({
    access: access(),
    input: {
      clientSubmissionId: `sub-notices-${submission}-${Math.random().toString(36).slice(2)}`,
      worksiteId: WS_ID,
      companyName: "Empresa Test",
      eventType: "work_accident",
      occurredAt: OCCURRED_AT,
      knownAt: KNOWN_AT,
      location: "Planta Principal",
      initialNarrative: "Evento de prueba para los huecos del flujo del expediente.",
      people: [],
      ...overrides,
    },
  })
  return incident
}


const GRAVE = {
  actualSeverity: "serious",
  potentialSeverity: "critical",
  isFatalOrSerious: true,
  operationsSuspended: true,
  immediateMeasures: "Operación detenida, área aislada y atención de emergencia activada.",
}

async function lanesOf(incidentId: string) {
  const rows = await inMemoryDb.select().from(schema.preventionIncidentNotifications)
    .where(eq(schema.preventionIncidentNotifications.incidentId, incidentId))
  return Object.fromEntries(rows.map((lane) => [lane.notificationType, lane]))
}

describe("INC-22 — los avisos inmediatos no nacen vencidos", () => {
  it("DT y SEREMI nacen sin plazo y pendientes; la DIAT conserva sus 24 h", async () => {
    const incident = await report(GRAVE)
    const lanes = await lanesOf(incident.id)
    expect(lanes.fatal_dt).toMatchObject({ deadlineAt: null, status: "pending" })
    expect(lanes.fatal_seremi).toMatchObject({ deadlineAt: null, status: "pending" })
    expect(new Date(lanes.diat!.deadlineAt!).getTime() - new Date(incident.knownAt).getTime()).toBe(86_400_000)
  })

  it("el escalamiento interno [BP] ocurre a la hora de conocerse, no antes; y no toca la DIAT", async () => {
    const { markOverdueIncidentNotifications } = await import("@/lib/services/prevention-incidents")
    const { IMMEDIATE_NOTICE_ESCALATION_MINUTES } = await import("@/lib/prevention/incidents")
    const incident = await report(GRAVE)
    const knownMs = new Date(incident.knownAt).getTime()

    const early = await markOverdueIncidentNotifications({ now: new Date(knownMs + (IMMEDIATE_NOTICE_ESCALATION_MINUTES - 5) * 60_000) })
    expect(early.newlyOverdue).toHaveLength(0)
    expect(Object.values(await lanesOf(incident.id)).every((lane) => lane.status === "pending")).toBe(true)

    const late = await markOverdueIncidentNotifications({ now: new Date(knownMs + (IMMEDIATE_NOTICE_ESCALATION_MINUTES + 1) * 60_000) })
    expect(late.newlyOverdue.map((lane) => lane.notificationType).sort()).toEqual(["fatal_dt", "fatal_seremi"])
    const lanes = await lanesOf(incident.id)
    expect(lanes.fatal_dt).toMatchObject({ status: "overdue" })
    expect(lanes.fatal_dt!.escalatedAt).not.toBeNull()
    expect(lanes.diat!.status).toBe("pending")
  })

  it("un aviso registrado antes del escalamiento no queda atrasado", async () => {
    const { markOverdueIncidentNotifications, recordPreventionIncidentNotification } = await import("@/lib/services/prevention-incidents")
    const incident = await report(GRAVE)
    const knownMs = new Date(incident.knownAt).getTime()
    await recordPreventionIncidentNotification({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, notificationType: "fatal_dt",
        sentAt: new Date(knownMs + 38 * 60_000).toISOString(), evidenceReference: "Folio 123",
      },
    })
    await markOverdueIncidentNotifications({ now: new Date(knownMs + 120 * 60_000) })
    const lanes = await lanesOf(incident.id)
    expect(lanes.fatal_dt).toMatchObject({ status: "sent", escalatedAt: null })
    expect(lanes.fatal_seremi!.status).toBe("overdue")
  })

  it("un carril antiguo con plazo = conocimiento no se marca vencido por el reloj ni queda «tardío» al enviarlo", async () => {
    const { markOverdueIncidentNotifications, recordPreventionIncidentNotification } = await import("@/lib/services/prevention-incidents")
    const incident = await report(GRAVE)
    await inMemoryDb.update(schema.preventionIncidentNotifications)
      .set({ deadlineAt: incident.knownAt })
      .where(and(eq(schema.preventionIncidentNotifications.incidentId, incident.id), eq(schema.preventionIncidentNotifications.notificationType, "fatal_seremi")))
    // Con el reloj antes de la hora de escalamiento, el plazo heredado no lo vence.
    const knownMs = new Date(incident.knownAt).getTime()
    const result = await markOverdueIncidentNotifications({ now: new Date(knownMs + 10 * 60_000) })
    expect(result.newlyOverdue).toHaveLength(0)
    const sent = await recordPreventionIncidentNotification({
      access: access(),
      input: { incidentId: incident.id, expectedVersion: incident.version, notificationType: "fatal_seremi", sentAt: new Date(knownMs + 30 * 60_000).toISOString(), evidenceReference: "Folio 9" },
    })
    expect(sent.version).toBe(incident.version + 1)
    const lanes = await lanesOf(incident.id)
    expect(lanes.fatal_seremi!.escalatedAt).toBeNull()
    const [history] = await inMemoryDb.select().from(schema.preventionIncidentHistory)
      .where(and(eq(schema.preventionIncidentHistory.incidentId, incident.id), eq(schema.preventionIncidentHistory.changeType, "notification")))
    expect(history!.reason).toBe("Notificación registrada")
  })
})

describe("INC-04 — registrar un aviso ya hecho, con su hora real", () => {
  it("guarda la hora real, el medio, quién avisó y recibió, y la hora de registro aparte", async () => {
    const { recordPreventionIncidentNotification } = await import("@/lib/services/prevention-incidents")
    const incident = await report(GRAVE)
    const realTime = new Date(new Date(incident.knownAt).getTime() + 10 * 60_000).toISOString()
    await recordPreventionIncidentNotification({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, notificationType: "fatal_seremi",
        sentAt: realTime, channel: "telefono", notifiedByName: "Prevencionista", receivedByName: "Funcionaria de turno",
        evidenceReference: "Folio 4455",
      },
    })
    const lane = (await lanesOf(incident.id)).fatal_seremi!
    expect(new Date(lane.sentAt!).toISOString()).toBe(realTime)
    expect(lane).toMatchObject({ status: "sent", channel: "telefono", notifiedByName: "Prevencionista", receivedByName: "Funcionaria de turno", evidenceReference: "Folio 4455", escalatedAt: null })
    // `registeredAt` es el momento del registro, posterior a la hora real del aviso.
    expect(new Date(lane.registeredAt!).getTime()).toBeGreaterThan(new Date(realTime).getTime())
    expect(Math.abs(new Date(lane.registeredAt!).getTime() - Date.now())).toBeLessThan(60_000)
  })

  it("rechaza una hora futura", async () => {
    const { recordPreventionIncidentNotification } = await import("@/lib/services/prevention-incidents")
    const incident = await report(GRAVE)
    await expect(recordPreventionIncidentNotification({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, notificationType: "fatal_dt",
        sentAt: new Date(Date.now() + 60 * 60_000).toISOString(), evidenceReference: "Folio futuro",
      },
    })).rejects.toThrow(/futura/)
    expect((await lanesOf(incident.id)).fatal_dt!.status).toBe("pending")
  })

  it("rechaza una hora anterior a que se conoció el evento", async () => {
    const { recordPreventionIncidentNotification } = await import("@/lib/services/prevention-incidents")
    const incident = await report(GRAVE)
    await expect(recordPreventionIncidentNotification({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, notificationType: "fatal_dt",
        sentAt: new Date(new Date(incident.knownAt).getTime() - 60_000).toISOString(), evidenceReference: "Folio previo",
      },
    })).rejects.toThrow(/anterior/)
  })

  it("rechaza un medio fuera del catálogo", async () => {
    const { recordPreventionIncidentNotification } = await import("@/lib/services/prevention-incidents")
    const incident = await report(GRAVE)
    await expect(recordPreventionIncidentNotification({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, notificationType: "fatal_dt",
        sentAt: KNOWN_AT, channel: "paloma", evidenceReference: "Folio X",
      },
    })).rejects.toThrow()
  })
})

describe("INC-06 — el accidente de trayecto no genera los carriles de fiscalizadores", () => {
  it("un trayecto grave sólo lleva DIAT y no exige suspender la faena", async () => {
    const incident = await report({ ...GRAVE, eventType: "commute_accident", operationsSuspended: false })
    expect(Object.keys(await lanesOf(incident.id))).toEqual(["diat"])
  })

  it("el triage de un trayecto grave tampoco exige suspensión", async () => {
    const { triagePreventionIncident } = await import("@/lib/services/prevention-incidents")
    const incident = await report({ eventType: "commute_accident", actualSeverity: "lost_time" })
    await triagePreventionIncident({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, actualSeverity: "serious", potentialSeverity: "high",
        isFatalOrSerious: true, operationsSuspended: false, evacuated: false,
        immediateMeasures: "Atención en urgencias y DIAT en curso.", reason: "Trayecto con lesión grave.",
      },
    })
    expect(Object.keys(await lanesOf(incident.id))).toEqual(["diat"])
  })
})

describe("INC-23 — la suspensión guarda hora y responsable", () => {
  it("el triage con suspensión guarda la hora declarada y quién la ordenó", async () => {
    const { triagePreventionIncident } = await import("@/lib/services/prevention-incidents")
    const incident = await report({ actualSeverity: "minor" })
    const suspendedAt = new Date(new Date(incident.knownAt).getTime() + 2 * 60_000).toISOString()
    const updated = await triagePreventionIncident({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, actualSeverity: "serious", potentialSeverity: "critical",
        isFatalOrSerious: true, operationsSuspended: true, suspendedAt, suspendedByName: "Jefa de faena", evacuated: true,
        immediateMeasures: "Operación detenida y área aislada.", reason: "Se reclasifica como grave.",
      },
    })
    expect(new Date(updated.suspendedAt!).toISOString()).toBe(suspendedAt)
    expect(updated).toMatchObject({ suspendedByName: "Jefa de faena", suspendedByUserId: USER_ID })
  })

  it("sin nombre ni hora usa quien hace el triage y el momento del triage", async () => {
    const { triagePreventionIncident } = await import("@/lib/services/prevention-incidents")
    const incident = await report({ actualSeverity: "minor" })
    const updated = await triagePreventionIncident({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, actualSeverity: "serious", potentialSeverity: "critical",
        isFatalOrSerious: true, operationsSuspended: true, evacuated: false,
        immediateMeasures: "Operación detenida.", reason: "Se reclasifica como grave.",
      },
    })
    expect(updated.suspendedByName).toBe("Prevencionista")
    expect(Math.abs(new Date(updated.suspendedAt!).getTime() - Date.now())).toBeLessThan(60_000)
  })

  it("rechaza una hora de suspensión futura", async () => {
    const { triagePreventionIncident } = await import("@/lib/services/prevention-incidents")
    const incident = await report({ actualSeverity: "minor" })
    await expect(triagePreventionIncident({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, actualSeverity: "serious", potentialSeverity: "critical",
        isFatalOrSerious: true, operationsSuspended: true, suspendedAt: new Date(Date.now() + 3_600_000).toISOString(), evacuated: false,
        immediateMeasures: "Operación detenida.", reason: "Se reclasifica como grave.",
      },
    })).rejects.toThrow(/futura/)
  })

  it("sin suspensión no queda hora ni responsable", async () => {
    const { triagePreventionIncident } = await import("@/lib/services/prevention-incidents")
    const incident = await report({ actualSeverity: "minor" })
    const updated = await triagePreventionIncident({
      access: access(),
      input: {
        incidentId: incident.id, expectedVersion: incident.version, actualSeverity: "minor", potentialSeverity: "low",
        isFatalOrSerious: false, operationsSuspended: false, evacuated: false,
        immediateMeasures: "Curación en terreno.", reason: "Sin cambios de clasificación.",
      },
    })
    expect(updated).toMatchObject({ suspendedAt: null, suspendedByUserId: null, suspendedByName: null })
  })
})

describe("aviso telefónico declarado al reportar (INC-03 → carriles)", () => {
  it("lo declarado nace PENDIENTE (hora y medio precargados), sin evidencia, y no cuenta para cerrar ni reiniciar (H2)", async () => {
    const { assertIncidentTransition, authorizePreventionIncidentRestart } = await import("@/lib/services/prevention-incidents")
    const phoneNoticeAt = new Date(new Date(KNOWN_AT).getTime() + 5 * 60_000).toISOString()
    const incident = await report({ ...GRAVE, phoneNoticeAt, phoneNoticeChannel: "telefono" })
    const lanes = await lanesOf(incident.id)
    for (const type of ["fatal_dt", "fatal_seremi"] as const) {
      expect(lanes[type]).toMatchObject({ status: "pending", channel: "telefono", evidenceReference: null, registeredAt: null })
      expect(new Date(lanes[type]!.sentAt!).toISOString()).toBe(phoneNoticeAt)
    }
    expect(lanes.diat!.status).toBe("pending")
    expect(lanes.restart_authorization!.status).toBe("pending")
    // Compuerta de cierre: el carril declarado sigue bloqueando.
    expect(() => assertIncidentTransition({
      incident: { status: "pending_verification", eventType: "work_accident", actualSeverity: "serious", potentialSeverity: "critical", isFatalOrSerious: true, immediateMeasures: "Área aislada y atención" },
      toStatus: "closed", permissions: ALL_PERMISSIONS, investigationCompleted: true, investigationCompletedByUserId: "otro", actorUserId: USER_ID,
      capaStatuses: ["closed"],
      notificationLanes: Object.values(lanes).map((lane) => ({ notificationType: lane.notificationType, status: lane.status, evidenceReference: lane.evidenceReference })),
    })).toThrow(/pendientes|evidencia/)
    // Y el reinicio exige la evidencia real, no la declaración.
    await expect(authorizePreventionIncidentRestart({
      access: access(),
      input: { incidentId: incident.id, expectedVersion: incident.version, authorityName: "Inspección", authorizationReference: "R-1", authorizationDate: "2026-12-01", reason: "Medidas verificadas", evidenceReference: "Acta" },
    })).rejects.toThrow()
    // Completarlo con folio y receptor lo vuelve evidencia.
    const { recordPreventionIncidentNotification } = await import("@/lib/services/prevention-incidents")
    await recordPreventionIncidentNotification({
      access: access(),
      input: { incidentId: incident.id, expectedVersion: incident.version, notificationType: "fatal_dt", sentAt: phoneNoticeAt, channel: "telefono", receivedByName: "Inspector Pérez", evidenceReference: "Folio IT-55" },
    })
    expect((await lanesOf(incident.id)).fatal_dt).toMatchObject({ status: "sent", evidenceReference: "Folio IT-55" })
  })

  it("un aviso declarado no se escala como «sin avisar» a la hora, pero uno no declarado sí", async () => {
    const { markOverdueIncidentNotifications } = await import("@/lib/services/prevention-incidents")
    const phoneNoticeAt = new Date(new Date(KNOWN_AT).getTime() + 5 * 60_000).toISOString()
    const declared = await report({ ...GRAVE, phoneNoticeAt, phoneNoticeChannel: "telefono", clientSubmissionId: "decl-esc-1" })
    const late = new Date(new Date(KNOWN_AT).getTime() + 3 * 3_600_000)
    await markOverdueIncidentNotifications({ now: late })
    const lanes = await lanesOf(declared.id)
    expect(lanes.fatal_dt!.status).toBe("pending")
    // Control: sin declaración, el mismo reloj sí lo escala.
    const undeclared = await report({ ...GRAVE, clientSubmissionId: "decl-esc-2" })
    await markOverdueIncidentNotifications({ now: late })
    expect((await lanesOf(undeclared.id)).fatal_dt!.status).toBe("overdue")
  })

  it("la hora del aviso declarado no puede ser anterior a que se conoció el evento (H6)", async () => {
    const before = new Date(new Date(KNOWN_AT).getTime() - 5 * 60_000).toISOString()
    await expect(report({ ...GRAVE, phoneNoticeAt: before, phoneNoticeChannel: "telefono", clientSubmissionId: "decl-before" }))
      .rejects.toThrow(/anterior a la hora en que se conoció/)
  })
})

describe("carril opcional al mandante", () => {
  it("se agrega una vez, sin plazo, y se puede registrar como cualquier aviso", async () => {
    const { addPreventionIncidentMandanteLane, recordPreventionIncidentNotification } = await import("@/lib/services/prevention-incidents")
    const incident = await report(GRAVE)
    const withLane = await addPreventionIncidentMandanteLane({ access: access(), input: { incidentId: incident.id, expectedVersion: incident.version } })
    const lane = (await lanesOf(incident.id)).mandante!
    expect(lane).toMatchObject({ status: "pending", deadlineAt: null })
    await expect(addPreventionIncidentMandanteLane({ access: access(), input: { incidentId: incident.id, expectedVersion: withLane.version } }))
      .rejects.toThrow(/ya está agregado/)
    await recordPreventionIncidentNotification({
      access: access(),
      input: { incidentId: incident.id, expectedVersion: withLane.version, notificationType: "mandante", sentAt: KNOWN_AT, channel: "correo", evidenceReference: "Correo al administrador de contrato" },
    })
    expect((await lanesOf(incident.id)).mandante).toMatchObject({ status: "sent", channel: "correo" })
  })

  it("pendiente, NO bloquea el cierre ni exige evidencia (H3)", async () => {
    const { assertIncidentTransition } = await import("@/lib/services/prevention-incidents")
    const closing = (lanes: Array<{ notificationType: string; status: string; evidenceReference: string | null }>) => assertIncidentTransition({
      incident: { status: "pending_verification", eventType: "work_accident", actualSeverity: "lost_time", potentialSeverity: "high", isFatalOrSerious: false, immediateMeasures: "Área aislada y atención" },
      toStatus: "closed", permissions: ALL_PERMISSIONS, investigationCompleted: true, investigationCompletedByUserId: "otro", actorUserId: USER_ID,
      capaStatuses: ["closed"], notificationLanes: lanes,
    })
    expect(() => closing([{ notificationType: "diat", status: "sent", evidenceReference: "folio" }, { notificationType: "mandante", status: "pending", evidenceReference: null }])).not.toThrow()
    // Los obligatorios siguen bloqueando.
    expect(() => closing([{ notificationType: "diat", status: "pending", evidenceReference: null }, { notificationType: "mandante", status: "pending", evidenceReference: null }])).toThrow()
  })

  it("requiere el permiso de notificar", async () => {
    const { addPreventionIncidentMandanteLane } = await import("@/lib/services/prevention-incidents")
    const incident = await report(GRAVE)
    await expect(addPreventionIncidentMandanteLane({
      access: access(["prevention:incidents:view"]),
      input: { incidentId: incident.id, expectedVersion: incident.version },
    })).rejects.toThrow()
  })
})
