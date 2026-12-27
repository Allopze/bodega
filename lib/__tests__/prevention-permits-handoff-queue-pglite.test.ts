/**
 * PT-2 + PV-7 (A14, F83) y PV-8 (F87): el permiso por aprobar y el permiso por habilitar o reanudar llegan a «Mis pendientes»
 * de quien puede darlos, y los avisos del flujo van a quien puede actuar:
 *
 * - La cola trae «Aprobar» (`permits:approve`, sin quien solicitó) y «Habilitar»/«Reanudar» (`permits:activate`, con los acuses).
 * - Aprobado y suspendido avisan a quienes pueden habilitar o reanudar (también la suspensión automática); solicitante y
 *   supervisor reciben su aviso aparte, con el texto de quien no habilita.
 * - Cuando acusa el último integrante de la cuadrilla se avisa a solicitante y supervisor (y a quien habilita, si está aprobado), una vez.
 *
 * PGlite propio: los fixtures compartidos tienen asserts sobre totales globales de la cola.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

process.env.AUTH_SECRET ||= "secreto-de-prueba-permisos-handoff"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
// AV-4: el aviso al teléfono (web push) se observa sin salir a ningún servicio de push.
const pushMock = vi.hoisted(() => ({ pushNotice: vi.fn(async (_ids: readonly string[], _notice: unknown) => undefined) }))
vi.mock("@/lib/push/dispatch", () => ({ pushNotice: pushMock.pushNotice }))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  sendBatchEmails: vi.fn().mockResolvedValue(undefined),
  getAppBaseUrl: () => "http://localhost",
}))

const service = await import("@/lib/services/prevention-permits")
const { getOperationalWorkQueue } = await import("@/lib/services/operational-work-queue")
const { derivePreventionAckToken } = await import("@/lib/services/prevention-ack-token")

const WS = "ws-ph-a"
const WS_OTRA = "ws-ph-b"
/** Faena sin ningún titular local de habilitar: el aviso sube al global. */
const WS_SIN = "ws-ph-c"
const SCOPE = { mode: "some", ids: [WS, WS_OTRA, WS_SIN] } as WorksiteScope
const now = "2026-12-14T12:00:00.000Z"

const PERMS = {
  view: "prevention:permits:view", manage: "prevention:permits:manage", request: "prevention:permits:request",
  verify: "prevention:permits:verify", approve: "prevention:permits:approve", activate: "prevention:permits:activate",
  suspend: "prevention:permits:suspend", close: "prevention:permits:close",
}
const ALL = Object.values(PERMS)

/** Quien solicita: pide y cancela, no aprueba ni habilita. */
const SOL = "ph-solicitante"
/** Supervisor de terreno del permiso: verifica controles, no aprueba ni habilita. */
const SUP = "ph-supervisor"
/** Aprobador local de la faena (sólo aprueba). */
const APR = "ph-aprobador"
/** Prevención local de la faena: habilita y reanuda. */
const PREV = "ph-prevencion"
/** Prevención de la OTRA faena. */
const PREV_OTRA = "ph-prevencion-otra"
/** Jefatura global: aprueba y habilita en todas las faenas. */
const GLOBAL = "ph-global"

const access = (userId: string, permissions: string[]) => ({ userId, scope: SCOPE, permissions })
const SOLICITANTE = access(SOL, [PERMS.view, PERMS.request])
const APROBADOR = access(APR, [PERMS.view, PERMS.approve])
const PREVENCION = access(PREV, [PERMS.view, PERMS.activate, PERMS.suspend, PERMS.close])

const session = (permissions: string[], id: string, worksiteIds: string[] = [WS]) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id, name: "T", email: `${id}@chome.cl`, roles: [], permissions, worksiteIds, primaryWorksiteId: worksiteIds[0] ?? null, avatarColor: null, isActive: true },
}) as Session

let tipoId = ""
let seq = 0
let workerSeq = 0
/** Un trabajador activo de la faena, con un RUT único. */
async function addWorker(worksiteId = WS) {
  const id = `ph-wk-${++workerSeq}`
  await testDb.insert(schema.workers).values({ id, rut: `${30_000_000 + workerSeq}-K`, firstName: "Ana", lastName: `Pérez ${workerSeq}`, position: "Eléctrica", worksiteId })
  return id
}
const future = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()

async function rows(s: Session, worksiteId?: string) {
  const result = await getOperationalWorkQueue(s, { module: "permisos", view: "team", limit: 100, worksiteId })
  return result.items
}
const keys = (items: Awaited<ReturnType<typeof rows>>) => items.map((item) => item.id)

/** Inserta un permiso directamente (la cola sólo mira el estado y la ventana). */
async function addPermit(opts: {
  status: string; worksiteId?: string; requestedBy?: string; startHours?: number; endHours?: number
  extendedUntilHours?: number; crew?: { acked: boolean }[]
}) {
  const id = `ph-permit-${++seq}`
  await testDb.insert(schema.preventionWorkPermits).values({
    id, code: `PT-2026-9${String(seq).padStart(3, "0")}`, permitTypeId: tipoId, worksiteId: opts.worksiteId ?? WS,
    taskDescription: "Cambio de luminarias en estructura sobre los 1,8 m.", location: "Nave de mantención",
    supervisorUserId: SUP, plannedStartAt: future(opts.startHours ?? 1), plannedEndAt: future(opts.endHours ?? 7),
    ...(opts.extendedUntilHours !== undefined ? { extendedUntilAt: future(opts.extendedUntilHours), extensionReason: "Se extiende por demora del izaje." } : {}),
    status: opts.status, requestedByUserId: opts.requestedBy ?? SOL,
    ...(opts.status === "suspended" ? { suspendedAt: now, suspensionReason: "Viento sobre el límite para trabajo en altura." } : {}),
  })
  for (const [index, member] of (opts.crew ?? []).entries()) {
    const workerId = await addWorker(opts.worksiteId ?? WS)
    await testDb.insert(schema.preventionPermitCrew).values({
      id: `ph-crew-${seq}-${index}`, permitId: id, workerId, role: "executor",
      ...(member.acked ? { acknowledgedAt: now, acknowledgementSha256: "a".repeat(64), acknowledgementChannel: "public_token" } : {}),
    })
  }
  return id
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await pg.exec("set time zone 'UTC'")
  await testDb.insert(schema.worksites).values([
    { id: WS, name: "Faena Permisos", code: "PHA", isActive: true },
    { id: WS_OTRA, name: "Faena Otra", code: "PHB", isActive: true },
    { id: WS_SIN, name: "Faena Sin Prevención", code: "PHC", isActive: true },
  ])
  await testDb.insert(schema.users).values([SOL, SUP, APR, PREV, PREV_OTRA, GLOBAL].map((id) => ({
    id, name: id, email: `${id}@ph.cl`, hashedPassword: "x", isActive: true,
  })))
  await testDb.insert(schema.permissions).values(ALL.map((name) => ({ id: `perm-${name}`, name, module: "prevention" })))
  await testDb.insert(schema.roles).values([
    { id: "role-ph-sol", name: "ph_solicitante", label: "Solicitante", isGlobal: false },
    { id: "role-ph-sup", name: "ph_supervisor", label: "Supervisor", isGlobal: false },
    { id: "role-ph-apr", name: "ph_aprobador", label: "Aprobador", isGlobal: false },
    { id: "role-ph-prev", name: "ph_prevencion", label: "Prevención", isGlobal: false },
    { id: "role-ph-glob", name: "ph_global", label: "Jefatura", isGlobal: true },
  ])
  const grant = (roleId: string, names: string[]) => names.map((name) => ({ roleId, permissionId: `perm-${name}` }))
  await testDb.insert(schema.rolePermissions).values([
    ...grant("role-ph-sol", [PERMS.request]),
    ...grant("role-ph-sup", [PERMS.verify]),
    ...grant("role-ph-apr", [PERMS.approve]),
    ...grant("role-ph-prev", [PERMS.activate]),
    ...grant("role-ph-glob", [PERMS.approve, PERMS.activate]),
  ])
  await testDb.insert(schema.userRoles).values([
    { userId: SOL, roleId: "role-ph-sol" }, { userId: SUP, roleId: "role-ph-sup" }, { userId: APR, roleId: "role-ph-apr" },
    { userId: PREV, roleId: "role-ph-prev" }, { userId: PREV_OTRA, roleId: "role-ph-prev" }, { userId: GLOBAL, roleId: "role-ph-glob" },
  ])
  await testDb.insert(schema.worksiteUsers).values([
    { userId: SOL, worksiteId: WS }, { userId: SUP, worksiteId: WS }, { userId: APR, worksiteId: WS },
    { userId: PREV, worksiteId: WS }, { userId: PREV_OTRA, worksiteId: WS_OTRA },
  ])
  const tipo = await service.createPermitType({
    code: "ALT-PH", name: "Trabajo en altura", requiresIsolation: false, requiresMeasurement: false, requiresJsa: false,
    requiresCrewAcknowledgement: false, maxDurationHours: 8, legalBasis: "DS 44/2024: tarea crítica en altura.",
  }, access(GLOBAL, ALL))
  tipoId = tipo.id
})

describe("cola operacional — fuente «permisos» (PT-2 + PV-7, A14)", () => {
  it("«Aprobar»: el permiso pendiente de aprobación llega a quien aprueba, no a quien lo solicitó", async () => {
    const id = await addPermit({ status: "pending_approval" })
    const aprobador = await rows(session([PERMS.view, PERMS.approve], APR), WS)
    expect(keys(aprobador)).toContain(`work_permit:${id}:approve`)
    const fila = aprobador.find((item) => item.id === `work_permit:${id}:approve`)!
    expect(fila).toMatchObject({ module: "permisos", ctaLabel: "Aprobar permiso", statusLabel: "Por aprobar", href: `/prevencion/permisos/${id}`, assignee: null })
    // Segregación: el servicio rechaza «Quien solicita el permiso no puede aprobarlo»; la cola no le ofrece esa acción.
    expect(keys(await rows(session([PERMS.view, PERMS.approve], SOL), WS))).not.toContain(`work_permit:${id}:approve`)
    // Ver los permisos no es aprobarlos, y otra faena no ve este permiso.
    expect(keys(await rows(session([PERMS.view], APR), WS))).not.toContain(`work_permit:${id}:approve`)
    expect(keys(await rows(session([PERMS.view, PERMS.approve], PREV_OTRA, [WS_OTRA])))).not.toContain(`work_permit:${id}:approve`)
  })

  it("«Habilitar»: el permiso aprobado llega a quien habilita, con los acuses de la cuadrilla", async () => {
    const id = await addPermit({ status: "approved", crew: [{ acked: true }, { acked: true }, { acked: false }] })
    const fila = (await rows(session([PERMS.view, PERMS.activate], PREV), WS)).find((item) => item.id === `work_permit:${id}:activate`)!
    expect(fila).toMatchObject({ module: "permisos", title: expect.stringMatching(/^Habilitar permiso PT-/), ctaLabel: "Habilitar permiso", statusLabel: "Por habilitar", status: "approved" })
    expect(fila.subtitle).toContain("Acuses 2/3")
    // Aprobar no es habilitar: quien sólo aprueba no recibe esta fila.
    expect(keys(await rows(session([PERMS.view, PERMS.approve], APR), WS))).not.toContain(`work_permit:${id}:activate`)
    // Un permiso sin cuadrilla no inventa «Acuses 0/0».
    const sinCuadrilla = await addPermit({ status: "approved" })
    const vacio = (await rows(session([PERMS.view, PERMS.activate], PREV), WS)).find((item) => item.id === `work_permit:${sinCuadrilla}:activate`)!
    expect(vacio.subtitle).not.toContain("Acuses")
  })

  it("«Reanudar»: el permiso detenido con la ventana abierta vuelve a quien habilita", async () => {
    const id = await addPermit({ status: "suspended", crew: [{ acked: true }, { acked: false }] })
    const fila = (await rows(session([PERMS.view, PERMS.activate], PREV), WS)).find((item) => item.id === `work_permit:${id}:activate`)!
    expect(fila).toMatchObject({ title: expect.stringMatching(/^Reanudar permiso PT-/), ctaLabel: "Reanudar permiso", statusLabel: "Detenido", status: "suspended" })
    expect(fila.subtitle).toContain("Acuses 1/2")
  })

  it("un permiso con la ventana vencida no se ofrece para habilitar; extendido, sí", async () => {
    const vencido = await addPermit({ status: "approved", startHours: -8, endHours: -2 })
    const extendido = await addPermit({ status: "approved", startHours: -8, endHours: -2, extendedUntilHours: 3 })
    const resultado = keys(await rows(session([PERMS.view, PERMS.activate], PREV), WS))
    expect(resultado).not.toContain(`work_permit:${vencido}:activate`)
    expect(resultado).toContain(`work_permit:${extendido}:activate`)
  })

  it("borrador, vigente, cerrado y cancelado no dejan fila; las dos filas llegan a quien tiene los dos permisos", async () => {
    const otros = await Promise.all(["draft", "active", "closed", "cancelled", "rejected"].map(async (status) => {
      const id = await addPermit({ status: "approved" })
      await testDb.update(schema.preventionWorkPermits).set({ status }).where(eq(schema.preventionWorkPermits.id, id))
      return id
    }))
    const porAprobar = await addPermit({ status: "pending_approval" })
    const porHabilitar = await addPermit({ status: "approved" })
    const resultado = keys(await rows(session([PERMS.view, PERMS.approve, PERMS.activate], GLOBAL, [WS, WS_OTRA]), WS))
    expect(resultado).toContain(`work_permit:${porAprobar}:approve`)
    expect(resultado).toContain(`work_permit:${porHabilitar}:activate`)
    for (const id of otros) expect(resultado.some((key) => key.startsWith(`work_permit:${id}:`))).toBe(false)
  })
})

describe("avisos del flujo del permiso (PT-2 + PV-7, F83) y de la cuadrilla completa (PV-8)", () => {
  const avisosPara = (userId: string) => testDb.select().from(schema.notifications).where(eq(schema.notifications.userId, userId))
  beforeEach(async () => { await testDb.delete(schema.notifications) })

  async function permisoReal(crewWorkers: string[] = []) {
    const created = await service.createWorkPermit({
      permitTypeId: tipoId, worksiteId: WS, taskDescription: "Cambio de luminarias en estructura sobre los 1,8 m.",
      location: "Nave de mantención", supervisorUserId: SUP, riskEntryId: null,
      plannedStartAt: future(1), plannedEndAt: future(7),
      crew: crewWorkers.map((workerId) => ({ workerId, role: "executor" as const })), controls: [],
    }, SOLICITANTE)
    return created
  }
  const mover = (permit: { id: string; version: number }, toStatus: string, by: ReturnType<typeof access>, reason?: string) =>
    service.transitionWorkPermit({ permitId: permit.id, expectedVersion: permit.version, toStatus, ...(reason ? { reason } : {}) }, by)

  it("aprobado: Prevención recibe «por habilitar»; solicitante y supervisor, «lo habilita Prevención»", async () => {
    const permiso = await permisoReal()
    const enviado = await mover(permiso, "pending_approval", SOLICITANTE)
    await testDb.delete(schema.notifications)
    pushMock.pushNotice.mockClear()
    await mover(enviado, "approved", APROBADOR)
    // «Aprobado» no es urgente: campana y correo, sin push.
    expect(pushMock.pushNotice).not.toHaveBeenCalled()

    const prevencion = await avisosPara(PREV)
    expect(prevencion).toHaveLength(1)
    expect(prevencion[0]).toMatchObject({ title: "Permiso de trabajo por habilitar", entityId: permiso.id })
    expect(prevencion[0]!.body).toMatch(/Falta habilitarlo/)
    for (const quien of [SOL, SUP]) {
      const avisos = await avisosPara(quien)
      expect(avisos).toHaveLength(1)
      expect(avisos[0]!.title).toBe("Permiso de trabajo aprobado")
      expect(avisos[0]!.body).toMatch(/lo habilita Prevención/)
      expect(avisos[0]!.body).not.toMatch(/Falta habilitarlo/)
    }
    // Quien habilita en otra faena no tiene nada que hacer; quien aprobó ya lo sabe.
    expect(await avisosPara(PREV_OTRA)).toHaveLength(0)
    expect(await avisosPara(APR)).toHaveLength(0)
    // El titular global sólo entra cuando no hay locales.
    expect(await avisosPara(GLOBAL)).toHaveLength(0)
  })

  it("suspendido: Prevención recibe el aviso de reanudar y solicitante y supervisor, el de detener el trabajo", async () => {
    // Habilitar exige cuadrilla: el permiso lleva un integrante.
    const permiso = await permisoReal([await addWorker()])
    const enviado = await mover(permiso, "pending_approval", SOLICITANTE)
    const aprobado = await mover(enviado, "approved", APROBADOR)
    const vigente = await mover(aprobado, "active", PREVENCION)
    await testDb.delete(schema.notifications)
    pushMock.pushNotice.mockClear()
    await mover(vigente, "suspended", access(SUP, [PERMS.view, PERMS.suspend]), "Viento sobre el límite para trabajo en altura.")

    // AV-4 (D4): el permiso detenido suena en el teléfono de quien lo lleva a terreno y de quien lo reanuda; el de otros avisos no.
    const pushed = pushMock.pushNotice.mock.calls.map(([ids, notice]) => ({ ids: [...ids], kind: (notice as { kind: string }).kind }))
    expect(pushed).toEqual(expect.arrayContaining([{ ids: [SOL], kind: "permit_stopped" }, { ids: [PREV], kind: "permit_stopped" }]))
    expect(pushed.every((entry) => entry.kind === "permit_stopped")).toBe(true)

    const prevencion = await avisosPara(PREV)
    expect(prevencion).toHaveLength(1)
    expect(prevencion[0]).toMatchObject({ title: "Permiso de trabajo detenido", entityId: permiso.id })
    expect(prevencion[0]!.body).toMatch(/reanúdalo desde la ficha/)
    const solicitante = await avisosPara(SOL)
    expect(solicitante).toHaveLength(1)
    expect(solicitante[0]!.title).toBe("Permiso de trabajo suspendido")
    expect(solicitante[0]!.body).toMatch(/Lo reanuda Prevención/)
    // Quien detuvo (el supervisor) ya lo sabe.
    expect(await avisosPara(SUP)).toHaveLength(0)
  })

  it("la suspensión automática por vencimiento avisa a Prevención sin prometer una reanudación que ya no existe", async () => {
    const permiso = await permisoReal([await addWorker()])
    const aprobado = await mover(await mover(permiso, "pending_approval", SOLICITANTE), "approved", APROBADOR)
    await mover(aprobado, "active", PREVENCION)
    await testDb.update(schema.preventionWorkPermits)
      .set({ plannedStartAt: "2020-01-01T00:00:00.000Z", plannedEndAt: "2020-01-01T06:00:00.000Z" })
      .where(eq(schema.preventionWorkPermits.id, permiso.id))
    await testDb.delete(schema.notifications)

    await service.suspendExpiredPermits()

    const prevencion = await avisosPara(PREV)
    expect(prevencion).toHaveLength(1)
    expect(prevencion[0]!.body).toMatch(/se detuvo solo/)
    expect(prevencion[0]!.body).not.toMatch(/reanúdalo/)
    const solicitante = await avisosPara(SOL)
    expect(solicitante).toHaveLength(1)
    expect(solicitante[0]!.body).not.toMatch(/Lo reanuda Prevención/)
  })

  it("el aviso va al titular local de SU faena y, sin ninguno, sube al titular global", async () => {
    const aprobarEn = async (worksiteId: string) => {
      const id = await addPermit({ status: "pending_approval", worksiteId })
      const [fila] = await testDb.select().from(schema.preventionWorkPermits).where(eq(schema.preventionWorkPermits.id, id))
      await testDb.delete(schema.notifications)
      await service.transitionWorkPermit({ permitId: id, expectedVersion: fila!.version, toStatus: "approved" }, APROBADOR)
    }
    // En WS_OTRA el titular local de habilitar es PREV_OTRA: a él, no a la jefatura global ni a Prevención de otra faena.
    await aprobarEn(WS_OTRA)
    expect(await avisosPara(PREV_OTRA)).toHaveLength(1)
    expect(await avisosPara(PREV)).toHaveLength(0)
    expect(await avisosPara(GLOBAL)).toHaveLength(0)
    // En WS_SIN no hay titular local: sube a la jefatura global.
    await aprobarEn(WS_SIN)
    expect(await avisosPara(GLOBAL)).toHaveLength(1)
    expect(await avisosPara(PREV_OTRA)).toHaveLength(0)
  })

  it("tener cuenta no quita el enlace de acuse: sólo cuenta la que puede abrir el permiso en la faena", async () => {
    const account = async (id: string, workerId: string, extra: Partial<typeof schema.users.$inferInsert> = {}) =>
      testDb.insert(schema.users).values({ id, name: id, email: `${id}@ph.cl`, hashedPassword: "x", isActive: true, workerId, ...extra })
    const [propia, abre, inactiva, sinCuenta] = await Promise.all([addWorker(), addWorker(), addWorker(), addWorker()])
    // La que invita Recursos Humanos: existe, y no ve los permisos de trabajo.
    await account("ph-propia", propia!)
    await account("ph-abre", abre!)
    await account("ph-inactiva", inactiva!, { isActive: false })
    await testDb.insert(schema.rolePermissions).values({ roleId: "role-ph-sup", permissionId: `perm-${PERMS.view}` })
    await testDb.insert(schema.userRoles).values(["ph-abre", "ph-inactiva"].map((userId) => ({ userId, roleId: "role-ph-sup" })))
    await testDb.insert(schema.worksiteUsers).values(["ph-propia", "ph-abre", "ph-inactiva"].map((userId) => ({ userId, worksiteId: WS })))

    const permiso = await permisoReal([propia!, abre!, inactiva!, sinCuenta!])
    const detail = await service.getWorkPermitDetail(permiso.id, SOLICITANTE)
    const byWorker = new Map(detail!.crew.map((member) => [member.workerId, member.crewUserId]))
    expect(byWorker.get(abre!)).toBe("ph-abre")
    for (const workerId of [propia!, inactiva!, sinCuenta!]) expect(byWorker.get(workerId)).toBeNull()

    // Y el enlace le sirve a quien tiene cuenta.
    const member = detail!.crew.find((row) => row.workerId === propia)!
    await service.acknowledgePermitCrewByPublicToken({ crewId: member.id, token: derivePreventionAckToken("permiso", member.id) })
    expect((await service.getWorkPermitDetail(permiso.id, SOLICITANTE))!.crew.find((row) => row.id === member.id)!.acknowledgedAt).not.toBeNull()
  })

  describe("PV-8: acusa toda la cuadrilla", () => {
    async function permisoAprobadoConCuadrilla(size: number) {
      const workers = await Promise.all(Array.from({ length: size }, () => addWorker()))
      const permiso = await permisoReal(workers)
      const aprobado = await mover(await mover(permiso, "pending_approval", SOLICITANTE), "approved", APROBADOR)
      const crew = await testDb.select().from(schema.preventionPermitCrew).where(eq(schema.preventionPermitCrew.permitId, permiso.id))
      await testDb.delete(schema.notifications)
      return { permiso: aprobado, crew }
    }
    const acusar = (crewId: string) => service.acknowledgePermitCrewByPublicToken(
      { crewId, token: derivePreventionAckToken("permiso", crewId) }, { ip: "203.0.113.9", userAgent: "Terreno/1.0" },
    )

    it("avisa sólo con el último acuse, a solicitante, supervisor y a Prevención si está aprobado, y una sola vez", async () => {
      const { permiso, crew } = await permisoAprobadoConCuadrilla(2)
      await acusar(crew[0]!.id)
      expect(await avisosPara(SOL)).toHaveLength(0)

      await acusar(crew[1]!.id)
      for (const quien of [SOL, SUP]) {
        const avisos = await avisosPara(quien)
        expect(avisos).toHaveLength(1)
        expect(avisos[0]).toMatchObject({ title: "Cuadrilla completa: todos acusaron el AST", entityId: permiso.id, dedupeKey: `permit:crew-acked:${permiso.id}:v${permiso.version}` })
        expect(avisos[0]!.body).toMatch(/los 2 integrantes de la cuadrilla ya acusaron el AST\. Falta que Prevención lo habilite/)
      }
      const prevencion = await avisosPara(PREV)
      expect(prevencion).toHaveLength(1)
      expect(prevencion[0]).toMatchObject({ title: "Permiso de trabajo: cuadrilla completa" })

      // Reintentar el último acuse (OFF-7) es el mismo acuse: no vuelve a avisar.
      await acusar(crew[1]!.id)
      expect(await avisosPara(SOL)).toHaveLength(1)
      expect(await avisosPara(PREV)).toHaveLength(1)
    })

    it("un permiso aún sin aprobar avisa a solicitante y supervisor, no a Prevención", async () => {
      const permiso = await permisoReal([await addWorker()])
      const [integrante] = await testDb.select().from(schema.preventionPermitCrew).where(eq(schema.preventionPermitCrew.permitId, permiso.id))
      await testDb.delete(schema.notifications)

      await acusar(integrante!.id)

      expect(await avisosPara(SOL)).toHaveLength(1)
      expect((await avisosPara(SOL))[0]!.body).toMatch(/el integrante de la cuadrilla ya acusó el AST\.$/)
      expect(await avisosPara(PREV)).toHaveLength(0)
    })
  })
})
