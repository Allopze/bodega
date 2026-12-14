/**
 * PV-5 (F84): los avisos del PPA al moverse llegan a quien tiene el paso siguiente, de punta a punta con la base y
 * los permisos reales: al declarar los controles, a quien verifica (no a quien declaró); al autorizar el reinicio, a
 * quien declaró y a quien cierra (no a quien autorizó). Con `dedupeKey` por versión: repetir el paso no duplica.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import { nanoid } from "@/lib/id"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite es compatible en ejecución
testGlobal.__db = inMemoryDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const WS = "ws-ppa-aviso"
const OTHER_WS = "ws-ppa-aviso-2"
const DECLARA = "u-declara"
const JEFA = "u-jefa"
const CIERRA = "u-cierra"
const AJENO = "u-ajeno"

const REVIEWER = { userId: DECLARA, worksiteIds: [WS], permissions: ["ppa:correct", "prevention:capa:complete"] }
const VERIFIER = {
  userId: JEFA, worksiteIds: [WS],
  permissions: ["ppa:verify", "ppa:authorize_restart", "ppa:close", "prevention:capa:verify", "prevention:capa:manage"],
}

beforeAll(async () => {
  await inMemoryDb.insert(schema.worksites).values([
    { id: WS, name: "Faena avisos", code: "AV1", isActive: true },
    { id: OTHER_WS, name: "Otra faena", code: "AV2", isActive: true },
  ])
  await inMemoryDb.insert(schema.users).values([DECLARA, JEFA, CIERRA, AJENO].map((id) => ({
    id, name: id, email: `${id}@aviso.test`, hashedPassword: "x", isActive: true,
  })))
  await inMemoryDb.insert(schema.permissions).values([
    { id: "p-ppa-verify", name: "ppa:verify", module: "ppa" },
    { id: "p-ppa-close", name: "ppa:close", module: "ppa" },
  ])
  await inMemoryDb.insert(schema.roles).values([
    { id: "rol-verifica", name: "ppa_verificador", label: "Verifica PPA", isGlobal: false },
    { id: "rol-cierra", name: "ppa_cierre", label: "Cierra PPA", isGlobal: false },
  ])
  await inMemoryDb.insert(schema.rolePermissions).values([
    { roleId: "rol-verifica", permissionId: "p-ppa-verify" },
    { roleId: "rol-cierra", permissionId: "p-ppa-close" },
  ])
  await inMemoryDb.insert(schema.userRoles).values([
    { userId: JEFA, roleId: "rol-verifica" },
    { userId: JEFA, roleId: "rol-cierra" },
    { userId: CIERRA, roleId: "rol-cierra" },
    // De otra faena: tiene el permiso, pero no es dueño de ésta.
    { userId: AJENO, roleId: "rol-verifica" },
  ])
  await inMemoryDb.insert(schema.worksiteUsers).values([
    { userId: JEFA, worksiteId: WS }, { userId: CIERRA, worksiteId: WS }, { userId: DECLARA, worksiteId: WS },
    { userId: AJENO, worksiteId: OTHER_WS },
  ])
})

async function ppaEnCorreccion() {
  const id = `ppa-${nanoid()}`
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.ppaSubmissions).values({
    id, worksiteId: WS, workerId: null, workerName: "Juan Pérez", workerRut: "11.111.111-1", workerCompany: "Chome",
    manualIdentificacion: true, tipoTrabajo: "trabajo_altura", esCritica: true, answersJson: {}, resultado: "detenido",
    triggeredReasons: ["sin_arnes"], estado: "detenido", publicToken: `tok-${id}`, version: 1, createdAt: now, updatedAt: now,
  })
  const { reviewPpa } = await import("@/lib/services/ppa-module/reportes")
  await reviewPpa({
    ppaId: id, fuiAlLugar: true, decision: "correccion",
    accionCorrectiva: "Instalar línea de vida y verificar arnés antes de continuar.",
    responsibleRole: "prevencionista_faena", responsible: "Ana Soto", dueDate: "2026-08-01", priority: "media",
  }, DECLARA, [WS])
  const [capa] = await inMemoryDb.select().from(schema.preventionCapaActions).where(eq(schema.preventionCapaActions.sourceId, id))
  await inMemoryDb.insert(schema.preventionCapaEvidence).values({
    id: `cev-${nanoid()}`, actionId: capa!.id, kind: "document", reference: "evidencia.pdf", uploadedByUserId: DECLARA,
    createdAt: now,
  })
  return { id, capaId: capa!.id }
}

const noticesOf = async (ppaId: string, type: string) =>
  inMemoryDb.select().from(schema.notifications).where(eq(schema.notifications.entityId, ppaId))
    .then((rows) => rows.filter((row) => row.type === type))

describe("avisos del PPA (PV-5)", () => {
  it("declarar los controles avisa a quien verifica en la faena, no a quien declaró ni a otra faena", async () => {
    const { id } = await ppaEnCorreccion()
    const { declarePpaCorrection } = await import("@/lib/services/ppa-module/reportes")
    const declared = await declarePpaCorrection({
      ppaId: id, expectedPpaVersion: 2, expectedCapaVersion: 1,
      declaration: "Se instaló línea de vida y se verificó el arnés del ejecutor",
    }, REVIEWER)

    await vi.waitFor(async () => expect(await noticesOf(id, "ppa_pending_review")).toHaveLength(1))
    const [notice] = await noticesOf(id, "ppa_pending_review")
    expect(notice).toMatchObject({
      userId: JEFA, entityHref: `/prevencion/ppa/${id}`, dedupeKey: `ppa-pending-review:${id}:v${declared.version}`,
    })
  })

  it("autorizar el reinicio avisa a quien declaró y a quien cierra, no a quien autorizó", async () => {
    const { id, capaId } = await ppaEnCorreccion()
    const { declarePpaCorrection, verifyPpaCorrection, authorizePpaRestart } = await import("@/lib/services/ppa-module/reportes")
    await declarePpaCorrection({
      ppaId: id, expectedPpaVersion: 2, expectedCapaVersion: 1,
      declaration: "Se instaló línea de vida y se verificó el arnés del ejecutor",
    }, REVIEWER)
    const [capaAfterDeclare] = await inMemoryDb.select().from(schema.preventionCapaActions).where(eq(schema.preventionCapaActions.id, capaId))
    await verifyPpaCorrection({
      ppaId: id, expectedPpaVersion: 3, expectedCapaVersion: capaAfterDeclare!.version,
      accepted: true, comment: "Control verificado en terreno.", effectivenessStatus: "effective",
      effectivenessAssessment: "Línea de vida instalada y probada.",
    }, VERIFIER)
    const authorized = await authorizePpaRestart({ ppaId: id, expectedPpaVersion: 4, comment: "Reinicio autorizado" }, VERIFIER)

    await vi.waitFor(async () => expect(await noticesOf(id, "ppa_authorized")).toHaveLength(2))
    const notices = await noticesOf(id, "ppa_authorized")
    expect(notices.map((row) => row.userId).sort()).toEqual([CIERRA, DECLARA].sort())
    expect(notices.every((row) => row.dedupeKey === `ppa-authorized:${id}:v${authorized.version}`)).toBe(true)
    // Quien autorizó (la jefa) no se avisa a sí misma.
    expect(notices.some((row) => row.userId === JEFA)).toBe(false)
  })
})
