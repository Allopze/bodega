import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import ExcelJS from "exceljs"
import { eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { daysAgo, IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

/**
 * Hoja de vida del equipo (§12, corrección del mockup) contra Postgres de
 * verdad: el historial respeta el alcance de lectura —un supervisor no ve los
 * registros de otra faena del mismo equipo—, las anuladas se ven marcadas pero
 * no suman en los totales, el seguro sale de lo que la flota ya guarda y el
 * libro de Excel trae sus hojas con las fechas como fecha real.
 */

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

const { getUserRbacById } = await import("@/lib/auth/rbac")
const { recordVisibility, recordVisibilitySql, viewerFromSession } = await import("@/lib/services/mantencion/access")
const { loadEquipmentInsurance, loadEquipmentWorkOrders, loadLifeRows, loadLifeTotals, insuranceState, INSURANCE_WARNING_DAYS } = await import("@/lib/services/mantencion/equipment-life")
const { loadEquipmentOpenOrders, loadEquipmentSystemWorks } = await import("@/lib/services/mantencion/equipment-open-orders")
const { expiryState } = await import("@/lib/expiry")
const { exportEquipmentHistory } = await import("@/lib/services/mantencion/export-equipment-history")
const { HISTORY_EXPORT_HEADERS } = await import("@/lib/services/mantencion/export-history")

async function sessionOf(userId: string): Promise<Session> {
  const rbac = await getUserRbacById(userId, true)
  if (!rbac) throw new Error(`Sin RBAC para ${userId}`)
  return {
    expires: new Date(Date.now() + 3_600_000).toISOString(),
    user: { id: rbac.id, name: rbac.name, email: rbac.email, permissions: rbac.permissions, worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal, roles: rbac.roles },
  } as unknown as Session
}
async function visibilityOf(userId: string) {
  return recordVisibilitySql(recordVisibility(viewerFromSession(await sessionOf(userId))))
}
async function lifeAs(userId: string, vehicleId: string = IDS.truckBio) {
  const visibility = await visibilityOf(userId)
  const [{ rows }, totals] = await Promise.all([loadLifeRows(vehicleId, visibility), loadLifeTotals(vehicleId, visibility)])
  return { rows, totals, folios: rows.map((row) => row.folio).sort() }
}

interface Seed {
  id: string; folio: string; kind: "P" | "C"; worksiteId: string; worksiteName: string
  registeredBy: string; executorUserId: string; executorName: string; executorKind?: "yo" | "otro_mecanico"
  reading: number; workDate: string; voided?: boolean
}
async function insertRecord(seed: Seed) {
  const now = new Date().toISOString()
  const preventive = seed.kind === "P"
  await testDb.insert(schema.mantRecords).values({
    id: seed.id, folio: seed.folio, kind: seed.kind, vehicleId: IDS.truckBio,
    equipmentSnapshot: { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: seed.worksiteName, unit: "km" },
    worksiteId: seed.worksiteId, reading: seed.reading, unit: "km", workDate: seed.workDate,
    registeredBy: seed.registeredBy, executorKind: seed.executorKind ?? "yo", executorUserId: seed.executorUserId, executorName: seed.executorName,
    signedAt: now, receivedAt: now, status: seed.voided ? "anulado" : "vigente",
    ...(preventive ? { scheduleVersion: 1, scheduleNameSnapshot: "Camiones y tractos", intervalValue: 10_000, suggestedIntervalValue: 10_000, notes: "Sin novedad" } : {}),
  })
  if (seed.voided) {
    await testDb.insert(schema.mantRecordVoids).values({ id: `void-${seed.id}`, recordId: seed.id, reason: "Registrado por error", userId: IDS.jefe })
  }
}

beforeAll(async () => {
  await migratePGlite(pg, "db/migrations")
  await seedMantFixtures(testDb)
  const bio = { worksiteId: IDS.wsBio, worksiteName: "Biodiversa" }

  // A · preventiva vigente de Biodiversa.
  await insertRecord({ id: "l-a", folio: "MP-BIO-0101", kind: "P", ...bio, registeredBy: IDS.mecBio, executorUserId: IDS.mecBio, executorName: "Javier Roa", reading: 10_000, workDate: daysAgo(20) })
  await testDb.insert(schema.mantRecordItems).values({ id: "l-it-1", recordId: "l-a", itemKey: "k1", groupName: "Motor", itemName: "Revisión aceite motor", sortOrder: 0, value: "R" })
  // B · correctiva vigente, registrada por otro mecánico en nombre de Javier; estuvo 5 días en taller.
  await insertRecord({ id: "l-b", folio: "MC-BIO-0101", kind: "C", ...bio, registeredBy: IDS.mecBio2, executorUserId: IDS.mecBio, executorName: "Javier Roa", executorKind: "otro_mecanico", reading: 10_200, workDate: daysAgo(8) })
  await testDb.insert(schema.mantRecordCorrectives).values({ recordId: "l-b", workTypes: ["Mecánico"], oils: [], description: "Cambio de bomba de agua", noParts: false, hours: 3, inWorkshop: true, workshopEntryDate: daysAgo(8), workshopReason: "Falla de la bomba de agua" })
  await testDb.insert(schema.mantRecordParts).values({ id: "l-part-1", recordId: "l-b", quantity: 2, description: "Bomba de agua" })
  await testDb.insert(schema.mantWorkshopUpdates).values({ id: "l-wu-1", recordId: "l-b", kind: "salio", exitDate: daysAgo(3), userId: IDS.mecBio, createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString() })
  // C · correctiva ANULADA con 10 h: se ve marcada pero no suma.
  await insertRecord({ id: "l-c", folio: "MC-BIO-0102", kind: "C", ...bio, registeredBy: IDS.mecBio2, executorUserId: IDS.mecBio2, executorName: "Deivis González", reading: 10_250, workDate: daysAgo(6), voided: true })
  await testDb.insert(schema.mantRecordCorrectives).values({ recordId: "l-c", workTypes: ["Soldadura"], oils: [], description: "Soldadura de soporte", noParts: true, hours: 10, inWorkshop: false })
  // D · preventiva del MISMO equipo hecha en otra faena (Cholguán): el supervisor de Biodiversa no la ve.
  await insertRecord({ id: "l-d", folio: "MP-CHO-0101", kind: "P", worksiteId: IDS.wsCho, worksiteName: "Cholguán", registeredBy: IDS.mecCho, executorUserId: IDS.mecCho, executorName: "Pedro Cholguán", reading: 10_300, workDate: daysAgo(4) })

  // Seguro: póliza y vencimiento en la ficha de flota + tres documentos (vigente, anterior, anulado).
  await testDb.update(schema.fuelVehicles)
    .set({ insurancePolicyNumber: "POL-998877", insuranceExpiresAt: daysAgo(-10) })
    .where(eq(schema.fuelVehicles.id, IDS.truckBio))
  const doc = { vehicleId: IDS.truckBio, documentType: "Seguro", filePath: "x", uploadedBy: IDS.jefe }
  await testDb.insert(schema.fleetVehicleDocuments).values([
    { ...doc, id: "d-now", fileName: "poliza-2026.pdf", expiresAt: daysAgo(-10), status: "current" },
    { ...doc, id: "d-old", fileName: "poliza-2025.pdf", expiresAt: daysAgo(300), status: "replaced" },
    { ...doc, id: "d-void", fileName: "poliza-error.pdf", expiresAt: daysAgo(-5), status: "voided", voidedAt: new Date().toISOString(), voidedBy: IDS.jefe, voidReason: "Subida al vehículo equivocado" },
    { ...doc, id: "d-soap", fileName: "soap.pdf", documentType: "SOAP", expiresAt: daysAgo(-100), status: "current" },
  ])
})

describe("hoja de vida: alcance de lectura", () => {
  it("jefatura ve las cuatro mantenciones, la anulada incluida", async () => {
    const { rows, folios } = await lifeAs(IDS.jefe)
    expect(folios).toEqual(["MC-BIO-0101", "MC-BIO-0102", "MP-BIO-0101", "MP-CHO-0101"])
    // De la más reciente a la más antigua por fecha de trabajo.
    expect(rows.map((row) => row.folio)).toEqual(["MP-CHO-0101", "MC-BIO-0102", "MC-BIO-0101", "MP-BIO-0101"])
  })

  // REG-23 (2026-11-22): la hoja de vida sigue al equipo. KA-135 está HOY en Biodiversa, así que su
  // supervisor ve también la preventiva que se le hizo en Cholguán. El caso inverso (un equipo de
  // otra faena que no se movió) está en mantencion-hoja-vida-sigue-equipo-pglite.test.ts.
  it("un supervisor de Biodiversa ve el registro de otra faena porque el equipo está hoy en la suya", async () => {
    const { folios } = await lifeAs(IDS.supBio)
    expect(folios).toEqual(["MC-BIO-0101", "MC-BIO-0102", "MP-BIO-0101", "MP-CHO-0101"])
  })

  it("un mecánico sólo ve lo que registró o ejecutó", async () => {
    // Javier registró A y ejecutó B (lo registró Deivis); no tiene nada de C ni de D.
    expect((await lifeAs(IDS.mecBio)).folios).toEqual(["MC-BIO-0101", "MP-BIO-0101"])
  })

  it("quien no tiene permiso de lectura no ve nada", async () => {
    const { rows, totals } = await lifeAs(IDS.plain)
    expect(rows).toEqual([])
    expect(totals).toMatchObject({ active: 0, voided: 0 })
  })

  it("el límite avisa si hay más sin un segundo conteo", async () => {
    const page = await loadLifeRows(IDS.truckBio, await visibilityOf(IDS.jefe), { limit: 3 })
    expect(page.rows).toHaveLength(3)
    expect(page.hasMore).toBe(true)
  })
})

describe("hoja de vida: anuladas marcadas, totales sólo vigentes", () => {
  it("la anulada se ve con su estado y motivo, y no suma horas ni cuenta como mantención", async () => {
    const { rows, totals } = await lifeAs(IDS.jefe)
    const voided = rows.find((row) => row.folio === "MC-BIO-0102")
    expect(voided).toMatchObject({ status: "anulado", voidReason: "Registrado por error", voidedByName: "Alexis Morales", hours: 10 })
    // A, B y D vigentes; la correctiva anulada (10 h) queda fuera de todo.
    expect(totals).toEqual({ active: 3, activeCorrective: 1, activePreventive: 2, activeHours: 3, voided: 1 })
  })

  it("una correctiva anulada que quedó marcada «en taller» no sigue en taller ni acumula días", async () => {
    await testDb.update(schema.mantRecordCorrectives)
      .set({ inWorkshop: true, workshopEntryDate: daysAgo(9), workshopReason: "Falla del radiador" })
      .where(eq(schema.mantRecordCorrectives.recordId, "l-c"))
    try {
      const { rows } = await lifeAs(IDS.jefe)
      expect(rows.find((row) => row.folio === "MC-BIO-0102")).toMatchObject({ status: "anulado", inWorkshop: false, daysInWorkshop: null, workshopExitDate: null })
    } finally {
      await testDb.update(schema.mantRecordCorrectives)
        .set({ inWorkshop: false, workshopEntryDate: null, workshopReason: null })
        .where(eq(schema.mantRecordCorrectives.recordId, "l-c"))
    }
  })

  it("los totales del supervisor se calculan sobre lo que ve (incluida la historia de otra faena)", async () => {
    const { totals } = await lifeAs(IDS.supBio)
    expect(totals).toEqual({ active: 3, activeCorrective: 1, activePreventive: 2, activeHours: 3, voided: 1 })
  })

  it("la correctiva cuenta los días en taller y la autoría respeta la regla 10", async () => {
    const { rows } = await lifeAs(IDS.jefe)
    const corrective = rows.find((row) => row.folio === "MC-BIO-0101")
    expect(corrective).toMatchObject({
      kind: "C", hours: 3, inWorkshop: true, daysInWorkshop: 5, registeredByName: "Deivis González", executorName: "Javier Roa", executorKind: "otro_mecanico",
    })
    expect(rows.find((row) => row.folio === "MP-BIO-0101")).toMatchObject({ kind: "P", intervalValue: 10_000, hours: null, daysInWorkshop: null })
  })
})

describe("antecedentes de seguro", () => {
  it("toma póliza y vencimiento de la flota y lista los documentos de seguro (sin anulados ni otros tipos)", async () => {
    const insurance = await loadEquipmentInsurance(IDS.truckBio)
    expect(insurance).toMatchObject({ policyNumber: "POL-998877", expiresAt: daysAgo(-10), state: "por_vencer", days: 10, hasData: true })
    expect(insurance.documents.map((doc) => [doc.id, doc.current])).toEqual([["d-now", true], ["d-old", false]])
  })

  it("un equipo sin nada en la flota sale vacío", async () => {
    expect(await loadEquipmentInsurance(IDS.truckCho)).toMatchObject({ policyNumber: null, expiresAt: null, state: "sin_fecha", documents: [], hasData: false })
  })

  it("el estado se dice por días: vigente, por vencer, vence hoy y vencido", () => {
    expect(insuranceState("2026-12-31", "2026-10-29")).toMatchObject({ state: "vigente" })
    expect(insuranceState("2026-11-10", "2026-10-29")).toEqual({ state: "por_vencer", days: 12 })
    expect(insuranceState("2026-10-29", "2026-10-29")).toEqual({ state: "por_vencer", days: 0 })
    expect(insuranceState("2026-10-26", "2026-10-29")).toEqual({ state: "vencido", days: -3 })
    expect(insuranceState(null, "2026-10-29")).toEqual({ state: "sin_fecha", days: null })
  })

  // Una sola lógica de vencimiento para flota, licencias y mantención (`lib/expiry.ts`): el seguro no puede
  // volver a contar los días por su cuenta. La ventana de 30 días sigue siendo la de siempre.
  it("el estado del seguro es el de `expiryState` con la ventana de aviso de mantención", () => {
    for (const expiresAt of [null, "2026-09-01", "2026-10-28", "2026-10-29", "2026-10-30", "2026-11-28", "2026-11-29", "2027-10-29"]) {
      const { state, days } = expiryState(expiresAt, "2026-10-29", INSURANCE_WARNING_DAYS)
      expect(insuranceState(expiresAt, "2026-10-29")).toEqual({ state, days })
    }
    expect(INSURANCE_WARNING_DAYS).toBe(30)
    // El borde de la ventana: 30 días todavía es «por vencer», 31 ya es vigente.
    expect(insuranceState("2026-11-28", "2026-10-29").state).toBe("por_vencer")
    expect(insuranceState("2026-11-29", "2026-10-29").state).toBe("vigente")
  })
})

describe("libro de Excel del historial", () => {
  async function workbookOf(userId: string, vehicleId: string = IDS.truckBio) {
    const outcome = await exportEquipmentHistory(await sessionOf(userId), vehicleId)
    if (!outcome.ok) return { outcome, workbook: null }
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(outcome.data.base64, "base64") as never)
    return { outcome, workbook }
  }

  it("abre con el Historial de la ficha y sigue con Registros firmados, Ítems de preventivas, Repuestos y Metadatos", async () => {
    const { outcome, workbook } = await workbookOf(IDS.jefe)
    expect(outcome.ok).toBe(true)
    expect(outcome.ok && outcome.data.filename).toMatch(/^historial-KA-135-\d{4}-\d{2}-\d{2}\.xlsx$/)
    expect(workbook!.worksheets.map((sheet) => sheet.name)).toEqual(["Historial", "Registros firmados", "Ítems de preventivas", "Repuestos", "Metadatos"])
    // «Historial» = la tarjeta «Historial de mantenciones» de la ficha: mismas columnas que el Historial de
    // mantenciones y sin la anulada (encabezado + las tres vigentes).
    const work = workbook!.getWorksheet("Historial")!
    expect((work.getRow(1).values as unknown[]).slice(1)).toEqual([...HISTORY_EXPORT_HEADERS])
    expect(work.rowCount).toBe(4)
    expect(Array.from({ length: 3 }, (_, i) => work.getRow(i + 2).getCell(4).value)).toEqual(["Registro firmado", "Registro firmado", "Registro firmado"])
  })

  it("«Registros firmados» trae el detalle de lo firmado, con fechas reales y la anulada marcada", async () => {
    const { workbook } = await workbookOf(IDS.jefe)
    const sheet = workbook!.getWorksheet("Registros firmados")!
    expect(sheet.rowCount).toBe(5)
    expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 1 })
    expect(sheet.autoFilter).toBeTruthy()
    const headers = (sheet.getRow(1).values as unknown[]).slice(1)
    const column = (name: string) => headers.indexOf(name) + 1
    for (const name of ["Fecha del trabajo", "Firmado el", "Recibido en la plataforma"]) {
      const cell = sheet.getRow(2).getCell(column(name))
      expect(cell.value).toBeInstanceOf(Date)
      expect(cell.type).toBe(ExcelJS.ValueType.Date)
    }
    expect(sheet.getRow(2).getCell(column("Fecha del trabajo")).numFmt).toBe("dd-mm-yyyy")
    const byFolio = new Map(Array.from({ length: 4 }, (_, i) => sheet.getRow(i + 2)).map((row) => [row.getCell(column("Folio")).value, row]))
    const voided = byFolio.get("MC-BIO-0102")!
    expect(voided.getCell(column("Estado")).value).toBe("Anulado")
    expect(voided.getCell(column("Motivo de anulación")).value).toBe("Registrado por error")
    expect(voided.getCell(column("Anulado el")).value).toBeInstanceOf(Date)
    const corrective = byFolio.get("MC-BIO-0101")!
    expect(corrective.getCell(column("Detalle de autoría")).value).toBe("Registrado por Deivis González en nombre de Javier Roa")
    expect(corrective.getCell(column("Horas")).value).toBe(3)
    expect(corrective.getCell(column("Días en taller")).value).toBe(5)
    expect(corrective.getCell(column("Lectura anterior")).value).toBe(10_000)
    expect(workbook!.getWorksheet("Ítems de preventivas")!.rowCount).toBe(2)
    expect(workbook!.getWorksheet("Repuestos")!.rowCount).toBe(2)
  })

  // Regresión (2026-11-26): un equipo con años de formularios y nada firmado en la app respondía «Este equipo
  // todavía no tiene mantenciones que puedas exportar» bajo una tarjeta que los mostraba.
  it("un equipo sólo con formularios exporta su Historial, sin hojas de firmados vacías", async () => {
    await testDb.insert(schema.mantHistoricalRecords).values({
      sourceKey: "f".repeat(64), fingerprint: "huella-mq01", sourceFile: "consolidado.xlsx", sourceSheet: "MANTENCIONES", sourceRow: 7,
      submittedAt: "2025-08-15T10:00:00", worksiteText: "BIODIVERSA", worksiteId: IDS.wsBio, equipmentText: "MQ-01", vehicleId: IDS.machineBio,
      equipmentMatch: "linked", orderText: "", kindText: "CORRECTIVA", readingText: "13939", description: "MONTAR Y TENSAR ORUGA",
      entryDate: "2025-08-15", hoursText: "", fields: [], importedBy: IDS.jefe,
    })
    const { outcome, workbook } = await workbookOf(IDS.jefe, IDS.machineBio)
    expect(outcome.ok).toBe(true)
    expect(workbook!.worksheets.map((sheet) => sheet.name)).toEqual(["Historial", "Metadatos"])
    const row = workbook!.getWorksheet("Historial")!.getRow(2)
    const headers = [...HISTORY_EXPORT_HEADERS] as string[]
    expect(row.getCell(headers.indexOf("Origen") + 1).value).toBe("Formulario")
    expect(row.getCell(headers.indexOf("Trabajo") + 1).value).toBe("MONTAR Y TENSAR ORUGA")
    // La lectura del formulario sale con la unidad del equipo (UI-HIS-1, P1f): «13.939 h», no el número crudo.
    expect(row.getCell(headers.indexOf("Lectura") + 1).value).toBe("13.939 h")
  })

  it("un supervisor sólo exporta lo que ve, y no puede exportar un equipo de otra faena", async () => {
    const { workbook } = await workbookOf(IDS.supBio)
    // Encabezado + las cuatro mantenciones del equipo, la de Cholguán incluida (la historia sigue al equipo).
    expect(workbook!.getWorksheet("Registros firmados")!.rowCount).toBe(5)
    expect(workbook!.getWorksheet("Historial")!.rowCount).toBe(4)
    const foreign = await workbookOf(IDS.supBio, IDS.truckCho)
    expect(foreign.outcome).toMatchObject({ ok: false })
  })

  it("deja una fila de auditoría por exportación", async () => {
    const rows = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "mant_equipment"))
    const exports = rows.filter((row) => row.action === "export" && row.entityId === IDS.truckBio)
    expect(exports.length).toBeGreaterThanOrEqual(2)
    expect(exports[0]).toMatchObject({ entityCode: "KA-135", userId: IDS.jefe })
  })
})

describe("Resumen de la ficha del vehículo: OT abiertas", () => {
  const snapshot = { code: "KA-135", plate: "ABCD-12", noPlate: false, type: "Camión", brand: "Volvo", model: "FH", year: 2020, worksite: "Biodiversa", unit: "km" }
  const order = (id: string, status: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
    id, folio: `OT-BIO-${id}`, vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, equipmentSnapshot: snapshot,
    repair: true, repairDescription: "Falla de frenos", requestDate: daysAgo(10), requestedByUserId: IDS.jefe, requesterName: "Alexis Morales",
    status, createdAt, ...extra,
  })

  beforeAll(async () => {
    await testDb.insert(schema.mantWorkOrders).values([
      // La anulada es la más reciente: si contara, sería «la más reciente».
      order("0002", "anulada", "2026-10-25T12:00:00.000Z", { voidedAt: "2026-10-26T12:00:00.000Z", voidedByUserId: IDS.jefe, voidReason: "Pedida por error" }),
      order("0003", "solicitada", "2026-10-10T12:00:00.000Z"),
      order("0004", "asignada", "2026-10-20T12:00:00.000Z", { assignedToUserId: IDS.mecBio, assignedByUserId: IDS.jefe, assignedAt: "2026-10-20T13:00:00.000Z" }),
    ] as never)
  })

  const ordersAs = async (userId: string) => loadEquipmentOpenOrders(IDS.truckBio, viewerFromSession(await sessionOf(userId)))
  const set = (id: string, values: Record<string, unknown>) => testDb.update(schema.mantWorkOrders).set(values as never).where(eq(schema.mantWorkOrders.id, id))

  it("trae sólo las abiertas (una anulada no cuenta), de la más antigua a la más nueva", async () => {
    const orders = await ordersAs(IDS.jefe)
    expect(orders!.map((item) => item.folio)).toEqual(["OT-BIO-0003", "OT-BIO-0004"])
    expect(orders![0]).toMatchObject({ problem: "Falla de frenos", systems: [], canKeepWorking: null, mechanicName: null, inWorkshopSince: null, estimatedDelivery: null })
  })

  it("la que deja el equipo detenido va primero, con sus partes en el orden del catálogo", async () => {
    await set("0004", { canKeepWorking: false, affectedSystems: ["frenos", "motor"] })
    await set("0003", { canKeepWorking: true, affectedSystems: ["electrico"] })
    const orders = await ordersAs(IDS.jefe)
    expect(orders!.map((item) => [item.folio, item.systems, item.canKeepWorking])).toEqual([
      ["OT-BIO-0004", ["motor", "frenos"], false],
      ["OT-BIO-0003", ["electrico"], true],
    ])
  })

  it("en taller dice desde qué día y la entrega estimada; fuera de taller, no", async () => {
    await set("0004", { status: "en_ejecucion", workshopKind: "interno", workshopEntryAt: "2026-10-21T02:30:00.000Z", startedAt: "2026-10-21T02:30:00.000Z", estimatedDeliveryDate: "2026-10-30" })
    // 02:30 UTC del 21 es todavía el 20 en Chile.
    expect((await ordersAs(IDS.jefe))!.find((item) => item.id === "0004")).toMatchObject({ inWorkshopSince: "2026-10-20", estimatedDelivery: "2026-10-30" })
    await set("0004", { status: "trabajo_terminado", workshopExitAt: "2026-10-29T15:00:00.000Z", finishedAt: "2026-10-29T15:00:00.000Z" })
    expect((await ordersAs(IDS.jefe))!.find((item) => item.id === "0004")).toMatchObject({ inWorkshopSince: null, estimatedDelivery: null })
    await set("0004", { status: "asignada", workshopKind: null, workshopEntryAt: null, startedAt: null, workshopExitAt: null, finishedAt: null, estimatedDeliveryDate: null })
  })

  it("una mantención sin falla escrita dice lo que se pidió hacer", async () => {
    await testDb.insert(schema.mantWorkOrders).values(order("0005", "solicitada", "2026-10-21T12:00:00.000Z", { repair: false, maintenance: true, repairDescription: null }) as never)
    await testDb.insert(schema.mantWorkOrderItems).values([
      { id: "i-2", workOrderId: "0005", kind: "mantencion", description: "Engrase general", sortOrder: 1, createdByUserId: IDS.jefe },
      { id: "i-1", workOrderId: "0005", kind: "mantencion", description: "Cambio de aceite", sortOrder: 0, createdByUserId: IDS.jefe },
    ] as never)
    expect((await ordersAs(IDS.jefe))!.find((item) => item.id === "0005")).toMatchObject({ repair: false, problem: "Cambio de aceite · Engrase general" })
    await testDb.delete(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.id, "0005"))
  })

  it("los trabajos por parte son los cerrados que dicen en cuál fueron", async () => {
    const closed = {
      assignedToUserId: IDS.mecBio, workshopKind: "interno", workshopEntryAt: "2026-09-02T12:00:00.000Z", startedAt: "2026-09-02T12:00:00.000Z", estimatedDeliveryDate: "2026-09-03",
      workshopExitAt: "2026-09-03T12:00:00.000Z", finishedAt: "2026-09-03T12:00:00.000Z", receivedAt: "2026-09-04T12:00:00.000Z", receivedByUserId: IDS.jefe, receiverName: "Ana", receivedRecordedAt: "2026-09-04T12:00:00.000Z",
      faenaReceivedAt: "2026-09-04T12:00:00.000Z", faenaReceivedByUserId: IDS.jefe, faenaReceiverName: "Ana", closedAt: "2026-09-04T12:00:00.000Z",
    }
    await testDb.insert(schema.mantWorkOrders).values([
      order("0006", "cerrada", "2026-09-01T12:00:00.000Z", { ...closed, affectedSystems: ["frenos"], workPerformed: "Cambio de balatas", entryOdometer: 401300 }),
      order("0007", "cerrada", "2026-09-01T12:00:00.000Z", { ...closed, workPerformed: "Sin parte" }),
    ] as never)
    const works = await loadEquipmentSystemWorks(IDS.truckBio, viewerFromSession(await sessionOf(IDS.jefe)), "km")
    expect(works).toEqual([{ id: "0006", folio: "OT-BIO-0006", description: "Cambio de balatas", date: "2026-09-03", reading: 401300, systems: ["frenos"] }])
    expect(await loadEquipmentSystemWorks(IDS.truckBio, viewerFromSession(await sessionOf(IDS.adminCho)), "km")).toEqual([])
    // Tope por parte: muchos trabajos de frenos no esconden el único de motor, aunque sea más antiguo.
    await testDb.insert(schema.mantWorkOrders).values([
      ...[1, 2, 3, 4].map((n) => order(`f-${n}`, "cerrada", `2026-09-0${n + 1}T12:00:00.000Z`, { ...closed, affectedSystems: ["frenos"], workPerformed: `Frenos ${n}`, workshopExitAt: `2026-09-1${n}T12:00:00.000Z`, finishedAt: `2026-09-1${n}T12:00:00.000Z` })),
      order("m-1", "cerrada", "2026-08-01T12:00:00.000Z", { ...closed, affectedSystems: ["motor"], workPerformed: "Motor", workshopEntryAt: "2026-08-02T12:00:00.000Z", workshopExitAt: "2026-08-03T12:00:00.000Z" }),
    ] as never)
    expect((await loadEquipmentSystemWorks(IDS.truckBio, viewerFromSession(await sessionOf(IDS.jefe)), "km")).map((work) => work.description)).toEqual(["Frenos 4", "Frenos 3", "Frenos 2", "Motor"])
    await testDb.delete(schema.mantWorkOrders).where(eq(schema.mantWorkOrders.status, "cerrada"))
  })

  it("respeta el alcance de OT: la administración de contrato de otra faena no las ve", async () => {
    expect(await ordersAs(IDS.adminBio)).toHaveLength(2)
    expect(await ordersAs(IDS.adminCho)).toEqual([])
  })

  it("sin permiso de OT no dice «sin órdenes abiertas»: no las menciona", async () => {
    expect(await ordersAs(IDS.plain)).toBeNull()
  })

  it("la tarjeta de OT de la ficha trae qué se hizo (o la falla pedida) y las horas hombre (SIM-FIC-1)", async () => {
    await testDb.update(schema.mantWorkOrders).set({ workPerformed: "  Cambio de pastillas  ", laborHours: "3.5" } as never).where(eq(schema.mantWorkOrders.id, "0004"))
    const result = await loadEquipmentWorkOrders(IDS.truckBio, viewerFromSession(await sessionOf(IDS.jefe)))
    const byFolio = new Map(result!.rows.map((row) => [row.folio, row]))
    expect(byFolio.get("OT-BIO-0004")).toMatchObject({ description: "Cambio de pastillas", laborHours: 3.5 })
    // Sin trabajo escrito, la falla pedida; sin horas en la OT ni registro vigente, nada.
    expect(byFolio.get("OT-BIO-0003")).toMatchObject({ description: "Falla de frenos", laborHours: null })
  })
})
