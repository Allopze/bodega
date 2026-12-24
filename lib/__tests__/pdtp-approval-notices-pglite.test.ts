/**
 * PD-2 + PD-3 (A12): el programa PDTP dice por qué marca 0 y avisa al siguiente aprobador.
 *
 * - Al enviar a revisión se avisa a quien tiene el primer paso (`prevention:pdtp:approve`), sin quien lo envió; al aprobar
 *   ese paso, a quien tiene el siguiente (`prevention:pdtp:sign_legal`), sin quien acaba de firmar aunque también lo tenga
 *   (segregación `different_from_previous`). Al firmar el último paso ya no falta nadie: no hay aviso.
 * - La `dedupeKey` sigue el formato del cron de firmas pendientes y una repetición idempotente no duplica el aviso.
 * - `loadPdtpEmptyReason` nombra el paso pendiente real y quién lo hace, con los estados reales del programa.
 *
 * PGlite propio: mismo fixture del ciclo de vida (`pdtp-lifecycle-instrument-gate`).
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"
import { clearPublishedMipers, LEGAL_DECLARATION, seedPublishedMiper } from "@/lib/testing/pdtp-miper-fixture"
import { chileDateParts } from "@/lib/utils"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite es compatible en runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  sendBatchEmails: vi.fn().mockResolvedValue(undefined),
  getAppBaseUrl: () => "http://localhost",
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const { submitPdtpProgramForReview, approvePdtpProgramJdpr, signPdtpProgramLegal, rejectPdtpProgram } =
  await import("@/lib/services/pdtp/lifecycle")
const { loadPdtpEmptyReason } = await import("@/lib/services/pdtp/empty-reason")

const PROGRAM_YEAR = chileDateParts().year
const PROGRAM_ID = "pdtp-notice-v1"
const WS_ID = "ws-notice-1"
/** Quien envía a revisión: también tiene `approve` (prevencionista), pero no puede aprobar lo propio. */
const ELABORADOR = "user-notice-elaborador"
/** Primer aprobador. */
const JDPR = "user-notice-jdpr"
/** Segundo con `approve`: también recibe el primer aviso. */
const JDPR_2 = "user-notice-jdpr-2"
/** Representante legal. */
const LEGAL = "user-notice-legal"
/** Tiene `approve` y `sign_legal`: tras aprobar el paso técnico no puede firmar el legal. */
const AMBOS = "user-notice-ambos"

async function seedProgram() {
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.pdtpPrograms).values({
    id: PROGRAM_ID, version: 1, year: PROGRAM_YEAR, title: `PDTP ${PROGRAM_YEAR} avisos`,
    status: "draft", elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención",
    creationMode: "blank", complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
    appliesToAllWorksites: true, createdAt: now, updatedAt: now,
  })
}

async function seedActivity() {
  const now = new Date().toISOString()
  await inMemoryDb.insert(schema.pdtpActivities).values({
    id: `${PROGRAM_ID}-a-099`, programId: PROGRAM_ID, n: 99,
    activity: "Capacitar en el riesgo crítico del mapa", program: "Prevención PDTP",
    responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista",
    scheduleMode: "scheduled", scheduleClassificationStatus: "confirmed",
    mechanism: "enganche", sourceSheetRow: 1, createdAt: now, updatedAt: now,
  })
}

const avisosPara = (userId: string) =>
  inMemoryDb.select().from(schema.notifications).where(eq(schema.notifications.userId, userId))
/** El aviso sale en un microtask después del commit. */
const esperarAviso = (userId: string) => vi.waitFor(async () => { expect((await avisosPara(userId)).length).toBeGreaterThan(0) })
const pausa = () => new Promise((resolve) => setTimeout(resolve, 50))

beforeEach(async () => {
  await inMemoryDb.delete(schema.notifications)
  await inMemoryDb.delete(schema.pdtpFulfillmentEvents)
  await inMemoryDb.delete(schema.pdtpExecutions)
  await inMemoryDb.delete(schema.pdtpProgramWorksites)
  await inMemoryDb.delete(schema.pdtpApprovalDecisions)
  await inMemoryDb.delete(schema.pdtpApprovalSteps)
  await inMemoryDb.delete(schema.pdtpChangeLog)
  await inMemoryDb.delete(schema.pdtpActivities)
  await inMemoryDb.delete(schema.pdtpPrograms)
  await inMemoryDb.delete(schema.pdtpResponsibleCatalog)
  await inMemoryDb.delete(schema.userRoles)
  await inMemoryDb.delete(schema.rolePermissions)
  await inMemoryDb.delete(schema.permissions)
  await inMemoryDb.delete(schema.roles)
  await clearPublishedMipers(inMemoryDb)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.delete(schema.users)

  await inMemoryDb.insert(schema.users).values([
    { id: ELABORADOR, name: "Elena Elaboradora", email: "n-elab@example.test", hashedPassword: "x" },
    { id: JDPR, name: "Jorge Jefatura", email: "n-jdpr@example.test", hashedPassword: "x" },
    { id: JDPR_2, name: "Julia Jefatura", email: "n-jdpr2@example.test", hashedPassword: "x" },
    { id: LEGAL, name: "Lucía Legal", email: "n-legal@example.test", hashedPassword: "x" },
    { id: AMBOS, name: "Alberto Ambos", email: "n-ambos@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.worksites).values({ id: WS_ID, name: "Faena Avisos", code: "FA", isActive: true })
  await seedPublishedMiper(inMemoryDb, WS_ID)
  await inMemoryDb.insert(schema.pdtpResponsibleCatalog).values({
    slug: "prevencionista", displayName: "Prevencionista", roleName: "prevencionista_faena", kind: "rbac_role",
  })
  await inMemoryDb.insert(schema.roles).values([
    { id: "role-n-prev", name: "prevencionista_faena", label: "Prevencionista de faena" },
    { id: "role-n-aprueba", name: "aprobador_pdtp", label: "Aprobador PDTP" },
    { id: "role-n-legal", name: "firmante_legal", label: "Firmante legal" },
    { id: "role-n-envia", name: "elaborador_pdtp", label: "Elaborador PDTP" },
  ])
  await inMemoryDb.insert(schema.permissions).values([
    { id: "perm-n-exec", name: "prevention:pdtp:execute", module: "prevention" },
    { id: "perm-n-constancias", name: "prevention:constancias:execute", module: "prevention" },
    { id: "perm-n-approve", name: "prevention:pdtp:approve", module: "prevention" },
    { id: "perm-n-sign", name: "prevention:pdtp:sign_legal", module: "prevention" },
    { id: "perm-n-submit", name: "prevention:pdtp:submit_review", module: "prevention" },
  ])
  await inMemoryDb.insert(schema.rolePermissions).values([
    { roleId: "role-n-prev", permissionId: "perm-n-exec" },
    { roleId: "role-n-prev", permissionId: "perm-n-constancias" },
    { roleId: "role-n-aprueba", permissionId: "perm-n-approve" },
    { roleId: "role-n-legal", permissionId: "perm-n-sign" },
    { roleId: "role-n-envia", permissionId: "perm-n-submit" },
    { roleId: "role-n-envia", permissionId: "perm-n-approve" },
  ])
  await inMemoryDb.insert(schema.userRoles).values([
    { userId: ELABORADOR, roleId: "role-n-envia" },
    { userId: JDPR, roleId: "role-n-aprueba" },
    { userId: JDPR_2, roleId: "role-n-aprueba" },
    { userId: LEGAL, roleId: "role-n-legal" },
    { userId: AMBOS, roleId: "role-n-aprueba" },
    { userId: AMBOS, roleId: "role-n-legal" },
  ])
  await seedProgram()
  await seedActivity()
})

describe("PD-3: aviso al siguiente aprobador del programa", () => {
  it("al enviar a revisión avisa a quien tiene el primer paso, sin quien lo envió", async () => {
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await esperarAviso(JDPR)
    await esperarAviso(JDPR_2)
    await esperarAviso(AMBOS)

    const [aviso] = await avisosPara(JDPR)
    expect(aviso).toMatchObject({
      entityType: "pdtp_program",
      entityId: PROGRAM_ID,
      entityHref: `/prevencion/pdtp/${PROGRAM_ID}`,
      dedupeKey: `pdtp-firma-pendiente:pdtp_program:${PROGRAM_ID}:in_review:jdpr-v1`,
    })
    expect(aviso!.body).toContain("Revisión técnica JDPR")
    // Quien lo envió ya lo sabe (y la segregación `not_elaborator` le impide aprobarlo); el firmante legal espera su turno.
    expect(await avisosPara(ELABORADOR)).toHaveLength(0)
    expect(await avisosPara(LEGAL)).toHaveLength(0)
  })

  it("repetir el envío idempotente no duplica el aviso", async () => {
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await esperarAviso(JDPR)
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await pausa()
    expect(await avisosPara(JDPR)).toHaveLength(1)
  })

  it("al aprobar el paso técnico avisa al firmante legal, sin quien acaba de aprobar", async () => {
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await esperarAviso(JDPR)
    await approvePdtpProgramJdpr(PROGRAM_ID, AMBOS)
    await esperarAviso(LEGAL)

    const [aviso] = await avisosPara(LEGAL)
    expect(aviso).toMatchObject({ dedupeKey: `pdtp-firma-pendiente:pdtp_program:${PROGRAM_ID}:in_review:legal-v1` })
    expect(aviso!.body).toContain("Representante legal (Legal y RRHH)")
    // `different_from_previous`: quien aprobó el paso técnico tampoco puede firmar el legal, aunque tenga el permiso.
    await pausa()
    expect(await avisosPara(AMBOS)).toHaveLength(1) // sólo el aviso inicial del primer paso
  })

  it("la ficha y la decisión usan la misma regla: a quien no se le ofrece aprobar, el servidor tampoco lo deja", async () => {
    const { listPdtpApprovalProgress } = await import("@/lib/services/pdtp/approval-flow")
    const { segregationConflicts } = await import("@/lib/services/pdtp/approval-notify")
    const conflicts = async (code: string) => {
      const { program, steps } = await listPdtpApprovalProgress(PROGRAM_ID)
      return segregationConflicts(steps.find((step) => step.code === code)!, {
        program, steps, decisions: steps.flatMap((step) => step.decision ? [step.decision] : []),
      })
    }
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    const [propio] = await conflicts("jdpr")
    expect(propio).toMatchObject({ userId: ELABORADOR, ownReason: "Tú enviaste este programa a revisión, así que este paso lo aprueba otra persona." })
    await expect(approvePdtpProgramJdpr(PROGRAM_ID, ELABORADOR)).rejects.toThrow(propio!.reason)

    await approvePdtpProgramJdpr(PROGRAM_ID, AMBOS)
    const [previo] = await conflicts("legal")
    expect(previo).toMatchObject({ userId: AMBOS, ownReason: "Tú ya aprobaste el paso anterior, así que este paso lo aprueba otra persona." })
    await expect(signPdtpProgramLegal(PROGRAM_ID, AMBOS, LEGAL_DECLARATION)).rejects.toThrow(previo!.reason)
  })

  it("al firmar el último paso ya no avisa a nadie más", async () => {
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await approvePdtpProgramJdpr(PROGRAM_ID, JDPR)
    await esperarAviso(LEGAL)
    await inMemoryDb.delete(schema.notifications)

    await signPdtpProgramLegal(PROGRAM_ID, LEGAL, LEGAL_DECLARATION)
    await pausa()
    expect(await inMemoryDb.select().from(schema.notifications)).toHaveLength(0)
  })

  it("un rechazo no avisa a un aprobador", async () => {
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await esperarAviso(JDPR)
    await inMemoryDb.delete(schema.notifications)

    await rejectPdtpProgram(PROGRAM_ID, JDPR, "El programa no incluye el calendario del segundo semestre.")
    await pausa()
    expect(await inMemoryDb.select().from(schema.notifications)).toHaveLength(0)
  })
})

describe("PD-2: por qué el programa marca 0", () => {
  const programa = (status: string) => ({ id: PROGRAM_ID, status })

  it("borrador: pide enviarlo a revisión y nombra a quien puede", async () => {
    const reason = await loadPdtpEmptyReason({ year: PROGRAM_YEAR, program: programa("draft"), planned: 12, executed: 0, pendingExecutions: 0 })
    expect(reason).toMatchObject({ code: "draft", requiredPermission: "prevention:pdtp:submit_review" })
    expect(reason?.detail).toContain("Falta: enviarlo a revisión.")
    expect(reason?.detail).toContain("Elena Elaboradora")
  })

  it("en revisión: el paso pendiente sale del flujo del programa, con su permiso real", async () => {
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    const tecnico = await loadPdtpEmptyReason({ year: PROGRAM_YEAR, program: programa("in_review"), planned: 12, executed: 0, pendingExecutions: 0 })
    expect(tecnico).toMatchObject({ code: "in_review", requiredPermission: "prevention:pdtp:approve" })
    expect(tecnico?.detail).toContain("Falta: el paso «Revisión técnica JDPR».")
    expect(tecnico?.detail).toContain("Jorge Jefatura")
    // Quien envió el programa a revisión tiene `approve`, pero la segregación (`not_elaborator`) le impide
    // aprobarlo: no se nombra, igual que PD-3 no le avisa.
    expect(tecnico?.detail).not.toContain("Elena Elaboradora")

    await approvePdtpProgramJdpr(PROGRAM_ID, JDPR)
    const legal = await loadPdtpEmptyReason({ year: PROGRAM_YEAR, program: programa("in_review"), planned: 12, executed: 0, pendingExecutions: 0 })
    expect(legal).toMatchObject({ code: "in_review", requiredPermission: "prevention:pdtp:sign_legal" })
    expect(legal?.detail).toContain("Falta: el paso «Representante legal (Legal y RRHH)».")
    expect(legal?.detail).toContain("Lucía Legal")
    // `different_from_previous`: quien firmó el paso técnico no puede firmar el legal aunque tenga el permiso.
    expect(legal?.detail).not.toContain("Jorge Jefatura")
  })

  it("quien tiene el permiso pero la segregación le impide el paso no cuenta: si es el único, nadie puede", async () => {
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    // Elena (quien envió) queda como única titular de `approve`.
    await inMemoryDb.delete(schema.userRoles).where(eq(schema.userRoles.roleId, "role-n-aprueba"))
    const reason = await loadPdtpEmptyReason({ year: PROGRAM_YEAR, program: programa("in_review"), planned: 12, executed: 0, pendingExecutions: 0 })
    expect(reason?.detail).not.toContain("Elena Elaboradora")
    expect(reason?.detail).not.toContain("Lo puede hacer")
    expect(reason?.detail).toContain("Hoy nadie puede dar este paso")

    // Coherente con el aviso: el cron de PD-3 tampoco encuentra a quién avisar.
    await pausa()
    expect(await avisosPara(ELABORADOR)).toHaveLength(0)
  })

  it("si nadie tiene el permiso del paso lo dice", async () => {
    await submitPdtpProgramForReview(PROGRAM_ID, ELABORADOR)
    await inMemoryDb.delete(schema.userRoles).where(eq(schema.userRoles.roleId, "role-n-legal"))
    await approvePdtpProgramJdpr(PROGRAM_ID, JDPR)
    const legal = await loadPdtpEmptyReason({ year: PROGRAM_YEAR, program: programa("in_review"), planned: 12, executed: 0, pendingExecutions: 0 })
    expect(legal?.detail).toContain("Hoy nadie tiene el permiso")
  })

  it("activo con avance acreditado no explica nada", async () => {
    expect(await loadPdtpEmptyReason({ year: PROGRAM_YEAR, program: programa("active"), planned: 12, executed: 3, pendingExecutions: 0 })).toBeNull()
  })

  it("activo sin ejecuciones aprobadas pero con pendientes manda a aprobarlas", async () => {
    const reason = await loadPdtpEmptyReason({ year: PROGRAM_YEAR, program: programa("active"), planned: 12, executed: 0, pendingExecutions: 2, viewerPermissions: ["prevention:pdtp:approve"] })
    expect(reason).toMatchObject({ code: "pending_approval", href: "/prevencion/pdtp/aprobaciones", requiredPermission: "prevention:pdtp:approve" })
    expect(reason?.detail).toContain("2 ejecuciones esperan aprobación")
  })
})
