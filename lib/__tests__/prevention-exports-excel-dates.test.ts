/**
 * Las exportaciones de Prevención escriben fechas como celdas de fecha con la hora de pared de
 * Chile (`excelDateTime`/`excelPlainDate`), no como el texto de Postgres en UTC.
 *
 * Referencia: 2026-07-15T01:30:00Z es el 14-07 a las 21:30 en Chile (invierno, UTC-4): debe
 * quedar en el día anterior.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"

const INSTANT = "2026-07-15T01:30:00Z"
const CHILE_WALL_CLOCK = "2026-07-14T21:30:00.000Z"

const tableRows = vi.hoisted(() => new Map<unknown, unknown[]>())

vi.mock("@/db", () => {
  // `db.select().from(tabla).where(...).orderBy(...)` resuelve con las filas sembradas de esa tabla.
  const chain = (rows: unknown[]) => {
    const node: Record<string, unknown> = {
      where: () => node,
      orderBy: () => node,
      limit: () => node,
      offset: () => node,
      then: (resolve: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
    }
    return node
  }
  return { db: { select: () => ({ from: (table: unknown) => chain(tableRows.get(table) ?? []) }) } }
})
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }))

const listWorkPermits = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/prevention-permits", () => ({ listWorkPermits }))

const listTrainingOccurrences = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/prevention-training-occurrences", () => ({
  listTrainingOccurrences,
  resolveTrainingOccurrenceYear: vi.fn().mockResolvedValue(2026),
}))

const listPreventionIncidents = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/prevention-incidents", () => ({
  listPreventionIncidents,
  getPreventionIncidentDetail: vi.fn(),
}))

import * as schema from "@/db/schema"
import { buildPermitExport } from "@/lib/services/prevention-permits-export"
import { buildTrainingOccurrenceExport } from "@/lib/services/prevention-training-export"
import { buildIncidentRegisterExport } from "@/lib/services/prevention-incident-export"
import { buildCapaExport } from "@/lib/services/prevention-capa"
import type { ReportCell, ReportData } from "@/lib/reports/export"

function cellOf(report: ReportData, sheetName: string, header: string, rowIndex = 0): ReportCell {
  const sheet = report.sheets!.find((item) => item.worksheetName === sheetName)!
  return sheet.rows[rowIndex]![sheet.headers.indexOf(header)]
}

function expectWallClock(cell: ReportCell) {
  expect(cell).toBeInstanceOf(Date)
  expect((cell as Date).toISOString()).toBe(CHILE_WALL_CLOCK)
}

beforeEach(() => {
  tableRows.clear()
  vi.clearAllMocks()
})

describe("buildPermitExport", () => {
  it("escribe los instantes con la hora de Chile y deja vacío lo que no tiene fecha", async () => {
    listWorkPermits.mockResolvedValue([{
      permit: {
        id: "p1", code: "PT-1", status: "active", taskDescription: "t", location: "l",
        plannedStartAt: INSTANT, plannedEndAt: INSTANT, extendedUntilAt: null,
        activatedAt: INSTANT, suspendedAt: null, closedAt: null,
        extensionReason: null, suspensionReason: null, closureSummary: null,
      },
      typeName: "Altura", worksiteName: "Faena", crewCount: 1, acknowledgedCount: 1, openIsolationCount: 0,
    }])
    tableRows.set(schema.preventionPermitMeasurements, [{
      permitId: "p1", parameter: "O2", value: 20, unit: "%", acceptableMin: 19, acceptableMax: 23,
      withinRange: true, equipmentTag: "E1", calibrationDate: "2026-07-14", takenByUserId: "u1", takenAt: INSTANT,
    }])
    tableRows.set(schema.preventionPermitCrew, [
      { permitId: "p1", role: "worker", workerId: "w1", acknowledgedAt: INSTANT, acknowledgementSha256: "x" },
      { permitId: "p1", role: "worker", workerId: "w2", acknowledgedAt: null, acknowledgementSha256: null },
    ])

    const report = await buildPermitExport({ permissions: ["prevention:permits:export"] } as never)

    expectWallClock(cellOf(report, "Permisos", "Inicio planificado"))
    expectWallClock(cellOf(report, "Permisos", "Activado"))
    expect(cellOf(report, "Permisos", "Extendido hasta")).toBeNull()
    expectWallClock(cellOf(report, "Mediciones", "Fecha"))
    // «Calibración» es una fecha calendario: sin hora y sin desfase.
    expect((cellOf(report, "Mediciones", "Calibración") as Date).toISOString()).toBe("2026-07-14T00:00:00.000Z")
    expect(report.sheets!.find((s) => s.worksheetName === "Mediciones")!.columnFormats).toEqual({ 8: "dd-mm-yyyy" })
    expectWallClock(cellOf(report, "Cuadrilla", "Acuse", 0))
    expect(cellOf(report, "Cuadrilla", "Acuse", 1)).toBe("Pendiente")
  })
})

describe("buildTrainingOccurrenceExport", () => {
  it("escribe «Marcada el» y «Cargada el» con la hora de Chile", async () => {
    listTrainingOccurrences.mockResolvedValue([{
      code: "CAP-1", title: "Curso", itemType: "course", worksiteName: "Faena", worksiteActive: true, year: 2026,
      scheduledMonth: 7, scheduledWeek: 2, status: "completed", completedAt: INSTANT,
      completedByName: "Ana", observation: null, notApplicableReason: null, pdtpActivityNumbers: [],
      evidence: [{
        state: "active", fileName: "a.pdf", mimeType: "application/pdf", fileSizeBytes: 1, sha256: "h",
        uploadedAt: INSTANT, storagePath: "p",
      }],
    }, {
      code: "CAP-2", title: "Otro", itemType: "course", worksiteName: "Faena", worksiteActive: true, year: 2026,
      scheduledMonth: null, scheduledWeek: null, status: "pending", completedAt: null,
      completedByName: null, observation: null, notApplicableReason: null, pdtpActivityNumbers: [], evidence: [],
    }])

    const report = await buildTrainingOccurrenceExport({ permissions: ["prevention:training:export"] } as never)

    expectWallClock(cellOf(report, "Ocurrencias", "Marcada el", 0))
    expect(cellOf(report, "Ocurrencias", "Marcada el", 1)).toBeNull()
    expectWallClock(cellOf(report, "Evidencia", "Cargada el"))
  })
})

describe("buildIncidentRegisterExport", () => {
  it("escribe ocurrencia, plazos y CAPA con la hora de Chile (plazo CAPA como fecha calendario)", async () => {
    listPreventionIncidents.mockResolvedValue([{
      id: "i1", code: "INC-1", eventType: "accident", status: "open", worksiteName: "Faena", companyName: "Chome",
      occurredAt: INSTANT, knownAt: INSTANT, location: "l", actualSeverity: "low", potentialSeverity: "low",
      isFatalOrSerious: false, source: "app", version: 1,
    }])
    tableRows.set(schema.preventionIncidentNotifications, [{
      incidentId: "i1", notificationType: "dt", status: "pending", deadlineAt: INSTANT, sentAt: null,
      escalatedAt: null, restartAuthorizedAt: null, responsibleUserId: null, administratorName: null,
      evidenceReference: null, evidenceChecksumSha256: null,
    }])
    tableRows.set(schema.preventionCapaActions, [{
      sourceType: "incident", sourceId: "i1", code: "CAPA-1", status: "open", finding: "f", actionDescription: "a",
      priority: "high", responsibleSnapshot: null, responsibleUserId: null, targetDate: "2026-07-14",
      effectivenessStatus: "pending", verifiedAt: null, closedAt: INSTANT,
    }])

    const report = await buildIncidentRegisterExport({
      ctx: { userId: "u1" }, scope: { mode: "all", ids: [] }, permissions: ["prevention:incidents:export"],
    } as never)

    expectWallClock(cellOf(report, "Registro legal", "Ocurrencia"))
    expectWallClock(cellOf(report, "Registro legal", "Conocimiento"))
    expectWallClock(cellOf(report, "Denuncias y plazos", "Deadline"))
    expect(cellOf(report, "Denuncias y plazos", "Enviada")).toBeNull()
    expect((cellOf(report, "CAPA", "Plazo") as Date).toISOString()).toBe("2026-07-14T00:00:00.000Z")
    expectWallClock(cellOf(report, "CAPA", "Cerrada"))
    expect(report.sheets!.find((s) => s.worksheetName === "CAPA")!.columnFormats).toEqual({ 7: "dd-mm-yyyy" })
  })
})

describe("buildCapaExport", () => {
  it("escribe el plazo como fecha calendario y los instantes de cada hoja con la hora de Chile", async () => {
    tableRows.set(schema.preventionCapaActions, [{
      id: "c1", code: "CAPA-1", sourceType: "incident", sourceId: "i1", worksiteId: "w1",
      finding: "f", immediateMeasure: null, rootCause: null, actionDescription: "a",
      responsibleUserId: null, responsibleSnapshot: null, priority: "high",
      targetDate: "2026-07-14", status: "open", evidenceRequired: false,
      effectivenessStatus: "pending", effectivenessAssessment: null, reconciliationStatus: "ok",
      createdByUserId: "u1", createdAt: INSTANT,
      completedByUserId: null, completedAt: null, verifiedByUserId: null, verifiedAt: null,
      closedByUserId: null, closedAt: INSTANT, version: 1,
    }])
    tableRows.set(schema.preventionCapaTransitions, [{
      actionId: "c1", changeType: "status", fromStatus: "open", toStatus: "closed", reason: "r",
      actorUserId: "u1", createdAt: INSTANT,
    }])
    tableRows.set(schema.preventionCapaEvidence, [{
      actionId: "c1", kind: "file", reference: "ref", description: "d", status: "active",
      supersessionReason: null, checksumSha256: null, uploadedByUserId: "u1", createdAt: INSTANT,
    }])
    tableRows.set(schema.preventionCapaFollowups, [{
      actionId: "c1", note: "n", progress: 50, createdByUserId: "u1", createdAt: INSTANT,
    }])

    const report = await buildCapaExport({
      ctx: { userId: "u1" }, scope: { mode: "all", ids: [] }, permissions: ["prevention:capa:view"],
    } as never)

    const targetIndex = report.headers.indexOf("Fecha objetivo")
    expect(targetIndex).toBe(11)
    for (const target of [report, report.sheets!.find((s) => s.worksheetName === "Acciones CAPA")!]) {
      expect((target.rows[0]![11] as Date).toISOString()).toBe("2026-07-14T00:00:00.000Z")
      expect(target.columnFormats).toEqual({ 11: "dd-mm-yyyy" })
    }
    expectWallClock(cellOf(report, "Acciones CAPA", "Creada"))
    expect(cellOf(report, "Acciones CAPA", "Completada")).toBeNull()
    expectWallClock(cellOf(report, "Acciones CAPA", "Cerrada"))
    expectWallClock(cellOf(report, "Transiciones", "Fecha"))
    expectWallClock(cellOf(report, "Evidencias", "Fecha"))
    expectWallClock(cellOf(report, "Seguimientos", "Fecha"))
  })
})
