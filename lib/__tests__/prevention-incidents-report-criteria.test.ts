import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import type { IncidentAccess } from "@/lib/services/prevention-incidents"
import { codeYear } from "@/lib/utils"

/*
 * Alta del reporte (INC-02, INC-03, INC-23, INC-25): un criterio de grave sin
 * lesión aparente trata el evento como grave; la suspensión deja hora y
 * responsable; el aviso telefónico declarado queda con el alta; y un alta que
 * falla antes de insertar no consume folio EV, y un reenvío que pierde la
 * carrera por la clave de sincronización tampoco deja un hueco.
 */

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

const notifyMocks = vi.hoisted(() => ({
  createNotifications: vi.fn(async () => {}),
  getUserIdsWithPermissionForWorksite: vi.fn(async () => ["u-crit-1", "u-prevencion"]),
}))
vi.mock("@/lib/services/notifications", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notifications")>()),
  ...notifyMocks,
}))

vi.mock("@/lib/services/notification-owners", () => ({
  resolveWorksiteOwners: vi.fn(async (_rule: string, _ws: string, opts: { exclude?: string[] } = {}) =>
    ["u-crit-1", "u-prevencion"].filter((id) => !opts.exclude?.includes(id))),
}))

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const USER_ID = "u-crit-1"
const WS_ID = "ws-crit-1"
const OCCURRED_AT = new Date(Date.now() - 60 * 60_000).toISOString()
const KNOWN_AT = new Date(Date.now() - 50 * 60_000).toISOString()

const access: IncidentAccess = {
  ctx: { userId: USER_ID },
  scope: { mode: "all", ids: [] },
  permissions: ["prevention:incidents:view", "prevention:incidents:report", "prevention:incidents:triage"],
}

beforeEach(async () => {
  await inMemoryDb.delete(schema.auditLog)
  await inMemoryDb.delete(schema.preventionIncidentHistory)
  await inMemoryDb.delete(schema.preventionIncidentNotifications)
  await inMemoryDb.delete(schema.preventionIncidentPeople)
  await inMemoryDb.delete(schema.preventionIncidents)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.insert(schema.users).values({ id: USER_ID, name: "Pía Prevención", email: "crit@example.test", hashedPassword: "x" })
  await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena Criterios", code: "FCRIT", isActive: true })
})

function baseInput(overrides: Record<string, unknown>) {
  return {
    clientSubmissionId: `sub-${Math.random().toString(36).slice(2, 12)}`,
    worksiteId: WS_ID,
    companyName: "Empresa Test",
    eventType: "dangerous_incident",
    occurredAt: OCCURRED_AT,
    knownAt: KNOWN_AT,
    location: "Patio de acopio",
    initialNarrative: "Caída desde una plataforma, sin lesión aparente",
    actualSeverity: "none",
    potentialSeverity: "high",
    ...overrides,
  }
}

async function report(overrides: Record<string, unknown>) {
  const { reportPreventionIncident } = await import("@/lib/services/prevention-incidents")
  return reportPreventionIncident({ access, input: baseInput(overrides) })
}

describe("criterios de grave en el alta (INC-02)", () => {
  it("con un criterio el incidente queda grave y con los criterios guardados", async () => {
    const res = await report({
      seriousCriteria: { fallOver18m: true },
      operationsSuspended: true,
      immediateMeasures: "Se detuvo la faena y se aisló la zona",
    })
    expect(res.incident.isFatalOrSerious).toBe(true)
    expect(res.incident.seriousCriteria).toEqual({ fallOver18m: true })
    const lanes = await inMemoryDb.select().from(schema.preventionIncidentNotifications)
      .where(eq(schema.preventionIncidentNotifications.incidentId, res.incident.id))
    expect(lanes.map((lane) => lane.notificationType)).toEqual(expect.arrayContaining(["fatal_dt", "fatal_seremi"]))
  })

  it("con un criterio exige suspensión y medidas inmediatas, igual que «Grave»", async () => {
    await expect(report({ seriousCriteria: { amputation: true } })).rejects.toThrow()
    await expect(report({ seriousCriteria: { amputation: true }, operationsSuspended: true })).rejects.toThrow()
  })

  it("«No lo sé» no vuelve grave el evento, pero queda registrado", async () => {
    const res = await report({ seriousCriteria: { unsure: true } })
    expect(res.incident.isFatalOrSerious).toBe(false)
    expect(res.incident.seriousCriteria).toEqual({ unsure: true })
  })

  it("un evento nuevo avisa a Prevención de la faena (no a quien reporta) una sola vez; «No lo sé» lo dice (PV-1, H5)", async () => {
    notifyMocks.createNotifications.mockClear()
    const submission = "sub-unsure-notify-1"
    const res = await report({ clientSubmissionId: submission, seriousCriteria: { unsure: true } })
    await vi.waitFor(() => expect(notifyMocks.createNotifications).toHaveBeenCalledTimes(1))
    const [recipients, payload] = notifyMocks.createNotifications.mock.calls[0] as unknown as [string[], { entityId: string; title: string; dedupeKey: string }]
    expect(recipients).toEqual(["u-prevencion"])
    expect(payload.entityId).toBe(res.incident.id)
    expect(payload.title).toMatch(/por clasificar/)
    expect(payload.dedupeKey).toBe(`incident-reported:${res.incident.id}`)
    // Reenvío idempotente de la cola offline: no repite el aviso.
    await report({ clientSubmissionId: submission, seriousCriteria: { unsure: true } })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(notifyMocks.createNotifications).toHaveBeenCalledTimes(1)
    // Un evento común también avisa (con otro texto).
    await report({})
    await vi.waitFor(() => expect(notifyMocks.createNotifications).toHaveBeenCalledTimes(2))
    expect((notifyMocks.createNotifications.mock.calls[1] as unknown as [string[], { title: string }])[1].title).toMatch(/^Evento nuevo/)
  })

  it("en accidente de trayecto los criterios no aplican", async () => {
    const res = await report({ eventType: "commute_accident", seriousCriteria: { fallOver18m: true } })
    expect(res.incident.isFatalOrSerious).toBe(false)
    expect(res.incident.seriousCriteria).toBeNull()
  })

  it("la cola offline vieja, sin el campo, sigue entrando", async () => {
    const res = await report({})
    expect(res.incident.seriousCriteria).toBeNull()
  })
})

describe("potencial «No lo sé» en el alta (IR-2, D16)", () => {
  it("guarda Baja y deja la marca en el historial del reporte", async () => {
    const res = await report({ potentialSeverity: "low", potentialUnsure: true })
    expect(res.incident.potentialSeverity).toBe("low")
    const [history] = await inMemoryDb.select().from(schema.preventionIncidentHistory)
      .where(eq(schema.preventionIncidentHistory.incidentId, res.incident.id))
    expect(history?.changeSet).toMatchObject({ potentialUnsure: true })
  })

  it("un potencial elegido no deja marca", async () => {
    const res = await report({ potentialSeverity: "high" })
    const [history] = await inMemoryDb.select().from(schema.preventionIncidentHistory)
      .where(eq(schema.preventionIncidentHistory.incidentId, res.incident.id))
    expect(history?.changeSet).not.toHaveProperty("potentialUnsure")
  })
})

describe("suspensión y aviso telefónico en el alta (INC-23, INC-03)", () => {
  it("la suspensión guarda la hora declarada y quién la ordenó", async () => {
    const declared = new Date(Date.now() - 30 * 60_000).toISOString()
    const res = await report({ operationsSuspended: true, suspendedAt: declared })
    expect(new Date(res.incident.suspendedAt!).toISOString()).toBe(declared)
    expect(res.incident.suspendedByUserId).toBe(USER_ID)
    expect(res.incident.suspendedByName).toBe("Pía Prevención")
  })

  it("sin hora declarada usa la del alta y una hora futura se rechaza", async () => {
    const res = await report({ operationsSuspended: true })
    expect(res.incident.suspendedAt).not.toBeNull()
    await expect(report({ operationsSuspended: true, suspendedAt: new Date(Date.now() + 3600_000).toISOString() })).rejects.toThrow()
  })

  it("sin suspensión no deja hora ni responsable", async () => {
    const res = await report({})
    expect(res.incident.suspendedAt).toBeNull()
    expect(res.incident.suspendedByUserId).toBeNull()
  })

  it("el aviso telefónico declarado sale en el resultado y en el historial del alta", async () => {
    const calledAt = new Date(Date.now() - 20 * 60_000).toISOString()
    const res = await report({
      seriousCriteria: { rescueOrResuscitation: true },
      operationsSuspended: true,
      immediateMeasures: "Se detuvo la faena y se aisló la zona",
      phoneNoticeAt: calledAt,
      phoneNoticeChannel: "telefono",
    })
    expect(res.idempotentReplay).toBe(false)
    expect("phoneNotice" in res && res.phoneNotice).toEqual({ at: calledAt, channel: "telefono" })
    const [history] = await inMemoryDb.select().from(schema.preventionIncidentHistory)
      .where(eq(schema.preventionIncidentHistory.incidentId, res.incident.id))
    expect(history?.changeSet).toMatchObject({ phoneNotice: { at: calledAt, channel: "telefono" } })
  })
})

describe("folio EV sin huecos (INC-25)", () => {
  async function codes() {
    const rows = await inMemoryDb.select({ code: schema.preventionIncidents.code }).from(schema.preventionIncidents)
    return rows.map((row) => row.code).sort()
  }

  it("un alta que falla por validación no consume folio", async () => {
    const first = await report({})
    await expect(report({ seriousCriteria: { hyperbaric: true } })).rejects.toThrow()
    const second = await report({})
    const n = (code: string) => Number(code.split("-").at(-1))
    expect(n(second.incident.code)).toBe(n(first.incident.code) + 1)
    expect(await codes()).toHaveLength(2)
  })

  it("convertir un reporte del buzón inexistente falla antes de tomar folio", async () => {
    const { reportPreventionIncident } = await import("@/lib/services/prevention-incidents")
    const first = await report({})
    await expect(reportPreventionIncident({
      access,
      input: baseInput({}),
      fromPublicReport: { reportId: "no-existe", notes: "n/a" },
    })).rejects.toThrow("El reporte ya fue triado o no existe.")
    const second = await report({})
    const n = (code: string) => Number(code.split("-").at(-1))
    expect(n(second.incident.code)).toBe(n(first.incident.code) + 1)
  })

  /** Último folio EV del año del contador transaccional (0 si todavía no hay fila). */
  async function counterLast() {
    const [row] = await inMemoryDb.select().from(schema.preventionFolioCounters)
      .where(and(eq(schema.preventionFolioCounters.prefix, "EV"), eq(schema.preventionFolioCounters.year, codeYear())))
    return row?.last ?? 0
  }

  /**
   * Hace que la PRIMERA lectura de la próxima transacción —la comprobación de
   * reenvío— no vea nada, como le pasa al segundo de dos envíos simultáneos que
   * leyó antes de que el primero confirmara. Todo lo demás (el folio, el insert
   * que no hace nada, la relectura) corre de verdad contra la base: PGlite tiene
   * una sola conexión y no puede intercalar dos transacciones.
   */
  function loseFirstReplayCheck() {
    const runTransaction = inMemoryDb.transaction.bind(inMemoryDb)
    const noRows: unknown = new Proxy({}, {
      get: (_target, key) => (key === "then" ? (resolve: (rows: unknown[]) => void) => resolve([]) : () => noRows),
    })
    return vi.spyOn(inMemoryDb, "transaction").mockImplementationOnce(((callback: (tx: unknown) => unknown, config?: unknown) =>
      runTransaction(async (tx) => {
        let blind = true
        const blindTx = new Proxy(tx, {
          get(target, key) {
            if (key === "select" && blind) {
              blind = false
              return () => noRows
            }
            const value: unknown = Reflect.get(target, key)
            return typeof value === "function" ? value.bind(target) : value
          },
        })
        return callback(blindTx)
      }, config as never)) as never)
  }

  it("un reenvío que pierde la carrera por la clave de sincronización devuelve al ganador sin dejar un hueco", async () => {
    const { reportPreventionIncident } = await import("@/lib/services/prevention-incidents")
    const input = baseInput({ clientSubmissionId: "sub-carrera-reenvio-1" })
    const winner = await reportPreventionIncident({ access, input })
    expect(winner.idempotentReplay).toBe(false)
    const before = await counterLast()

    const spy = loseFirstReplayCheck()
    try {
      const raced = await reportPreventionIncident({ access, input })
      expect(raced.idempotentReplay).toBe(true)
      expect(raced.incident.id).toBe(winner.incident.id)
      expect(raced.incident.code).toBe(winner.incident.code)
    } finally {
      spy.mockRestore()
    }

    // El folio que el perdedor tomó volvió con el rollback: ni el contador avanzó ni hay otro incidente.
    expect(await counterLast()).toBe(before)
    expect(await codes()).toEqual([winner.incident.code])
    // Y la serie sigue sin saltos.
    const next = await report({})
    const n = (code: string) => Number(code.split("-").at(-1))
    expect(n(next.incident.code)).toBe(n(winner.incident.code) + 1)
  })
})
