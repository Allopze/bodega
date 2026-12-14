/**
 * Permiso de trabajo: las puertas que el flujo no cerraba (FX-C).
 *
 * #18 — `suspendExpiredPermits` pasaba a `suspended` también los permisos
 * `approved` vencidos, una transición que `PERMIT_TRANSITIONS.approved` no
 * admite: la máquina de estados se saltaba por la puerta de servicio.
 *
 * #21 — `supervisorUserId` y `riskEntryId` se guardaban sin validar. El
 * supervisor es quien verifica los controles en terreno: tiene que poder
 * hacerlo en ESA faena. El peligro MIPER tiene que ser de la matriz vigente de
 * la misma faena, igual que exige el marcador del mapa de riesgos.
 *
 * #63 — Enviar a aprobación, aprobar y suspender no avisaban a nadie: el
 * aprobador tenía que descubrir el permiso abriendo la bandeja, y una
 * suspensión (detener el trabajo) no le llegaba al supervisor.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"
import { readModuleHistory } from "@/lib/testing/audit-history"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
// El correo no es lo que se prueba y no hay SMTP en la suite.
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  sendBatchEmails: vi.fn().mockResolvedValue(undefined),
  getAppBaseUrl: () => "http://localhost",
}))

const service = await import("@/lib/services/prevention-permits")

const WS = "ws-pwg"
const WS_OTRA = "ws-pwg-otra"
const SCOPE = { mode: "some", ids: [WS, WS_OTRA] } as WorksiteScope
const TODOS = [
  "prevention:permits:view", "prevention:permits:manage", "prevention:permits:request",
  "prevention:permits:verify", "prevention:permits:approve", "prevention:permits:activate",
  "prevention:permits:suspend", "prevention:permits:close",
]
const SOLICITANTE = { userId: "pwg-solicitante", scope: SCOPE, permissions: TODOS.filter((p) => p !== "prevention:permits:approve") }
/** Supervisor y aprobador de la faena WS. */
const APROBADOR = { userId: "pwg-aprobador", scope: SCOPE, permissions: TODOS }
/** Tiene `verify`, pero sólo en la otra faena. */
const SUP_OTRA = "pwg-sup-otra"
/** Usuario activo sin `verify` en ninguna parte. */
const SIN_PERMISO = "pwg-sin-permiso"

let tipoId = ""

function ventana() {
  const inicio = new Date(Date.now() + 60 * 60 * 1000)
  return {
    plannedStartAt: inicio.toISOString(),
    plannedEndAt: new Date(inicio.getTime() + 6 * 60 * 60 * 1000).toISOString(),
  }
}

function nuevoPermiso(over: { supervisorUserId?: string; riskEntryId?: string | null } = {}) {
  return service.createWorkPermit({
    permitTypeId: tipoId, worksiteId: WS,
    taskDescription: "Cambio de luminarias en estructura sobre los 1,8 m.",
    location: "Nave de mantención",
    supervisorUserId: over.supervisorUserId ?? APROBADOR.userId,
    riskEntryId: over.riskEntryId ?? null,
    ...ventana(), crew: [{ workerId: "wk-pwg", role: "executor" }], controls: [],
  }, SOLICITANTE)
}

async function seedRiskEntry(id: string, matrixId: string) {
  await testDb.insert(schema.preventionRiskEntries).values({
    id, matrixId, processId: "proc-pwg", taskId: "task-pwg", positionId: "pos-pwg",
    hazardCode: id, hazard: "Caída de altura", riskFactor: "Trabajo sobre 1,8 m",
    expectedEventOrDamage: "Fractura", exposedPeopleDescription: "Eléctricos", exposedPeopleCount: 2,
    genderConsiderations: "Sin diferencias declaradas.", sensitiveWorkerConsiderations: "Sin trabajadores sensibles.",
    inherentDimensions: {}, inherentLevel: "high", residualDimensions: {}, residualLevel: "medium",
    responsibleUserId: APROBADOR.userId, responsibleSnapshot: "Aprobador",
  })
}

async function seedMatrix(id: string, worksiteId: string, status: "published" | "draft", version: number) {
  await testDb.insert(schema.preventionRiskMatrices).values({
    id, worksiteId, matrixVersion: version, title: `MIPER ${id}`, status,
    methodologyId: "meth-pwg", methodologySnapshot: {},
    // Fixture con la forma de la metodología anterior.
    isLegacy: true,
    revisionReason: "Versión de la matriz para la prueba de permisos.",
    participationSummary: "Participación documentada del comité paritario.",
    consultationEvidenceReference: "acta-consulta-pwg",
    effectiveFrom: "2026-09-01", reviewDueAt: "2027-09-01",
    createdByUserId: APROBADOR.userId,
    ...(status === "published"
      ? {
          reviewedByUserId: SUP_OTRA, approvedByUserId: APROBADOR.userId,
          publishedByUserId: APROBADOR.userId, publishedAt: "2026-09-01T12:00:00.000Z",
          publishedHashSha256: "c".repeat(64),
        }
      : {}),
  })
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await testDb.insert(schema.worksites).values([
    { id: WS, name: "Faena Permisos", code: "PWG", isActive: true },
    { id: WS_OTRA, name: "Faena Otra", code: "PWG2", isActive: true },
  ])
  await testDb.insert(schema.workers).values({
    id: "wk-pwg", rut: "17777777-7", firstName: "Ana", lastName: "Pérez",
    position: "Eléctrica", worksiteId: WS,
  })
  await testDb.insert(schema.users).values([
    { id: SOLICITANTE.userId, name: "Solicitante", email: "solicitante@pwg.cl", hashedPassword: "x", isActive: true },
    { id: APROBADOR.userId, name: "Aprobador", email: "aprobador@pwg.cl", hashedPassword: "x", isActive: true },
    { id: SUP_OTRA, name: "Supervisor otra faena", email: "otra@pwg.cl", hashedPassword: "x", isActive: true },
    { id: SIN_PERMISO, name: "Sin permiso", email: "sin@pwg.cl", hashedPassword: "x", isActive: true },
  ])
  // RBAC real: el supervisor se valida contra los permisos efectivos por faena,
  // no contra lo que dice el formulario.
  await testDb.insert(schema.permissions).values(TODOS.map((name) => ({ id: `perm-${name}`, name, module: "prevention" })))
  await testDb.insert(schema.roles).values([
    { id: "role-pwg-sup", name: "pwg_supervisor", label: "Supervisor de permisos", isGlobal: false },
    { id: "role-pwg-sol", name: "pwg_solicitante", label: "Solicitante de permisos", isGlobal: false },
  ])
  await testDb.insert(schema.rolePermissions).values([
    ...TODOS.map((name) => ({ roleId: "role-pwg-sup", permissionId: `perm-${name}` })),
    { roleId: "role-pwg-sol", permissionId: "perm-prevention:permits:request" },
  ])
  await testDb.insert(schema.userRoles).values([
    { userId: APROBADOR.userId, roleId: "role-pwg-sup" },
    { userId: SUP_OTRA, roleId: "role-pwg-sup" },
    { userId: SOLICITANTE.userId, roleId: "role-pwg-sol" },
  ])
  await testDb.insert(schema.worksiteUsers).values([
    { userId: APROBADOR.userId, worksiteId: WS },
    { userId: SUP_OTRA, worksiteId: WS_OTRA },
    { userId: SOLICITANTE.userId, worksiteId: WS },
  ])

  await testDb.insert(schema.preventionRiskMethodologies).values({
    id: "meth-pwg", code: "ISP-PWG", name: "Matriz ISP", versionLabel: "v1", kind: "primary",
    authoritySource: "ISP", createdByUserId: APROBADOR.userId,
  })
  await testDb.insert(schema.preventionRiskProcesses).values({ id: "proc-pwg", worksiteId: WS, code: "P1", name: "Mantención" })
  await testDb.insert(schema.preventionRiskTasks).values({ id: "task-pwg", processId: "proc-pwg", code: "T1", name: "Iluminación" })
  await testDb.insert(schema.preventionRiskPositions).values({ id: "pos-pwg", taskId: "task-pwg", code: "C1", name: "Eléctrico" })
  await seedMatrix("mx-pwg-vigente", WS, "published", 1)
  await seedMatrix("mx-pwg-borrador", WS, "draft", 2)
  await seedMatrix("mx-pwg-otra", WS_OTRA, "published", 1)
  await seedRiskEntry("re-pwg-vigente", "mx-pwg-vigente")
  await seedRiskEntry("re-pwg-borrador", "mx-pwg-borrador")
  await seedRiskEntry("re-pwg-otra", "mx-pwg-otra")

  const tipo = await service.createPermitType({
    code: "ALT-PWG", name: "Trabajo en altura",
    requiresIsolation: false, requiresMeasurement: false, requiresJsa: false,
    requiresCrewAcknowledgement: false, maxDurationHours: 8,
    legalBasis: "DS 44/2024: tarea crítica en altura.",
  }, APROBADOR)
  tipoId = tipo.id
})

beforeEach(async () => {
  await testDb.delete(schema.notifications)
})

const avisosPara = async (userId: string) =>
  testDb.select().from(schema.notifications).where(eq(schema.notifications.userId, userId))

async function enviar(permit: { id: string; version: number }) {
  return service.transitionWorkPermit({
    permitId: permit.id, expectedVersion: permit.version, toStatus: "pending_approval",
    reason: "Permiso completo, se envía a aprobación.",
  }, SOLICITANTE)
}
async function aprobar(permit: { id: string; version: number }) {
  return service.transitionWorkPermit({
    permitId: permit.id, expectedVersion: permit.version, toStatus: "approved",
    reason: "Revisión documental conforme al estándar de altura.",
  }, APROBADOR)
}
async function activar(permit: { id: string; version: number }) {
  return service.transitionWorkPermit({
    permitId: permit.id, expectedVersion: permit.version, toStatus: "active",
    reason: "Controles verificados en terreno antes de iniciar.",
  }, APROBADOR)
}

describe("#21 — supervisor y peligro MIPER validados al crear", () => {
  it("rechaza un supervisor sin permiso de verificar", async () => {
    await expect(nuevoPermiso({ supervisorUserId: SIN_PERMISO })).rejects.toThrow(/supervisor/i)
  })

  it("rechaza un supervisor que sólo verifica en otra faena", async () => {
    await expect(nuevoPermiso({ supervisorUserId: SUP_OTRA })).rejects.toThrow(/supervisor/i)
  })

  it("rechaza un peligro de la matriz de otra faena", async () => {
    await expect(nuevoPermiso({ riskEntryId: "re-pwg-otra" })).rejects.toThrow(/MIPER vigente/)
  })

  it("rechaza un peligro de una matriz en borrador", async () => {
    await expect(nuevoPermiso({ riskEntryId: "re-pwg-borrador" })).rejects.toThrow(/MIPER vigente/)
  })

  it("acepta un supervisor de la faena y un peligro de su matriz vigente", async () => {
    const permit = await nuevoPermiso({ riskEntryId: "re-pwg-vigente" })
    expect(permit).toMatchObject({ supervisorUserId: APROBADOR.userId, riskEntryId: "re-pwg-vigente" })
  })

  it("los permisos nacen con folio correlativo PT-AAAA-NNNN, uno tras otro (migración 0381)", async () => {
    const primero = await nuevoPermiso()
    const segundo = await nuevoPermiso()
    const numero = (code: string) => Number(/^PT-\d{4}-(\d{4})$/.exec(code)?.[1])
    expect(primero.code).toMatch(/^PT-\d{4}-\d{4}$/)
    expect(numero(segundo.code)).toBe(numero(primero.code) + 1)
    expect(primero.legacyCode).toBeNull()
  })
})

describe("#63 — avisos del flujo del permiso", () => {
  it("enviar a aprobación avisa a quien puede aprobar en la faena", async () => {
    const permit = await nuevoPermiso()
    await enviar(permit)
    const avisos = await avisosPara(APROBADOR.userId)
    expect(avisos).toHaveLength(1)
    expect(avisos[0]).toMatchObject({ entityType: "work_permit", entityId: permit.id })
    // Quien aprueba en otra faena no tiene nada que hacer con este permiso.
    expect(await avisosPara(SUP_OTRA)).toHaveLength(0)
  })

  it("AV-3: si el único titular local de aprobar es quien solicitó, el aviso escala al titular global", async () => {
    await testDb.insert(schema.users).values({ id: "pwg-global", name: "Jefatura", email: "global@pwg.cl", hashedPassword: "x", isActive: true })
    await testDb.insert(schema.roles).values({ id: "role-pwg-glob", name: "pwg_global", label: "Jefatura global", isGlobal: true })
    await testDb.insert(schema.rolePermissions).values({ roleId: "role-pwg-glob", permissionId: "perm-prevention:permits:approve" })
    await testDb.insert(schema.userRoles).values({ userId: "pwg-global", roleId: "role-pwg-glob" })
    // APROBADOR es el único local con `approve` en WS y también quien solicita y envía.
    const permit = await service.createWorkPermit({
      permitTypeId: tipoId, worksiteId: WS,
      taskDescription: "Cambio de luminarias en estructura sobre los 1,8 m.",
      location: "Nave de mantención", supervisorUserId: APROBADOR.userId, riskEntryId: null,
      ...ventana(), crew: [{ workerId: "wk-pwg", role: "executor" }], controls: [],
    }, APROBADOR)
    await service.transitionWorkPermit({
      permitId: permit.id, expectedVersion: permit.version, toStatus: "pending_approval",
      reason: "Permiso completo, se envía a aprobación.",
    }, APROBADOR)
    expect(await avisosPara(APROBADOR.userId)).toHaveLength(0)
    expect(await avisosPara("pwg-global")).toHaveLength(1)
  })

  it("aprobar avisa al solicitante", async () => {
    const permit = await nuevoPermiso()
    const enviado = await enviar(permit)
    await testDb.delete(schema.notifications)
    await aprobar(enviado)
    const avisos = await avisosPara(SOLICITANTE.userId)
    expect(avisos).toHaveLength(1)
    expect(avisos[0]!.title).toMatch(/aprobado/i)
    // A14: quien solicita no habilita; el aviso le dice quién lo hace en vez de mandarlo a un botón que no tiene.
    expect(avisos[0]!.body).toMatch(/lo habilita Prevención/)
  })

  it("suspender avisa al solicitante", async () => {
    const permit = await nuevoPermiso()
    const vigente = await activar(await aprobar(await enviar(permit)))
    await testDb.delete(schema.notifications)
    await service.transitionWorkPermit({
      permitId: permit.id, expectedVersion: vigente.version, toStatus: "suspended",
      reason: "Viento sobre el límite para trabajo en altura.",
    }, APROBADOR)
    const avisos = await avisosPara(SOLICITANTE.userId)
    expect(avisos).toHaveLength(1)
    expect(avisos[0]!.title).toMatch(/suspendido/i)
  })
})

describe("D21 — motivo solo donde lo exige un control", () => {
  const sinMotivo = (permit: { id: string; version: number }, toStatus: string, by = APROBADOR) =>
    service.transitionWorkPermit({ permitId: permit.id, expectedVersion: permit.version, toStatus }, by)

  it("enviar, aprobar y habilitar no piden motivo y la bitácora queda con el texto por defecto", async () => {
    const permit = await nuevoPermiso()
    const enviado = await sinMotivo(permit, "pending_approval", SOLICITANTE)
    const aprobado = await sinMotivo(enviado, "approved")
    const vigente = await sinMotivo(aprobado, "active")
    expect(vigente.status).toBe("active")
    expect(await service.permitCloseNeedsSummary(permit.id)).toBe(false)
    const cerrado = await sinMotivo(vigente, "closed")
    expect(cerrado.closureSummary).toBe("Cerrado sin novedades")
  })

  it("detener sigue exigiendo motivo y, tras una suspensión, reanudar dice «Reanudado» y cerrar pide resumen", async () => {
    const permit = await nuevoPermiso()
    const vigente = await activar(await aprobar(await enviar(permit)))
    await expect(sinMotivo(vigente, "suspended")).rejects.toThrow(/motivo/i)
    const suspendido = await service.transitionWorkPermit({
      permitId: permit.id, expectedVersion: vigente.version, toStatus: "suspended",
      reason: "Viento sobre el límite para trabajo en altura.",
    }, APROBADOR)
    const reanudado = await sinMotivo(suspendido, "active")
    expect(reanudado.suspensionReason).toBeNull()
    const bitacora = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, permit.id))
    expect(bitacora.some((fila) => fila.reason === "Reanudado" && fila.newState?.includes('"toStatus":"active"'))).toBe(true)
    expect(await service.permitCloseNeedsSummary(permit.id)).toBe(true)
    await expect(sinMotivo(reanudado, "closed")).rejects.toThrow(/motivo/i)
    const cerrado = await service.transitionWorkPermit({
      permitId: permit.id, expectedVersion: reanudado.version, toStatus: "closed",
      reason: "Se suspendió por viento y se reanudó sin incidentes.",
    }, APROBADOR)
    expect(cerrado.status).toBe("closed")
  })
})

describe("D21 — cierre con novedades: medición fuera de rango y suspensión automática", () => {
  const sinMotivo = (permit: { id: string; version: number }, toStatus: string) =>
    service.transitionWorkPermit({ permitId: permit.id, expectedVersion: permit.version, toStatus }, APROBADOR)

  it("una medición fuera de rango obliga a resumir el cierre; una en rango no", async () => {
    const permit = await nuevoPermiso()
    const vigente = await activar(await aprobar(await enviar(permit)))
    const medir = (value: number) => service.addPermitMeasurement({
      permitId: permit.id, parameter: "Oxígeno", value, unit: "%", acceptableMin: 19.5, acceptableMax: 23.5,
      equipmentTag: "DET-01", takenAt: new Date().toISOString(),
    }, APROBADOR)
    await medir(20.9)
    expect(await service.permitCloseNeedsSummary(permit.id)).toBe(false)
    await medir(17)
    expect(await service.permitCloseNeedsSummary(permit.id)).toBe(true)
    // Las mediciones suben la versión del permiso: se cierra con la vigente.
    const actual = (await testDb.select().from(schema.preventionWorkPermits).where(eq(schema.preventionWorkPermits.id, permit.id)))[0]!
    expect(actual.version).toBeGreaterThan(vigente.version)
    await expect(sinMotivo(actual, "closed")).rejects.toThrow(/motivo/i)
  })

  it("la suspensión automática por vencimiento también cuenta como novedad", async () => {
    const permit = await nuevoPermiso()
    await activar(await aprobar(await enviar(permit)))
    expect(await service.permitCloseNeedsSummary(permit.id)).toBe(false)
    await testDb.update(schema.preventionWorkPermits)
      .set({ plannedStartAt: "2020-01-01T00:00:00.000Z", plannedEndAt: "2020-01-01T06:00:00.000Z" })
      .where(eq(schema.preventionWorkPermits.id, permit.id))
    await service.suspendExpiredPermits()
    expect(await service.permitCloseNeedsSummary(permit.id)).toBe(true)
  })
})

describe("#18 — vencimiento automático respeta la máquina de estados", () => {
  async function vencer(permitId: string) {
    await testDb.update(schema.preventionWorkPermits)
      .set({ plannedStartAt: "2020-01-01T00:00:00.000Z", plannedEndAt: "2020-01-01T06:00:00.000Z" })
      .where(eq(schema.preventionWorkPermits.id, permitId))
  }
  const estado = async (permitId: string) =>
    (await testDb.select().from(schema.preventionWorkPermits).where(eq(schema.preventionWorkPermits.id, permitId)))[0]!

  it("un permiso vigente vencido pasa a suspendido y avisa al solicitante", async () => {
    const permit = await nuevoPermiso()
    await activar(await aprobar(await enviar(permit)))
    await vencer(permit.id)
    await testDb.delete(schema.notifications)

    await service.suspendExpiredPermits()
    const fila = await estado(permit.id)
    expect(fila.status).toBe("suspended")
    expect(fila.suspendedByUserId).toBeNull()
    expect(await avisosPara(SOLICITANTE.userId)).toHaveLength(1)
  })

  it("un permiso aprobado vencido NO pasa a suspendido: approved → suspended no existe", async () => {
    const permit = await nuevoPermiso()
    await aprobar(await enviar(permit))
    await vencer(permit.id)

    await service.suspendExpiredPermits()
    const fila = await estado(permit.id)
    expect(fila.status).not.toBe("suspended")
  })
})

describe("PT-6 (D23) — verificar controles en lote", () => {
  const DECLARACION = { declaration: true as const }

  async function conControles(descripciones: string[], by = SOLICITANTE) {
    const permit = await service.createWorkPermit({
      permitTypeId: tipoId, worksiteId: WS,
      taskDescription: "Cambio de luminarias en estructura sobre los 1,8 m.",
      location: "Nave de mantención", supervisorUserId: APROBADOR.userId, riskEntryId: null,
      ...ventana(), crew: [{ workerId: "wk-pwg", role: "executor" }],
      controls: descripciones.map((description) => ({ description, isMandatory: true })),
    }, by)
    const controls = await testDb.select().from(schema.preventionPermitControls)
      .where(eq(schema.preventionPermitControls.permitId, permit.id))
    const porNombre = (description: string) => controls.find((item) => item.description === description)!
    return { permit, controls, porNombre }
  }
  const control = async (id: string) =>
    (await testDb.select().from(schema.preventionPermitControls).where(eq(schema.preventionPermitControls.id, id)))[0]!
  const permiso = async (id: string) =>
    (await testDb.select().from(schema.preventionWorkPermits).where(eq(schema.preventionWorkPermits.id, id)))[0]!

  it("deja a cada control con la misma evidencia que al verificarlo de a uno y sube la versión una sola vez", async () => {
    const { permit, porNombre } = await conControles(["Barandas instaladas", "Arnés revisado", "Zona demarcada"])
    const a = porNombre("Barandas instaladas")
    const b = porNombre("Arnés revisado")
    const c = porNombre("Zona demarcada")

    const resultado = await service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: permit.version, ...DECLARACION,
      verifiedControlIds: [a.id, b.id],
      exceptions: [{ controlId: c.id, notApplicableReason: "No hay tránsito peatonal en el sector" }],
    }, APROBADOR)

    expect(resultado).toMatchObject({ verified: 2, exceptions: 1, version: permit.version + 1 })
    for (const verificado of [a, b]) {
      expect(await control(verificado.id)).toMatchObject({
        verified: true, verifiedByUserId: APROBADOR.userId, notApplicableReason: null,
      })
      expect((await control(verificado.id)).verifiedAt).toBeTruthy()
    }
    // La excepción queda igual que un «No aplica» de a uno: no verificado, sin verificador y con su motivo.
    expect(await control(c.id)).toMatchObject({
      verified: false, verifiedByUserId: null, verifiedAt: null, notApplicableReason: "No hay tránsito peatonal en el sector",
    })
    expect((await permiso(permit.id)).version).toBe(permit.version + 1)
  })

  it("registra UNA sola fila de bitácora para el lote, con la declaración, lo verificado y cada excepción", async () => {
    const { permit, porNombre } = await conControles(["Control uno", "Control dos", "Control tres"])
    await service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: permit.version, ...DECLARACION,
      verifiedControlIds: [porNombre("Control uno").id, porNombre("Control dos").id],
      exceptions: [{ controlId: porNombre("Control tres").id, notApplicableReason: "No hay energía que aislar" }],
    }, APROBADOR)

    const filas = await readModuleHistory(testDb, { module: "permit", entityType: "permit", entityId: permit.id, changeType: "controls_verified_batch" })
    expect(filas).toHaveLength(1)
    expect(filas[0]!.actorUserId).toBe(APROBADOR.userId)
    expect(filas[0]!.reason).toMatch(/2 control\(es\) verificado\(s\).*1 marcado\(s\) como no aplica/)
    expect(filas[0]!.afterState).toMatchObject({
      declaration: "Verifiqué en terreno estos controles",
      verified: [{ description: "Control uno" }, { description: "Control dos" }],
      exceptions: [{ description: "Control tres", notApplicableReason: "No hay energía que aislar" }],
    })
  })

  it("exige la declaración explícita: sin ella no se verifica nada", async () => {
    const { permit, controls } = await conControles(["Sin declarar uno", "Sin declarar dos"])
    for (const declaration of [false, undefined]) {
      await expect(service.verifyPermitControlsBatch({
        permitId: permit.id, expectedVersion: permit.version, declaration,
        verifiedControlIds: controls.map((item) => item.id),
      }, APROBADOR)).rejects.toThrow(/Declara que verificaste/)
    }
    expect((await Promise.all(controls.map((item) => control(item.id)))).every((item) => !item.verified)).toBe(true)
    expect((await permiso(permit.id)).version).toBe(permit.version)
  })

  it("una excepción sin motivo se rechaza y no deja nada a medias", async () => {
    const { permit, porNombre } = await conControles(["Excepción uno", "Excepción dos"])
    await expect(service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: permit.version, ...DECLARACION,
      verifiedControlIds: [porNombre("Excepción uno").id],
      exceptions: [{ controlId: porNombre("Excepción dos").id, notApplicableReason: "  " }],
    }, APROBADOR)).rejects.toThrow(/por qué no aplica/)
    expect((await control(porNombre("Excepción uno").id)).verified).toBe(false)
  })

  it("expectedVersion: si otra persona movió el permiso mientras tanto, el lote se rechaza entero", async () => {
    const { permit, porNombre } = await conControles(["Versión uno", "Versión dos"])
    // Otra persona verifica uno de los controles de a uno: sube la versión del permiso.
    await service.verifyPermitControl({ controlId: porNombre("Versión uno").id, verified: true }, APROBADOR)

    await expect(service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: permit.version, ...DECLARACION,
      verifiedControlIds: [porNombre("Versión uno").id, porNombre("Versión dos").id],
    }, APROBADOR)).rejects.toThrow(/cambió mientras lo editabas/)
    // «Versión dos» no se tocó y «Versión uno» conserva lo que hizo la otra persona.
    expect((await control(porNombre("Versión dos").id)).verified).toBe(false)
    const vigente = await permiso(permit.id)
    expect(vigente.version).toBe(permit.version + 1)
    // Con la versión nueva, el lote solo puede cerrar lo que sigue pendiente.
    await expect(service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: vigente.version, ...DECLARACION,
      verifiedControlIds: [porNombre("Versión uno").id, porNombre("Versión dos").id],
    }, APROBADOR)).rejects.toThrow(/Ya no están pendientes/)
    expect((await control(porNombre("Versión dos").id)).verified).toBe(false)
    await service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: vigente.version, ...DECLARACION,
      verifiedControlIds: [porNombre("Versión dos").id],
    }, APROBADOR)
    expect((await control(porNombre("Versión dos").id)).verified).toBe(true)
  })

  it("no reescribe un control que otra persona ya declaró «no aplica»", async () => {
    const { permit, porNombre } = await conControles(["Resuelto por otro", "Pendiente"])
    await service.verifyPermitControl({ controlId: porNombre("Resuelto por otro").id, verified: false, notApplicableReason: "No aplica a este trabajo" }, APROBADOR)
    const vigente = await permiso(permit.id)
    await expect(service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: vigente.version, ...DECLARACION,
      verifiedControlIds: [porNombre("Resuelto por otro").id, porNombre("Pendiente").id],
    }, APROBADOR)).rejects.toThrow(/Ya no están pendientes: «Resuelto por otro»/)
    expect(await control(porNombre("Resuelto por otro").id)).toMatchObject({ verified: false, notApplicableReason: "No aplica a este trabajo" })
  })

  it("rechaza controles de otro permiso, un control repetido y un lote vacío", async () => {
    const uno = await conControles(["Propio uno", "Propio dos"])
    const otro = await conControles(["Ajeno uno"])
    await expect(service.verifyPermitControlsBatch({
      permitId: uno.permit.id, expectedVersion: uno.permit.version, ...DECLARACION,
      verifiedControlIds: [uno.porNombre("Propio uno").id, otro.porNombre("Ajeno uno").id],
    }, APROBADOR)).rejects.toThrow(/no pertenece a este permiso/)
    await expect(service.verifyPermitControlsBatch({
      permitId: uno.permit.id, expectedVersion: uno.permit.version, ...DECLARACION,
      verifiedControlIds: [uno.porNombre("Propio uno").id, uno.porNombre("Propio uno").id],
    }, APROBADOR)).rejects.toThrow(/dos veces/)
    await expect(service.verifyPermitControlsBatch({
      permitId: uno.permit.id, expectedVersion: uno.permit.version, ...DECLARACION,
      verifiedControlIds: [], exceptions: [],
    }, APROBADOR)).rejects.toThrow(/al menos un control/)
    expect((await control(otro.porNombre("Ajeno uno").id)).verified).toBe(false)
  })

  it("exige el permiso de verificar en la faena y no toca permisos terminados", async () => {
    const { permit, controls } = await conControles(["Permiso uno", "Permiso dos"])
    const sinVerify = { ...SOLICITANTE, permissions: SOLICITANTE.permissions.filter((item) => item !== "prevention:permits:verify") }
    await expect(service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: permit.version, ...DECLARACION,
      verifiedControlIds: controls.map((item) => item.id),
    }, sinVerify)).rejects.toThrow(/fuera de alcance/)
    const otraFaena = { ...APROBADOR, scope: { mode: "some", ids: [WS_OTRA] } as WorksiteScope }
    await expect(service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: permit.version, ...DECLARACION,
      verifiedControlIds: controls.map((item) => item.id),
    }, otraFaena)).rejects.toThrow(/fuera de alcance/)

    await testDb.update(schema.preventionWorkPermits).set({ status: "cancelled" }).where(eq(schema.preventionWorkPermits.id, permit.id))
    await expect(service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: permit.version, ...DECLARACION,
      verifiedControlIds: controls.map((item) => item.id),
    }, APROBADOR)).rejects.toThrow(/permiso terminado/)
  })

  it("los controles verificados en lote cuentan para habilitar igual que los de a uno", async () => {
    const { permit, controls } = await conControles(["Habilita uno", "Habilita dos"])
    const antes = await service.evaluatePermitReadiness(permit.id, { ...APROBADOR, permissions: [...APROBADOR.permissions, "prevention:permits:view"] })
    expect(antes.blockers.filter((item) => item.kind === "control_pending")).toHaveLength(2)
    await service.verifyPermitControlsBatch({
      permitId: permit.id, expectedVersion: permit.version, ...DECLARACION,
      verifiedControlIds: controls.map((item) => item.id),
    }, APROBADOR)
    const despues = await service.evaluatePermitReadiness(permit.id, { ...APROBADOR, permissions: [...APROBADOR.permissions, "prevention:permits:view"] })
    expect(despues.blockers.filter((item) => item.kind === "control_pending")).toHaveLength(0)
  })
})
