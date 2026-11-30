import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, asc, eq } from "drizzle-orm"
import path from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { MantWorksiteScope } from "@/lib/services/mantencion/fleet"
import { SYSTEM_PERMISSIONS } from "@/lib/auth/system-rbac"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Alcance del editor de pautas (UI-PAU-2, auditoría UI de Mantención 2026-11-28), contra un Postgres de verdad
 * (PGlite con todas las migraciones):
 *
 * - la lista de equipos para asignar y el desglose del editor sólo cuentan las faenas de quien mira;
 * - la jefatura global (alcance «all») sigue viendo y asignando todo;
 * - un id de otra faena se rechaza ENTERO y sin escribir, aunque el resto de la selección sea válido;
 * - liberar una pauta sólo toca los equipos del alcance: los de otra faena conservan su pauta;
 * - eliminar una pauta que tiene equipos de otra faena exige alcance total: a quien no lo tiene se le rechaza sin escribir;
 * - dos corridas con los mismos datos no dejan diferencias (la segunda no escribe);
 * - `recordAudit` va en la misma transacción que la escritura: si la transacción cae, cae también la auditoría.
 *
 * El alcance se calcula igual que la página de la pauta: `equipmentScope(viewerFromSession(session))`, con la
 * sesión que arma el RBAC real del usuario. Los permisos de pautas y de equipos que se otorgan al encargado son
 * datos de prueba (como en `mantencion-seguridad-pglite.test.ts`); no cambian ningún grant del producto.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

// PGlite tiene una sola conexión: una auditoría escrita con `db` dentro de la transacción se bloquea (deadlock)
// en vez de fallar. Por eso el espía exige el cliente explícito: sin él lanza de inmediato, y la prueba exige que
// el cliente sea la transacción misma.
const auditClients = vi.hoisted(() => [] as unknown[])
vi.mock("@/lib/audit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audit")>()
  return {
    ...actual,
    recordAudit: (params: Parameters<typeof actual.recordAudit>[0], client?: Parameters<typeof actual.recordAudit>[1]) => {
      if (client === undefined) throw new Error("recordAudit sin la transacción de la escritura")
      auditClients.push(client)
      return actual.recordAudit(params, client)
    },
  }
})

const { getUserRbacById } = await import("@/lib/auth/rbac")
const { equipmentScope, viewerFromSession } = await import("@/lib/services/mantencion/access")
const { assignEquipment, assignEquipmentTx, listAssignCandidates } = await import("@/lib/services/mantencion/schedule-assign")
const { createSchedule, deleteSchedule, loadScheduleEditor } = await import("@/lib/services/mantencion/schedules")

// ── Actores ─────────────────────────────────────────────────────────────────

/** Actor de la acción de asignar: el alcance que calcula la página, con el RBAC real del usuario. */
async function actorFor(userId: string) {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  const session = {
    user: { id: rbac.id, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal },
  }
  const viewer = viewerFromSession(session as unknown as Parameters<typeof viewerFromSession>[0])
  return { userId: rbac.id, email: rbac.email, scope: equipmentScope(viewer) }
}

// ── Lectura del estado ──────────────────────────────────────────────────────

function expectOk<T extends { ok: boolean }>(outcome: T): Extract<T, { ok: true }> {
  if (!outcome.ok) throw new Error(`Se esperaba éxito: ${(outcome as { message?: string }).message ?? ""}`)
  return outcome as Extract<T, { ok: true }>
}

/** Pauta actual de cada perfil de equipo (`null` = sin pauta). */
async function assignments(): Promise<Record<string, string | null>> {
  const rows = await testDb.select({ vehicleId: schema.mantEquipmentProfiles.vehicleId, scheduleId: schema.mantEquipmentProfiles.scheduleId })
    .from(schema.mantEquipmentProfiles)
    .orderBy(asc(schema.mantEquipmentProfiles.vehicleId))
  return Object.fromEntries(rows.map((row) => [row.vehicleId, row.scheduleId]))
}

async function assignmentAudits() {
  return testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_schedule_assignment"))
}

async function historyCount(): Promise<number> {
  return (await testDb.select().from(schema.mantEquipmentHistory)).length
}

// ── Base de datos ───────────────────────────────────────────────────────────

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  // Encargado de su faena: supervisor (ve su faena) al que se le suma gestionar pautas y equipos.
  const permissionId = (name: string) => {
    const permission = SYSTEM_PERMISSIONS.find((item) => item.name === name)
    if (!permission) throw new Error(`Falta el permiso ${name}`)
    return permission.id
  }
  await testDb.insert(schema.userPermissions).values([
    { userId: IDS.supBio, permissionId: permissionId("mant:schedules:manage") },
    { userId: IDS.supBio, permissionId: permissionId("mant:equipment:manage") },
  ])
})

beforeEach(async () => {
  auditClients.length = 0
  await testDb.delete(schema.auditLog)
  await testDb.delete(schema.mantEquipmentHistory)
  // Estado sembrado: los tres camiones km en la pauta km (la máquina de horas no cambia en estas pruebas).
  for (const vehicleId of [IDS.truckBio, IDS.truckCho, IDS.truckAra]) {
    await testDb.update(schema.mantEquipmentProfiles).set({ scheduleId: IDS.schKm }).where(eq(schema.mantEquipmentProfiles.vehicleId, vehicleId))
  }
})

afterAll(async () => { await pg.close() })

// ── Pruebas ─────────────────────────────────────────────────────────────────

describe("UI-PAU-2 · el editor de pautas sólo lista, cuenta y asigna equipos del alcance de quien mira", () => {
  it("el encargado de Biodiversa ve sólo su equipo en la lista de asignación", async () => {
    const encargado = await actorFor(IDS.supBio)
    expect(encargado.scope).toEqual([IDS.wsBio])
    const lista = await listAssignCandidates(IDS.schKm, encargado.scope)
    expect(lista!.candidates.map((item) => item.vehicleId)).toEqual([IDS.truckBio])
  })

  it("el editor cuenta y agrupa por faena sólo los equipos del alcance (el total incluido)", async () => {
    const encargado = await actorFor(IDS.supBio)
    const model = await loadScheduleEditor(IDS.schKm, encargado.scope)
    expect(model!.equipment).toEqual({ total: 1, byWorksite: [{ worksiteId: IDS.wsBio, worksiteName: "Biodiversa", count: 1 }] })
  })

  it("la jefatura global (alcance «all») ve y cuenta las tres faenas", async () => {
    const jefe = await actorFor(IDS.jefe)
    expect(jefe.scope).toBe("all")
    const lista = await listAssignCandidates(IDS.schKm, jefe.scope)
    expect(lista!.candidates.map((item) => item.vehicleId).sort()).toEqual([IDS.truckAra, IDS.truckBio, IDS.truckCho].sort())
    const model = await loadScheduleEditor(IDS.schKm, jefe.scope)
    expect(model!.equipment.total).toBe(3)
    expect(model!.equipment.byWorksite.map((site) => site.worksiteId).sort()).toEqual([IDS.wsAra, IDS.wsBio, IDS.wsCho].sort())
  })

  it("el alcance es obligatorio: ninguna de las dos funciones tiene valor por defecto ni parámetro opcional", () => {
    // `length` cuenta los parámetros hasta el primero con valor por defecto: con `scope = "all"` valdría 1.
    expect(listAssignCandidates.length).toBe(2)
    expect(loadScheduleEditor.length).toBe(2)
    // El tipo exige el segundo argumento: un `scope?` opcional no pasa esta comprobación (la verifica `typecheck`).
    expectTypeOf(listAssignCandidates).parameters.toEqualTypeOf<[scheduleId: string, scope: MantWorksiteScope]>()
    expectTypeOf(loadScheduleEditor).parameters.toEqualTypeOf<[scheduleId: string, scope: MantWorksiteScope]>()
  })

  it("un id de otra faena se rechaza entero y sin escribir, aunque el resto de la selección sea válido", async () => {
    // La jefatura deja la pauta sólo en Arauco: Biodiversa y Cholguán quedan sin pauta.
    expectOk(await assignEquipment(await actorFor(IDS.jefe), { scheduleId: IDS.schKm, vehicleIds: [IDS.truckAra] }))
    const antes = await assignments()
    const auditasAntes = (await assignmentAudits()).length
    const historialAntes = await historyCount()
    expect(antes).toMatchObject({ [IDS.truckBio]: null, [IDS.truckCho]: null, [IDS.truckAra]: IDS.schKm })

    // El encargado forja la selección: su equipo (Biodiversa) y uno de Cholguán. Debe fallar entero.
    const encargado = await actorFor(IDS.supBio)
    const rechazo = await assignEquipment(encargado, { scheduleId: IDS.schKm, vehicleIds: [IDS.truckBio, IDS.truckCho] })
    expect(rechazo).toEqual({ ok: false, message: "Hay equipos de otra faena en la selección: quítalos para continuar." })

    expect(await assignments()).toEqual(antes)
    expect((await assignmentAudits()).length).toBe(auditasAntes)
    expect(await historyCount()).toBe(historialAntes)
  })

  it("un id que no puede recibir la pauta (retirado o inexistente) también se rechaza sin escribir", async () => {
    const encargado = await actorFor(IDS.supBio)
    const antes = await assignments()
    // El equipo retirado es de Biodiversa (dentro del alcance) pero no es candidato: no se ignora en silencio.
    const rechazo = await assignEquipment(encargado, { scheduleId: IDS.schKm, vehicleIds: [IDS.truckBio, IDS.retired, "v-no-existe"] })
    expect(rechazo).toMatchObject({ ok: false, message: expect.stringContaining("no pueden recibir esta pauta") })
    expect(await assignments()).toEqual(antes)
    expect(await assignmentAudits()).toHaveLength(0)
  })

  it("el encargado libera sólo los equipos de su faena: los de otra faena conservan su pauta y queda auditado", async () => {
    const encargado = await actorFor(IDS.supBio)
    const resultado = expectOk(await assignEquipment(encargado, { scheduleId: IDS.schKm, vehicleIds: [] }))
    expect(resultado.data).toEqual({ added: 0, moved: 0, removed: 1 })
    expect(await assignments()).toMatchObject({ [IDS.truckBio]: null, [IDS.truckCho]: IDS.schKm, [IDS.truckAra]: IDS.schKm })

    const [auditoria] = await assignmentAudits()
    expect(auditoria).toMatchObject({ userId: IDS.supBio, entityId: IDS.schKm })
    // Sólo aparecen los códigos de su faena: la auditoría no revela equipos ajenos.
    expect(JSON.parse(String(auditoria!.newState))).toMatchObject({ removed: 1, released: ["KA-135"] })
  })

  it("dos corridas con los mismos datos no dejan diferencias: la segunda no escribe nada", async () => {
    const encargado = await actorFor(IDS.supBio)
    expectOk(await assignEquipment(encargado, { scheduleId: IDS.schKm, vehicleIds: [] }))
    const despuesDeLaPrimera = await assignments()
    const auditasDespues = (await assignmentAudits()).length
    const historialDespues = await historyCount()

    const segunda = expectOk(await assignEquipment(encargado, { scheduleId: IDS.schKm, vehicleIds: [] }))
    expect(segunda).toMatchObject({ message: "Sin cambios en la asignación.", data: { added: 0, moved: 0, removed: 0 } })
    expect(await assignments()).toEqual(despuesDeLaPrimera)
    expect((await assignmentAudits()).length).toBe(auditasDespues)
    expect(await historyCount()).toBe(historialDespues)
  })

  it("la auditoría va en la misma transacción que la escritura: si la transacción cae, no queda ninguna de las dos", async () => {
    const encargado = await actorFor(IDS.supBio)
    const antes = await assignments()
    const auditasAntes = (await assignmentAudits()).length
    const historialAntes = await historyCount()

    await expect(testDb.transaction(async (tx) => {
      const outcome = expectOk(await assignEquipmentTx(tx, encargado, { scheduleId: IDS.schKm, vehicleIds: [] }))
      expect(outcome.data.removed).toBe(1)
      // La auditoría se escribió con la transacción misma (no con `db`), y dentro de ella ya está.
      expect(auditClients.at(-1)).toBe(tx)
      expect(await tx.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_schedule_assignment"))).toHaveLength(auditasAntes + 1)
      throw new Error("fallo forzado después de la auditoría")
    })).rejects.toThrow("fallo forzado después de la auditoría")

    expect(await assignments()).toEqual(antes)
    expect((await assignmentAudits()).length).toBe(auditasAntes)
    expect(await historyCount()).toBe(historialAntes)
  })

  it("quien no administra equipos (alcance vacío) no lista, no cuenta y no libera ningún equipo", async () => {
    const sinAlcance = { userId: IDS.plain, email: null, scope: [] as string[] }
    expect((await listAssignCandidates(IDS.schKm, []))!.candidates).toEqual([])
    expect((await loadScheduleEditor(IDS.schKm, []))!.equipment).toEqual({ total: 0, byWorksite: [] })

    const antes = await assignments()
    expectOk(await assignEquipment(sinAlcance, { scheduleId: IDS.schKm, vehicleIds: [] }))
    expect(await assignments()).toEqual(antes)
    const rechazo = await assignEquipment(sinAlcance, { scheduleId: IDS.schKm, vehicleIds: [IDS.truckBio] })
    expect(rechazo).toMatchObject({ ok: false })
    expect(await assignments()).toEqual(antes)
  })

  it("la jefatura global asigna en todas las faenas y la selección queda exactamente como la envió", async () => {
    const jefe = await actorFor(IDS.jefe)
    const resultado = expectOk(await assignEquipment(jefe, { scheduleId: IDS.schKm, vehicleIds: [IDS.truckBio] }))
    expect(resultado.data).toEqual({ added: 0, moved: 0, removed: 2 })
    expect(await assignments()).toMatchObject({ [IDS.truckBio]: IDS.schKm, [IDS.truckCho]: null, [IDS.truckAra]: null })
  })
})

describe("UI-PAU-2 · eliminar una pauta suelta a sus equipos: sólo quien administra todas sus faenas", () => {
  let pautas = 0
  /** Pauta nueva con esos equipos (la jefatura la crea y asigna). Cada prueba tiene la suya: `schKm` no se borra. */
  async function pautaCon(vehicleIds: string[]): Promise<string> {
    const jefe = await actorFor(IDS.jefe)
    pautas += 1
    const creada = expectOk(await createSchedule(jefe, { name: `Pauta de prueba ${pautas}`, unit: "km", intervals: [10_000], copyFromId: null }))
    expectOk(await assignEquipment(jefe, { scheduleId: creada.data.id, vehicleIds }))
    return creada.data.id
  }
  async function pautaEnBase(id: string) {
    const [row] = await testDb.select().from(schema.mantSchedules).where(eq(schema.mantSchedules.id, id))
    return row!
  }
  /** Auditoría de la pauta, su creación incluida: las pruebas comparan cuántas filas había antes y después. */
  async function auditoriaDe(id: string) {
    return testDb.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityType, "mant_schedule"), eq(schema.auditLog.entityId, id)))
  }

  it("el encargado de Biodiversa no elimina una pauta que también tiene equipos de Cholguán: se rechaza, queda intacta y sin auditoría", async () => {
    const id = await pautaCon([IDS.truckBio, IDS.truckCho])
    const antes = await assignments()
    const historialAntes = await historyCount()
    const auditasAntes = (await auditoriaDe(id)).length

    const rechazo = await deleteSchedule(await actorFor(IDS.supBio), id)
    // El mensaje no nombra faenas ajenas ni cuenta sus equipos.
    expect(rechazo).toEqual({
      ok: false,
      message: "No puedes eliminar esta pauta: tiene equipos de faenas que no administras. Quien administra todas las faenas puede eliminarla.",
    })
    expect((await pautaEnBase(id)).deletedAt).toBeNull()
    expect(await assignments()).toEqual(antes)
    expect(await historyCount()).toBe(historialAntes)
    expect(await auditoriaDe(id)).toHaveLength(auditasAntes)
  })

  it("el encargado sí elimina una pauta cuyos equipos son todos de su faena", async () => {
    const id = await pautaCon([IDS.truckBio])
    const resultado = expectOk(await deleteSchedule(await actorFor(IDS.supBio), id))
    expect(resultado.data).toEqual({ released: 1 })
    expect((await pautaEnBase(id)).deletedAt).not.toBeNull()
    expect(await assignments()).toMatchObject({ [IDS.truckBio]: null, [IDS.truckCho]: IDS.schKm, [IDS.truckAra]: IDS.schKm })
  })

  it("la jefatura global (alcance «all») sí elimina la pauta compartida: suelta a sus equipos de todas las faenas y queda auditado", async () => {
    const id = await pautaCon([IDS.truckBio, IDS.truckCho])
    const resultado = expectOk(await deleteSchedule(await actorFor(IDS.jefe), id))
    expect(resultado.data).toEqual({ released: 2 })
    expect((await pautaEnBase(id)).deletedAt).not.toBeNull()
    expect(await assignments()).toMatchObject({ [IDS.truckBio]: null, [IDS.truckCho]: null })
    expect((await auditoriaDe(id)).filter((row) => row.action === "delete")).toHaveLength(1)
  })
})
