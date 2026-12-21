/**
 * WS3 de los ajustes de negocio: umbral de «Próxima» y días de aviso.
 *
 * Lo que se prueba, en el orden en que lo usa el negocio:
 *  1. `lib/settings/maintenance.ts` — el umbral se lee, se valida y se guarda con auditoría.
 *  2. `lib/settings/alerts.ts` — los tres días de aviso, con su rango (privacidad, tope 30).
 *  3. `loadFleet` — el estado de un equipo cambia con el umbral configurado, sin tocar la función pura.
 *  4. `equipment-life` — el seguro avisa con la ventana configurada (30 y 45 días).
 *  5. `deadline-reminders` — riesgo y privacidad respetan sus días; flota sigue con `fleet.document.warning_days`.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { nanoid } from "@/lib/id"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
// El servicio de licencias importa `can`; el barrido de prueba no tiene sesión.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({
  requirePermission: async () => ({ user: { id: ACTOR.userId, email: ACTOR.userEmail } }),
  can: (session: { user?: { permissions?: string[] } } | null, permission: string) =>
    session?.user?.permissions?.includes(permission) ?? false,
}))
// El correo no es lo que se prueba: interesa la notificación en base.
vi.mock("@/lib/email/smtp", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email/smtp")>()),
  sendEmail: vi.fn(async () => {}),
  sendBatchEmails: vi.fn(async () => {}),
}))

const {
  MANT_NEXT_THRESHOLD_DEFAULT_PCT, getMantNextThreshold, getMantNextThresholdPct, getMantSettings,
  parseMantNextThresholdPct, updateMantSettings,
} = await import("@/lib/settings/maintenance")
const { ALERTS_DEFAULTS, getAlertsSettings, getPrivacyRequestWarningDays, getRiskReviewWarningDays, updateAlertsSettings } = await import("@/lib/settings/alerts")
const { loadFleet } = await import("@/lib/services/mantencion/fleet")
const { insuranceState, loadEquipmentInsurance } = await import("@/lib/services/mantencion/equipment-life")
const { runDeadlineReminders } = await import("@/lib/services/deadline-reminders")
const { seedLookerBase, WS: LOOKER_WS, V } = await import("./mantencion-looker-fixtures")

const ACTOR = { userId: "u-ajustes", userEmail: "ajustes@chome.test" }
const WS = "ws-aj-alertas"
const PREVENCION = "u-aj-prevencion"
const PRIVACIDAD = "u-aj-privacidad"
const FLOTA = "u-aj-flota"
/** Mediodía UTC del 14-09-2026: en Chile también es 14. */
const NOW = new Date("2026-09-14T12:00:00.000Z")
const TODAY = todayInChile(NOW)
/** Un día fijo para `loadFleet`: su estado no depende del calendario, pero el taller sí. */
const FLEET_TODAY = "2026-12-20"

const inDays = (days: number) => addDaysToPlainDate(TODAY, days)

async function grant(userId: string, permissionName: string) {
  const [perm] = await testDb.select({ id: schema.permissions.id })
    .from(schema.permissions).where(eq(schema.permissions.name, permissionName))
  const id = perm?.id ?? nanoid()
  if (!perm) {
    await testDb.insert(schema.permissions).values({
      id, name: permissionName, module: permissionName.split(":")[0]!, description: permissionName,
    })
  }
  await testDb.insert(schema.userPermissions).values({ userId, permissionId: id }).onConflictDoNothing()
}

const settingRows = async (key: string) =>
  testDb.select().from(schema.systemSettings).where(eq(schema.systemSettings.key, key))
const auditRows = async (entityType: string) =>
  testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, entityType))
const notifications = async () => testDb.select().from(schema.notifications)

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  // Tablero Looker: la flota sembrada que usa `loadFleet` (pauta publicada, preventivas e hitos).
  await seedLookerBase(testDb, "2026-12-20T10:00:00.000Z")
  await testDb.insert(schema.users).values([
    { id: ACTOR.userId, name: "Ajustes", email: ACTOR.userEmail, hashedPassword: "x", isActive: true },
    { id: PREVENCION, name: "Prevención", email: "prev-aj@chome.test", hashedPassword: "x", isActive: true },
    { id: PRIVACIDAD, name: "Privacidad", email: "priv-aj@chome.test", hashedPassword: "x", isActive: true },
    { id: FLOTA, name: "Flota", email: "flota-aj@chome.test", hashedPassword: "x", isActive: true },
  ])
  await testDb.insert(schema.worksites).values({ id: WS, name: "Faena Ajustes", code: "AJ", isActive: true })
  await testDb.insert(schema.worksiteUsers).values([
    { userId: PREVENCION, worksiteId: WS },
    { userId: FLOTA, worksiteId: WS },
  ])
  await grant(PREVENCION, "prevention:risk:edit")
  await grant(PRIVACIDAD, "prevention:privacy:manage_requests")
  await grant(FLOTA, "flota:manage_documents")

  // Lectura que pone al equipo de la pauta a 3.000 km de su próxima (30 % del intervalo base de 10.000):
  // dentro del umbral de 40 %, fuera del de 15 %. Es lo que hace visible el ajuste.
  await testDb.insert(schema.mantRecords).values({
    id: "aj-lectura", folio: "MC-AJ-1", kind: "C", vehicleId: V.rec,
    equipmentSnapshot: { code: "KA-R", plate: "REC-01", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Faena Looker", unit: "km" },
    worksiteId: LOOKER_WS, reading: 157_000, unit: "km", workDate: "2026-12-18",
    registeredBy: ACTOR.userId, executorKind: "yo", executorUserId: ACTOR.userId, executorName: "Mecánico de prueba",
    signedAt: "2026-12-18T15:00:00Z", receivedAt: "2026-12-18T15:00:00Z", status: "vigente", review: "pendiente",
  })
  // Seguro del mismo equipo: vence en 40 días. Con 30 días de aviso está vigente; con 45, por vencer.
  await testDb.update(schema.fuelVehicles)
    .set({ insurancePolicyNumber: "POL-AJ-1", insuranceExpiresAt: addDaysToPlainDate(todayInChile(), 40) })
    .where(eq(schema.fuelVehicles.id, V.rec))
})

beforeEach(async () => {
  await testDb.delete(schema.notifications)
  await testDb.delete(schema.preventionRiskReviewTriggers)
  await testDb.delete(schema.preventionPrivacyRequests)
  await testDb.delete(schema.workers)
  await testDb.delete(schema.auditLog)
  await testDb.delete(schema.systemSettings)
})

describe("Parámetros de negocio · Operación", () => {
  function form() {
    const data = new FormData()
    data.set("original.deliveryBackdatingDays", "90")
    data.set("original.nextThresholdPct", "15")
    data.set("original.purchasingClpTolerance", "1")
    data.set("original.repuestosQuotationThresholdClp", "200000")
    data.set("deliveryBackdatingDays", "7")
    data.set("nextThresholdPct", "20")
    data.set("purchasingClpTolerance", "3")
    data.set("repuestosQuotationThresholdClp", "750.000")
    return data
  }

  it("guarda las cuatro reglas y las auditorías de los tres servicios", async () => {
    const { saveOperationAction } = await import("@/app/(app)/admin/parametros/operation-actions")
    const { getOperationalSettings } = await import("@/lib/services/system-settings")
    const { getWarehouseBackdatingDays } = await import("@/lib/settings/warehouse")
    expect(await saveOperationAction({ ok: false }, form())).toMatchObject({ ok: true })
    expect(await getWarehouseBackdatingDays()).toBe(7)
    expect(await getMantNextThresholdPct()).toBe(20)
    expect(await getOperationalSettings()).toMatchObject({ purchasingClpTolerance: 3, repuestosQuotationThresholdClp: 750000 })
    for (const entity of ["warehouse_settings", "mantencion_settings", "operational_settings"]) {
      expect(await auditRows(entity)).toHaveLength(1)
    }
  })

  it("dos editores conservan cambios independientes y deben confirmar los conflictos contra el valor vigente", async () => {
    const { saveOperationAction } = await import("@/app/(app)/admin/parametros/operation-actions")
    const { getOperationalSettings } = await import("@/lib/services/system-settings")
    const { getWarehouseBackdatingDays } = await import("@/lib/settings/warehouse")
    const save = (data: FormData) => saveOperationAction({ ok: false }, data)
    expect((await save(form())).ok).toBe(true)
    function editor() {
      const data = form()
      for (const [key, value] of Array.from(data.entries())) {
        if (!key.startsWith("original.")) data.set(`original.${key}`, String(value).replaceAll(".", ""))
      }
      return data
    }
    const first = editor()
    first.set("deliveryBackdatingDays", "8")
    expect((await save(first)).ok).toBe(true)
    const second = editor()
    second.set("purchasingClpTolerance", "4")
    expect((await save(second)).ok).toBe(true)
    expect(await getWarehouseBackdatingDays()).toBe(8)
    expect((await getOperationalSettings()).purchasingClpTolerance).toBe(4)
    second.set("deliveryBackdatingDays", "9")
    second.set("nextThresholdPct", "25")
    expect(await save(second)).toMatchObject({ ok: false, data: { conflicts: { deliveryBackdatingDays: 8 } } })
    expect(await getMantNextThresholdPct()).toBe(20)
    second.set("confirm.deliveryBackdatingDays", "6")
    expect((await save(second)).ok).toBe(false)
    second.set("confirm.deliveryBackdatingDays", "8")
    expect((await save(second)).ok).toBe(true)
    expect(await getWarehouseBackdatingDays()).toBe(9)
    expect(await getMantNextThresholdPct()).toBe(25)
  })

  it("si falla el último servicio revierte también Bodega, Mantención y sus auditorías", async () => {
    const { saveOperationAction } = await import("@/app/(app)/admin/parametros/operation-actions")
    await pg.exec("ALTER TABLE system_settings ADD CONSTRAINT test_reject_purchase CHECK (key <> 'ops.repuestos.quotation_threshold_clp')")
    try {
      const result = await saveOperationAction({ ok: false }, form())
      expect(result.ok).toBe(false)
      expect(result.message).toMatch(/Vuelve a intentarlo/)
      expect(result.message).not.toContain("test_reject_purchase")
      expect(await testDb.select().from(schema.systemSettings)).toHaveLength(0)
      expect(await testDb.select().from(schema.auditLog)).toHaveLength(0)
    } finally {
      await pg.exec("ALTER TABLE system_settings DROP CONSTRAINT test_reject_purchase")
    }
  })
})

describe("ajuste mant.next_threshold_pct", () => {
  it("sin fila guardada devuelve el 15 % del contrato, en porcentaje y en fracción", async () => {
    expect(MANT_NEXT_THRESHOLD_DEFAULT_PCT).toBe(15)
    expect(await getMantNextThresholdPct()).toBe(15)
    expect(await getMantNextThreshold()).toBe(0.15)
    expect(await getMantSettings()).toEqual({ nextThresholdPct: 15 })
  })

  it("un valor corrupto o fuera de rango no rompe la lectura: se acota al rango del contrato", async () => {
    await testDb.insert(schema.systemSettings).values({ key: "mant.next_threshold_pct", value: "no-es-un-numero" })
    expect(await getMantNextThresholdPct()).toBe(15)
    await testDb.update(schema.systemSettings).set({ value: "900" }).where(eq(schema.systemSettings.key, "mant.next_threshold_pct"))
    expect(await getMantNextThresholdPct()).toBe(50)
    await testDb.update(schema.systemSettings).set({ value: "0" }).where(eq(schema.systemSettings.key, "mant.next_threshold_pct"))
    expect(await getMantNextThresholdPct()).toBe(1)
  })

  it("guardar deja el valor y una fila de auditoría con el antes y el después", async () => {
    await updateMantSettings({ nextThresholdPct: 40 }, ACTOR)
    expect(await getMantNextThresholdPct()).toBe(40)
    expect((await settingRows("mant.next_threshold_pct"))[0]?.value).toBe("40")

    const [audit] = await auditRows("mantencion_settings")
    expect(audit).toMatchObject({ action: "update", userId: ACTOR.userId })
    expect(JSON.parse(audit!.newState!)).toEqual({ "mant.next_threshold_pct": "40" })
    expect(JSON.parse(audit!.oldState!)).toEqual({ "mant.next_threshold_pct": null })

    await updateMantSettings({ nextThresholdPct: "20" }, ACTOR)
    const audits = await auditRows("mantencion_settings")
    expect(audits).toHaveLength(2)
    expect(JSON.parse(audits[1]!.oldState!)).toEqual({ "mant.next_threshold_pct": "40" })
  })

  it("valida el rango antes de escribir y acepta la coma decimal de un formulario", () => {
    expect(parseMantNextThresholdPct("12,5")).toBe(12.5)
    expect(() => parseMantNextThresholdPct("0")).toThrow(/entre 1 y 50/)
    expect(() => parseMantNextThresholdPct("51")).toThrow(/entre 1 y 50/)
    expect(() => parseMantNextThresholdPct("")).toThrow(/Falta/)
  })

  it("el mismo guardado dos veces no duplica la auditoría (no cambió nada)", async () => {
    await updateMantSettings({ nextThresholdPct: 30 }, ACTOR)
    await updateMantSettings({ nextThresholdPct: 30 }, ACTOR)
    expect(await auditRows("mantencion_settings")).toHaveLength(1)
  })
})

describe("ajustes alerts.*", () => {
  it("sin filas guardadas devuelve los 30 días de cada aviso", async () => {
    expect(await getAlertsSettings()).toEqual(ALERTS_DEFAULTS)
    expect(ALERTS_DEFAULTS).toEqual({
      maintenanceDocumentWarningDays: 30,
      riskReviewWarningDays: 30,
      privacyRequestWarningDays: 30,
    })
  })

  it("la privacidad no acepta más de 30 días: avisar de un plazo ya vencido no es una alerta", async () => {
    await expect(updateAlertsSettings({ privacyRequestWarningDays: 31 }, ACTOR)).rejects.toThrow(/entre 1 y 30/)
    await updateAlertsSettings({ privacyRequestWarningDays: 30 }, ACTOR)
    expect(await getPrivacyRequestWarningDays()).toBe(30)
  })

  it("rechaza un valor no entero o fuera de rango de los otros dos avisos", async () => {
    await expect(updateAlertsSettings({ riskReviewWarningDays: 0 }, ACTOR)).rejects.toThrow(/entre 1 y 365/)
    await expect(updateAlertsSettings({ maintenanceDocumentWarningDays: "2,5" }, ACTOR)).rejects.toThrow(/entero/)
  })

  it("guarda los tres en una sola fila de auditoría y los devuelve", async () => {
    const saved = await updateAlertsSettings({
      maintenanceDocumentWarningDays: 45,
      riskReviewWarningDays: 10,
      privacyRequestWarningDays: 7,
    }, ACTOR)
    expect(saved).toEqual({ maintenanceDocumentWarningDays: 45, riskReviewWarningDays: 10, privacyRequestWarningDays: 7 })
    expect(await getRiskReviewWarningDays()).toBe(10)
    const audits = await auditRows("alerts_settings")
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0]!.newState!)).toEqual({
      "alerts.maintenance_document_warning_days": "45",
      "alerts.risk_review_warning_days": "10",
      "alerts.privacy_request_warning_days": "7",
    })
  })

  it("un campo ausente no se toca", async () => {
    await updateAlertsSettings({ riskReviewWarningDays: 12 }, ACTOR)
    await updateAlertsSettings({ privacyRequestWarningDays: 9 }, ACTOR)
    expect(await getAlertsSettings()).toEqual({
      maintenanceDocumentWarningDays: 30,
      riskReviewWarningDays: 12,
      privacyRequestWarningDays: 9,
    })
  })
})

describe("el estado del equipo usa el umbral configurado", () => {
  const stateOf = async () => {
    const fleet = await loadFleet({ scope: [LOOKER_WS], today: FLEET_TODAY })
    const row = fleet.find((item) => item.vehicleId === V.rec)
    if (!row) throw new Error("El equipo de la pauta no volvió de loadFleet")
    return row
  }

  it("con el 15 % por defecto el equipo está al día: le faltan 3.000 km de una base de 10.000", async () => {
    const row = await stateOf()
    expect(row.status).toMatchObject({ state: "al_dia", remaining: 3_000, nextReading: 160_000 })
  })

  it("con el umbral en 40 % el mismo equipo pasa a «Próxima»; con 15 % vuelve a «Al día»", async () => {
    await updateMantSettings({ nextThresholdPct: 40 }, ACTOR)
    expect((await stateOf()).status.state).toBe("proxima")

    await updateMantSettings({ nextThresholdPct: 15 }, ACTOR)
    expect((await stateOf()).status.state).toBe("al_dia")

    await updateMantSettings({ nextThresholdPct: 31 }, ACTOR)
    expect((await stateOf()).status.state).toBe("proxima")
  })
})

describe("equipment-life: el seguro avisa con los días configurados", () => {
  it("con 30 días, un seguro que vence en 40 está vigente; con 45, por vencer", async () => {
    const insurance = await loadEquipmentInsurance(V.rec)
    expect(insurance).toMatchObject({ policyNumber: "POL-AJ-1", state: "vigente", days: 40 })

    await updateAlertsSettings({ maintenanceDocumentWarningDays: 45 }, ACTOR)
    expect(await loadEquipmentInsurance(V.rec)).toMatchObject({ state: "por_vencer", days: 40 })
  })

  it("la función pura recibe la ventana y no lee la base", () => {
    const expiresAt = addDaysToPlainDate(todayInChile(), 40)
    expect(insuranceState(expiresAt, todayInChile(), 30).state).toBe("vigente")
    expect(insuranceState(expiresAt, todayInChile(), 45).state).toBe("por_vencer")
    // Un vencimiento pasado es «vencido» con cualquier ventana.
    expect(insuranceState(addDaysToPlainDate(todayInChile(), -1), todayInChile(), 45).state).toBe("vencido")
  })
})

describe("deadline-reminders: riesgo y privacidad con ventanas configuradas", () => {
  async function seedRiskReview(dueInDays: number) {
    await testDb.insert(schema.preventionRiskReviewTriggers).values({
      id: nanoid(), idempotencyKey: nanoid(), worksiteId: WS, triggerType: "annual",
      sourceType: "matrix", sourceId: nanoid(), description: "Revisión anual de la MIPER",
      status: "pending", dueAt: inDays(dueInDays),
    })
  }

  async function seedPrivacyRequest(dueInDays: number) {
    const workerId = nanoid()
    await testDb.insert(schema.workers).values({
      id: workerId, firstName: "Ana", lastName: "Soto", worksiteId: WS, isActive: true,
    })
    await testDb.insert(schema.preventionPrivacyRequests).values({
      id: nanoid(), subjectWorkerId: workerId, rightType: "access", status: "recibida",
      requestScope: "Copia de su ficha", receivedAt: NOW.toISOString(),
      dueAt: `${inDays(dueInDays)}T12:00:00.000Z`, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(),
    })
  }

  it("con los 30 días por defecto avisa de una revisión a 15 días y de una solicitud a 20", async () => {
    await seedRiskReview(15)
    await seedPrivacyRequest(20)
    const result = await runDeadlineReminders(NOW)
    expect(result.riskReviews).toBe(1)
    expect(result.privacyRequests).toBe(1)
    expect((await notifications()).map((aviso) => aviso.type).sort())
      .toEqual(["privacy_request_due_soon", "risk_review_due_soon"])
  })

  it("bajar la ventana de riesgos a 10 días deja de avisar de una revisión a 15", async () => {
    await updateAlertsSettings({ riskReviewWarningDays: 10 }, ACTOR)
    await seedRiskReview(15)
    expect((await runDeadlineReminders(NOW)).riskReviews).toBe(0)
    expect(await notifications()).toEqual([])
  })

  it("subir la ventana de privacidad a 25 avisa de una solicitud a 20 que antes no aparecía", async () => {
    await updateAlertsSettings({ privacyRequestWarningDays: 10 }, ACTOR)
    await seedPrivacyRequest(20)
    expect((await runDeadlineReminders(NOW)).privacyRequests).toBe(0)

    await updateAlertsSettings({ privacyRequestWarningDays: 25 }, ACTOR)
    expect((await runDeadlineReminders(NOW)).privacyRequests).toBe(1)
    expect((await notifications())[0]?.type).toBe("privacy_request_due_soon")
  })

  it("la flota sigue con su propia ventana (fleet.document.warning_days), no con la del seguro de mantención", async () => {
    const vehicleId = nanoid()
    await testDb.insert(schema.fuelVehicles).values({
      id: vehicleId, plate: `AJ-${nanoid(5).toUpperCase()}`, code: "KA-AJ", type: "Camión",
      equipmentTypeId: "fet-looker", worksiteId: WS, isActive: true,
    })
    await testDb.insert(schema.fleetVehicleDocuments).values({
      id: nanoid(), vehicleId, documentType: "Revisión técnica", fileName: "rt.pdf", filePath: "storage/rt.pdf",
      uploadedBy: FLOTA, expiresAt: inDays(40), status: "current",
    })
    // Mover el aviso del seguro de mantención no toca la ventana de la flota: su documento a 40 días
    // sigue fuera con los 30 días de flota.
    await updateAlertsSettings({ maintenanceDocumentWarningDays: 365 }, ACTOR)
    expect((await runDeadlineReminders(NOW)).fleetDocuments).toBe(0)
    // …y entra cuando se mueve SU clave.
    await testDb.insert(schema.systemSettings).values({ key: "fleet.document.warning_days", value: "45" })
    expect((await runDeadlineReminders(NOW)).fleetDocuments).toBe(1)
    expect((await notifications())[0]?.type).toBe("fleet_document_due_soon")
  })
})
