import { createHash } from "node:crypto"
import ExcelJS from "exceljs"
import type { WorksiteScope } from "@/lib/auth/scope"
import { sanitizeCell as safeCell } from "@/lib/reports/export-module/excel-builder"
import type { RequestContext } from "@/lib/services/prevention-documents/utils"
import { personSexLabel } from "@/lib/person-sex"
import {
  ABSENCE_STATUS_LABELS,
  ABSENCE_UNIT_LABELS,
  absenceLabel,
  HR_CONTRACT_STATUS_LABELS,
  HR_CONTRACT_TYPE_LABELS,
  HR_DOCUMENT_KIND_LABELS,
} from "@/lib/hr/catalog"
import type { AbsenceStatus, AbsenceType, AbsenceUnit, HrContractStatus, HrContractType, HrDocumentKind, LegalKind } from "@/lib/hr/types"
import {
  getPreventionPrivacyExportDataset,
  recordPreventionPrivacyDelivery,
} from "@/lib/services/prevention-privacy"

function styleSheet(sheet: ExcelJS.Worksheet, lastColumn: string) {
  const header = sheet.getRow(1)
  header.font = { bold: true, color: { argb: "FFFFFFFF" } }
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4D3A" } }
  sheet.autoFilter = { from: "A1", to: `${lastColumn}1` }
  sheet.views = [{ state: "frozen", ySplit: 1 }]
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) row.alignment = { vertical: "top", wrapText: true }
  })
}

function flattenJson(value: unknown, path = "$"): Array<{ path: string; value: string | number | boolean }> {
  if (value === null || typeof value !== "object") return [{ path, value: safeCell(value) }]
  if (Array.isArray(value)) {
    if (value.length === 0) return [{ path, value: "[]" }]
    return value.flatMap((entry, index) => flattenJson(entry, `${path}[${index}]`))
  }
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length === 0) return [{ path, value: "{}" }]
  return entries.flatMap(([key, entry]) => flattenJson(entry, `${path}.${key}`))
}

type Dataset = Awaited<ReturnType<typeof getPreventionPrivacyExportDataset>>

function addHrSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  headers: string[],
  rows: Array<{ values: unknown[]; classification?: string }>,
) {
  const sheet = workbook.addWorksheet(name)
  sheet.columns = [...headers, "Clasificación"].map((header) => ({ header, width: 26 }))
  for (const row of rows) sheet.addRow([...row.values.map(safeCell), row.classification ?? "personal"])
  styleSheet(sheet, sheet.getColumn(headers.length + 1).letter)
}

/** Recursos Humanos: una hoja por tipo de dato, sólo cuando hay algo que entregar. */
function addHrSheets(workbook: ExcelJS.Workbook, hr: Dataset["hr"]) {
  const person = hr.person
  if (person) {
    addHrSheet(workbook, "Ficha RRHH", ["Campo", "Valor"], ([
      ["Correo personal", person.personalEmail], ["Celular", person.mobile], ["Teléfono", person.phone],
      ["Dirección", person.address], ["Comuna", person.commune], ["Fecha de nacimiento", person.birthDate],
      ["Nacionalidad", person.nationality], ["Antigüedad reconocida desde", person.seniorityOn],
      ["Años acreditados con otros empleadores", person.priorYears],
    ] as const).map((values) => ({ values: [...values] })))
  }
  if (hr.contracts.length > 0) {
    addHrSheet(workbook, "Contratos",
      ["Documento", "Tipo", "Estado", "Cargo", "Centro de costo", "Empleador", "Jornada", "Contratación", "Desde", "Hasta"],
      hr.contracts.map((row) => ({
        values: [
          row.kind === "anexo" ? "Anexo" : "Contrato", HR_CONTRACT_TYPE_LABELS[row.contractType as HrContractType],
          HR_CONTRACT_STATUS_LABELS[row.status as HrContractStatus], row.positionLabel, row.costCenterLabel,
          row.employerName, row.scheduleLabel, row.hiredOn, row.startsOn, row.endsOn,
        ],
      })))
  }
  if (hr.absences.length > 0) {
    addHrSheet(workbook, "Ausencias",
      ["Tipo", "Primer día", "Último día", "Unidad", "Días hábiles", "Días corridos", "Estado", "Comentario",
        "Motivo registrado", "Motivo de la resolución", "Motivo de la anulación"],
      hr.absences.map((row) => ({
        values: [
          row.type === null ? "No incluido"
            : absenceLabel({ type: row.type as AbsenceType, legalKind: row.legalKind as LegalKind | null, vacationBucket: row.vacationBucket }),
          row.startsOn, row.endsOn, ABSENCE_UNIT_LABELS[row.unit as AbsenceUnit],
          row.businessDays, row.calendarDays, ABSENCE_STATUS_LABELS[row.status as AbsenceStatus], row.comment,
          row.sourceReason, row.decisionReason, row.cancelReason,
        ],
        classification: row.reserved ? "sensitive_preventive" : "personal",
      })))
  }
  if (hr.vacationEntries.length > 0) {
    const kinds: Record<string, string> = { apertura: "Saldo inicial", ajuste: "Ajuste", progresivo_anual: "Días progresivos del año" }
    addHrSheet(workbook, "Vacaciones", ["Saldo", "Movimiento", "Días", "Fecha", "Motivo"], hr.vacationEntries.map((row) => ({
      values: [row.bucket === "progresivo" ? "Días progresivos" : "Normal", kinds[row.kind] ?? row.kind, row.days, row.effectiveOn, row.reason],
    })))
  }
  if (hr.documents.length > 0) {
    addHrSheet(workbook, "Documentos laborales", ["Clase", "Nombre", "Mes", "Estado", "Archivo", "Guardado el"], hr.documents.map((row) => ({
      values: [
        HR_DOCUMENT_KIND_LABELS[row.kind as HrDocumentKind], row.title, row.period,
        row.status === "anulado" ? "Anulado" : "Vigente", row.fileName, row.createdAt,
      ],
    })))
  }
}

export async function buildPreventionPrivacySubjectExport(args: {
  requestId: string
  includeClinical: boolean
  purpose: string
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  const dataset = await getPreventionPrivacyExportDataset(args)
  const workbook = new ExcelJS.Workbook()
  workbook.creator = "Plataforma Chome"
  workbook.created = new Date()
  workbook.subject = `Solicitud de privacidad ${dataset.request.id}`

  const scopeSheet = workbook.addWorksheet("Alcance y custodia")
  scopeSheet.columns = [
    { header: "Campo", key: "field", width: 32 },
    { header: "Valor", key: "value", width: 100 },
    { header: "Clasificación", key: "classification", width: 24 },
  ]
  const scopeRows = [
    ["Solicitud", dataset.request.id, "personal"],
    ["Derecho", dataset.request.rightType, "personal"],
    ["Alcance solicitado", dataset.request.requestScope, "personal"],
    ["Propósito de esta entrega", dataset.purpose, "personal"],
    ["Contenido clínico incluido", dataset.includesClinical ? "Sí" : "No", "clinical"],
    ["Aptitud y restricciones incluidas", dataset.includesFitness
      ? "Sí"
      : "No: requiere permiso de aptitud ocupacional. Completar la entrega con quien lo tenga.", "sensitive_preventive"],
    ["Motivo de las ausencias de salud y de los permisos de ley incluido", dataset.includesHrReserved
      ? "Sí"
      : "No: requiere permiso de Recursos Humanos sobre datos de salud. Completar la entrega con quien lo tenga.", "sensitive_preventive"],
    ["Custodia", "Archivo confidencial. Entregar sólo al titular cuya identidad fue validada y por canal autorizado.", "personal"],
    ["Exclusión deliberada", "No incluye auditorías internas, datos de terceros ni casos reservados sin vinculación estructurada al titular.", "reserved_investigation"],
  ] as const
  for (const [field, value, classification] of scopeRows) {
    scopeSheet.addRow({ field, value: safeCell(value), classification })
  }
  styleSheet(scopeSheet, "C")

  const subjectSheet = workbook.addWorksheet("Titular")
  subjectSheet.columns = [
    { header: "Trabajador ID", key: "id", width: 28 },
    { header: "RUT", key: "rut", width: 18 },
    { header: "Nombres", key: "firstName", width: 28 },
    { header: "Apellidos", key: "lastName", width: 28 },
    { header: "Sexo", key: "sex", width: 16 },
    { header: "Cargo", key: "position", width: 30 },
    { header: "Faena", key: "worksite", width: 32 },
    { header: "Clasificación", key: "classification", width: 20 },
  ]
  subjectSheet.addRow({
    id: safeCell(dataset.worker.id),
    rut: safeCell(dataset.worker.rut),
    firstName: safeCell(dataset.worker.firstName),
    lastName: safeCell(dataset.worker.lastName),
    sex: personSexLabel(dataset.worker.sex),
    position: safeCell(dataset.worker.position),
    worksite: safeCell(dataset.worksite?.name),
    classification: "personal",
  })
  styleSheet(subjectSheet, "H")

  const healthSheet = workbook.addWorksheet("Salud ocupacional")
  healthSheet.columns = [
    { header: "Registro ID", key: "id", width: 28 },
    { header: "Tipo", key: "recordType", width: 24 },
    { header: "Estado", key: "status", width: 18 },
    { header: "Aptitud", key: "fitnessStatus", width: 24 },
    { header: "Restricciones", key: "restrictions", width: 55 },
    { header: "Vigente desde", key: "validFrom", width: 18 },
    { header: "Vigente hasta", key: "validUntil", width: 18 },
    { header: "Emisor", key: "issuer", width: 30 },
    { header: "Prestador", key: "provider", width: 30 },
    { header: "Clasificación", key: "classification", width: 24 },
  ]
  for (const record of dataset.healthRecords) {
    healthSheet.addRow({
      id: safeCell(record.id),
      recordType: safeCell(record.recordType),
      status: safeCell(record.status),
      fitnessStatus: dataset.includesFitness ? safeCell(record.fitnessStatus) : "No incluido",
      restrictions: dataset.includesFitness ? safeCell(record.restrictionsSummary) : "No incluido",
      validFrom: safeCell(record.validFrom),
      validUntil: safeCell(record.validUntil),
      issuer: safeCell(record.issuerName),
      provider: safeCell(record.providerName),
      classification: "sensitive_preventive",
    })
  }
  styleSheet(healthSheet, "J")

  if (dataset.includesClinical) {
    const clinicalSheet = workbook.addWorksheet("Clínico")
    clinicalSheet.columns = [
      { header: "Registro ID", key: "recordId", width: 28 },
      { header: "Ruta", key: "path", width: 52 },
      { header: "Valor", key: "value", width: 80 },
      { header: "Clasificación", key: "classification", width: 20 },
    ]
    for (const clinical of dataset.clinicalPayloads) {
      for (const entry of flattenJson(clinical.payload)) {
        clinicalSheet.addRow({
          recordId: safeCell(clinical.recordId),
          path: safeCell(entry.path),
          value: entry.value,
          classification: "clinical",
        })
      }
    }
    styleSheet(clinicalSheet, "D")
  }

  addHrSheets(workbook, dataset.hr)

  const bytes = Buffer.from(await workbook.xlsx.writeBuffer())
  const checksumSha256 = createHash("sha256").update(bytes).digest("hex")
  await recordPreventionPrivacyDelivery({
    requestId: dataset.request.id,
    subjectWorkerId: dataset.worker.id,
    worksiteId: dataset.worker.worksiteId,
    includesClinical: dataset.includesClinical,
    healthRecordCount: dataset.healthRecords.length,
    checksumSha256,
    purpose: dataset.purpose,
    ctx: args.ctx,
  })

  return { bytes, checksumSha256, requestId: dataset.request.id }
}
