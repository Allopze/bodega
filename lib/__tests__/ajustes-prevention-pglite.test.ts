/**
 * Ajustes de negocio · WS4 Prevención: plazos de la CAPA y día de escalamiento.
 *
 * Qué protege esta suite:
 *
 *  - `getCapaTargets()` / `getCapaEscalationDays()` devuelven el default
 *    histórico (3/7/15/30 y 3) cuando nadie configuró nada, y el valor guardado
 *    cuando sí, con una sola fila de auditoría por guardado.
 *  - `createFindingCapa` persiste `targetDate` con el plazo configurado vigente.
 *  - Cambiar el ajuste NO reescribe la fecha de una CAPA ya creada (histórico
 *    intacto): la acción existente conserva su fecha y sólo las nuevas toman el
 *    valor nuevo.
 *  - `runPreventionCapaReminders` escala al día configurado (0, 3, 7) y no antes.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq, like } from "drizzle-orm"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import type { WorksiteScope } from "@/lib/auth/scope"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { nanoid } from "@/lib/id"
import { addDays } from "@/lib/prevention/inspections"
import { SETTING_KEYS } from "@/lib/settings/keys"
import { todayInChile } from "@/lib/utils"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
// AR-1: el responsable de estas pruebas puede cumplir la CAPA (los permisos reales no se siembran aquí).
vi.mock("@/lib/services/notification-targeting", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notification-targeting")>()),
  getUserIdsWithPermissionsForWorksite: async () => ["user-prev-owner"],
}))
// El correo no participa de ninguna aserción: sin esto la suite intentaría
// hablar con el proveedor por cada notificación.
vi.mock("@/lib/email/smtp", () => ({
  sendEmail: vi.fn(async () => ({ sent: false as const, reason: "sin correo en prueba" })),
  sendBatchEmails: vi.fn(async () => ({ sent: false as const, reason: "sin correo en prueba" })),
  getAppBaseUrl: () => "https://plataforma.test",
}))

const settings = await import("@/lib/settings/prevention")
const inspections = await import("@/lib/services/prevention-inspections")
const reminders = await import("@/lib/services/prevention-capa-reminders")

const WS = "ws-ajustes-prevencion"
const ADMIN = "user-prev-admin"
const OWNER = "user-prev-owner"
const CHIEF = "user-prev-chief"
const MANAGER = "user-prev-manager"

const ACTOR = { userId: ADMIN, userEmail: "admin@prev.cl" }
const ACCESS = {
  userId: ADMIN,
  scope: { mode: "all", ids: [] } as WorksiteScope,
  permissions: ["prevention:inspections:execute", "prevention:inspections:view"],
}

const NOW = () => new Date().toISOString()

async function clearSettings() {
  await testDb.delete(schema.systemSettings).where(like(schema.systemSettings.key, "prevention.capa.%"))
}

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

  await testDb.insert(schema.worksites).values({ id: WS, name: "Faena Prevención", code: "PRV", isActive: true })
  await testDb.insert(schema.users).values([ADMIN, OWNER, CHIEF, MANAGER].map((id) => ({
    id, name: id, email: `${id}@prev.cl`, hashedPassword: "x", isActive: true,
  })))
  // Tres roles globales, uno por permiso: así el escalamiento va exactamente a
  // quien puede cerrar y no se confunde con quien administra o verifica.
  await testDb.insert(schema.permissions).values([
    { id: "p-capa-manage", name: "prevention:capa:manage", module: "prevention" },
    { id: "p-capa-verify", name: "prevention:capa:verify", module: "prevention" },
    { id: "p-capa-close", name: "prevention:capa:close", module: "prevention" },
  ])
  await testDb.insert(schema.roles).values([
    { id: "rol-capa-manage", name: "capa_manager", label: "Gestor CAPA", isGlobal: true },
    { id: "rol-capa-verify", name: "capa_verifier", label: "Verificador CAPA", isGlobal: true },
    { id: "rol-capa-close", name: "capa_closer", label: "Cierra CAPA", isGlobal: true },
  ])
  await testDb.insert(schema.rolePermissions).values([
    { roleId: "rol-capa-manage", permissionId: "p-capa-manage" },
    { roleId: "rol-capa-verify", permissionId: "p-capa-verify" },
    { roleId: "rol-capa-close", permissionId: "p-capa-close" },
  ])
  await testDb.insert(schema.userRoles).values([
    { userId: MANAGER, roleId: "rol-capa-manage" },
    { userId: CHIEF, roleId: "rol-capa-close" },
  ])
})

beforeEach(async () => {
  await testDb.delete(schema.notifications)
  await testDb.delete(schema.preventionCapaActions)
  await testDb.delete(schema.preventionInspectionFindings)
  await testDb.delete(schema.preventionInspectionRuns)
  await testDb.delete(schema.preventionInspectionTemplates)
  await testDb.delete(schema.auditLog).where(eq(schema.auditLog.entityType, settings.PREVENTION_SETTINGS_ENTITY_TYPE))
  await clearSettings()
})

describe("lectura de los plazos CAPA", () => {
  it("sin configurar devuelve el default histórico 3/7/15/30 y escalamiento a los 3 días", async () => {
    await expect(settings.getCapaTargets()).resolves.toEqual({ critical: 3, high: 7, medium: 15, low: 30 })
    await expect(settings.getCapaEscalationDays()).resolves.toBe(3)
  })

  it("guarda los plazos custom y los deja auditados en una sola fila", async () => {
    await settings.updateCapaTargets({ critical: 1, high: 5, medium: 10, low: 45 }, ACTOR)

    await expect(settings.getCapaTargets()).resolves.toEqual({ critical: 1, high: 5, medium: 10, low: 45 })

    const audits = await testDb.select().from(schema.auditLog)
      .where(eq(schema.auditLog.entityType, settings.PREVENTION_SETTINGS_ENTITY_TYPE))
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0]!.newState!)).toEqual({
      [SETTING_KEYS.preventionCapaTargetDaysCritical]: "1",
      [SETTING_KEYS.preventionCapaTargetDaysHigh]: "5",
      [SETTING_KEYS.preventionCapaTargetDaysMedium]: "10",
      [SETTING_KEYS.preventionCapaTargetDaysLow]: "45",
    })
  })

  it("un guardado parcial conserva los plazos que no se enviaron", async () => {
    await settings.updateCapaTargets({ critical: 2, high: 6, medium: 11, low: 31 }, ACTOR)
    await settings.updateCapaTargets({ low: 60 }, ACTOR)

    await expect(settings.getCapaTargets()).resolves.toEqual({ critical: 2, high: 6, medium: 11, low: 60 })
  })

  it("rechaza un plazo fuera de rango o con decimales en vez de guardarlo", async () => {
    await expect(settings.updateCapaTargets({ critical: 0 }, ACTOR)).rejects.toThrow(/entre 1 y 365/)
    await expect(settings.updateCapaTargets({ high: 400 }, ACTOR)).rejects.toThrow(/entre 1 y 365/)
    await expect(settings.updateCapaTargets({ medium: 2.5 }, ACTOR)).rejects.toThrow(/entero/)
    // Nada de eso llegó a la base: sigue el default.
    await expect(settings.getCapaTargets()).resolves.toEqual({ critical: 3, high: 7, medium: 15, low: 30 })
  })

  it("el escalamiento acepta 0 (escala apenas vence) y rechaza más de 90", async () => {
    await expect(settings.updateCapaEscalationDays(0, ACTOR)).resolves.toBe(0)
    await expect(settings.getCapaEscalationDays()).resolves.toBe(0)
    await expect(settings.updateCapaEscalationDays(91, ACTOR)).rejects.toThrow(/entre 0 y 90/)
    await expect(settings.getCapaEscalationDays()).resolves.toBe(0)
  })
})

/* ── Consumidor: derivar un hallazgo a CAPA ──────────────────────────────── */

async function seedFinding(criticality: "low" | "medium" | "high" | "critical") {
  const templateId = nanoid()
  await testDb.insert(schema.preventionInspectionTemplates).values({
    id: templateId, code: `PLT-${nanoid(5)}`, versionLabel: "v1", name: "Extintores",
    kind: "inspection", definitionSnapshot: {}, contentHash: "a".repeat(64),
    status: "draft", authorUserId: ADMIN,
  })
  const runId = nanoid()
  await testDb.insert(schema.preventionInspectionRuns).values({
    id: runId, code: `INS-${nanoid(5)}`, templateId, worksiteId: WS,
    status: "completed", createdByUserId: ADMIN, executedByUserId: ADMIN, executedAt: NOW(),
  })
  const findingId = nanoid()
  await testDb.insert(schema.preventionInspectionFindings).values({
    id: findingId, runId, description: "Extintor sin sello de seguridad",
    criticality, status: "open",
  })
  return { runId, findingId }
}

async function derive(findingId: string) {
  return inspections.createFindingCapa({
    findingId,
    actionDescription: "Reponer el sello y registrar la revisión del extintor",
    responsibleUserId: OWNER,
  }, ACCESS)
}

async function targetDateOf(capaId: string) {
  const [row] = await testDb.select({ targetDate: schema.preventionCapaActions.targetDate })
    .from(schema.preventionCapaActions)
    .where(eq(schema.preventionCapaActions.id, capaId))
  return row?.targetDate
}

describe("una CAPA nueva nace con el plazo configurado", () => {
  it("usa el plazo de su criticidad, no el default", async () => {
    await settings.updateCapaTargets({ critical: 2, high: 12, medium: 20, low: 40 }, ACTOR)
    const { findingId } = await seedFinding("high")

    const result = await derive(findingId)

    expect(await targetDateOf(result.capaId)).toBe(addDays(todayInChile(), 12))
  })

  it("sin configurar sigue naciendo con el plazo histórico", async () => {
    const { findingId } = await seedFinding("critical")

    const result = await derive(findingId)

    expect(await targetDateOf(result.capaId)).toBe(addDays(todayInChile(), 3))
  })
})

describe("el histórico no se recalcula", () => {
  it("cambiar el plazo no reescribe la fecha de una CAPA ya creada", async () => {
    await settings.updateCapaTargets({ high: 5 }, ACTOR)
    const existente = await seedFinding("high")
    const creada = await derive(existente.findingId)
    const fechaOriginal = addDays(todayInChile(), 5)
    expect(await targetDateOf(creada.capaId)).toBe(fechaOriginal)

    // El ajuste sube a 30 días: la acción que ya tenía fecha comprometida no se
    // mueve — su responsable ya fue informado de esa meta.
    await settings.updateCapaTargets({ high: 30 }, ACTOR)

    expect(await targetDateOf(creada.capaId)).toBe(fechaOriginal)

    // Y una CAPA nueva sí toma el valor vigente.
    const nueva = await seedFinding("high")
    const creadaDespues = await derive(nueva.findingId)
    expect(await targetDateOf(creadaDespues.capaId)).toBe(addDays(todayInChile(), 30))
  })
})

/* ── Consumidor: recordatorio diario ─────────────────────────────────────── */

/**
 * Corre el job con un único CAPA de prioridad baja vencida hace `overdueDays`
 * y dice si la jefatura (quien puede cerrar) recibió el escalamiento.
 *
 * Prioridad baja a propósito: alta y crítica escalan siempre, y entonces el
 * umbral configurado no se podría observar.
 */
async function escalates(escalationDays: number, overdueDays: number): Promise<boolean> {
  await testDb.delete(schema.notifications)
  await testDb.delete(schema.preventionCapaActions)
  await settings.updateCapaEscalationDays(escalationDays, ACTOR)

  const id = nanoid()
  const targetDate = addDays(todayInChile(), -overdueDays)
  const now = NOW()
  await testDb.insert(schema.preventionCapaActions).values({
    id, code: `CAPA-${nanoid(6)}`, sourceType: "manual", sourceId: "prueba",
    worksiteId: WS, finding: "Guardián de seguridad sin cablear",
    actionDescription: "Cablear el guardián y verificar su detención",
    responsibleUserId: OWNER, priority: "low", targetDate, status: "in_progress",
    createdByUserId: ADMIN, createdAt: now, updatedAt: now,
  })

  await reminders.runPreventionCapaReminders()

  const rows = await testDb.select().from(schema.notifications)
  return rows.some((row) => row.userId === CHIEF && row.dedupeKey === `capa-overdue:${id}:${targetDate}:escalation`)
}

describe("escalamiento al día configurado", () => {
  it("con 0 escala apenas la acción vence", async () => {
    await expect(escalates(0, 1)).resolves.toBe(true)
  })

  it("con 3 no escala a los 2 días de atraso y sí a los 4", async () => {
    await expect(escalates(3, 2)).resolves.toBe(false)
    await expect(escalates(3, 4)).resolves.toBe(true)
  })

  it("con 7 no escala a los 5 días de atraso y sí a los 8", async () => {
    await expect(escalates(7, 5)).resolves.toBe(false)
    await expect(escalates(7, 8)).resolves.toBe(true)
  })
})
