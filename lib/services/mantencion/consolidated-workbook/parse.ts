/** Parser del consolidado: una hoja por bloque, con filas rechazadas y avisos de lectura. */

import { actionTypeFromText, specialtiesFromText } from "@/lib/mantencion/action-type"
import { plateKey } from "@/lib/mantencion/equipment-identity"
import { nameKey } from "@/lib/mantencion/normalize"
import { compactKey, count, hash, storableNumber, text, toDate, toNumber, toTimestamp } from "./cells"
import { loadConsolidated } from "./drawings"
import { isEvidenceColumn, oversize, readScheduleDetail, readTable } from "./tables"
import { CONSOLIDATED_MAX_BYTES, CONSOLIDATED_SHEETS, type ConsolidatedEquipmentRow, type ConsolidatedFindingRow, type ConsolidatedInspectionRow, type ConsolidatedMaintenanceRow, type ConsolidatedParse, type ConsolidatedQualityRow, type ConsolidatedRejected, type ConsolidatedScheduleItemRow, type ConsolidatedScheduleRow } from "./types"

/* ── Parser ──────────────────────────────────────────────────────────────── */

const MAINTENANCE_HEADERS = ["ID_REGISTRO", "ID_EQUIPO", "PATENTE", "EQUIPO_ORIGINAL", "FUENTE", "MARCA_TEMPORAL", "FAENA", "CONTRATO", "OT", "TIPO_ACCION", "TIPO_TRABAJO", "ODOMETRO_HOROMETRO", "TRABAJO_REALIZADO", "F_INGRESO", "F_SALIDA", "HORAS_TRABAJADAS", "DIAS_DETENIDO", "OBS_CALIDAD", "POSIBLE_PRUEBA", "CORREO"]

const INSPECTION_HEADERS = ["ID_INSPECCION", "N_FORMULARIO", "MARCA_TEMPORAL", "FECHA", "FORMULARIO", "TIPO_UNIDAD", "PATENTE_ORIGINAL", "PATENTE", "ID_EQUIPO", "FAENA_GRUPO", "KM_INSPECCION", "BUEN_ESTADO", "REGULAR", "MAL_ESTADO", "NO_TIENE", "NO_APLICA"]

const FINDING_HEADERS = ["ID_INSPECCION", "SECCION", "ITEM", "ESTADO", "NIVEL"]

const SCHEDULE_HEADERS = ["FORMULARIO", "ES_PRUEBA", "FECHA", "MARCA_TEMPORAL", "FAENA", "PATENTE", "ID_EQUIPO", "ODOMETRO_HOROMETRO", "PAUTA", "REALIZADO", "NO_REALIZADO", "NO_APLICA", "%_CUMPLIMIENTO"]

const equipmentLabel = (code: string, plate: string) => [code, plate].filter(Boolean).join(" / ")

/** Primera aparición = la clave tal cual; las siguientes llevan un número de orden para no pisarse. */
function uniqueKey(base: string, seen: Map<string, number>): { key: string; collision: boolean } {
  const occurrence = (seen.get(base) ?? 0) + 1
  seen.set(base, occurrence)
  return occurrence === 1 ? { key: hash(base), collision: false } : { key: hash(`${base}\n#${occurrence}`), collision: true }
}

export async function parseConsolidatedWorkbook(buffer: ArrayBuffer | Uint8Array): Promise<ConsolidatedParse> {
  if (buffer.byteLength > CONSOLIDATED_MAX_BYTES) return { ok: false, message: `El archivo supera ${CONSOLIDATED_MAX_BYTES / 1024 / 1024} MB.` }
  const workbook = await loadConsolidated(buffer)
  if (!workbook) return { ok: false, message: "No se pudo leer el archivo Excel." }
  const notes: string[] = []
  const rejected: ConsolidatedRejected[] = []
  const sheetOf = (name: string) => workbook.worksheets.find((sheet) => compactKey(sheet.name) === compactKey(name))

  const required = [CONSOLIDATED_SHEETS.maintenance, CONSOLIDATED_SHEETS.inspections, CONSOLIDATED_SHEETS.findings, CONSOLIDATED_SHEETS.scheduleChecks]
  const absent = required.filter((name) => !sheetOf(name))
  if (absent.length) return { ok: false, message: `El archivo no es el consolidado: faltan las hojas ${absent.join(", ")}.` }

  /* MANTENCIONES */
  const maintenanceTable = readTable(sheetOf(CONSOLIDATED_SHEETS.maintenance)!, MAINTENANCE_HEADERS)
  if (!maintenanceTable.ok) return maintenanceTable
  const maintenance: ConsolidatedMaintenanceRow[] = []
  const maintenanceKeys = new Map<string, number>()
  for (const row of maintenanceTable.rows) {
    const recordId = text(row.get("ID_REGISTRO")) || null
    const reject = (reason: string) => rejected.push({ sheet: CONSOLIDATED_SHEETS.maintenance, rowNumber: row.rowNumber, recordId, reason })
    const stamp = toTimestamp(row.get("MARCA_TEMPORAL"))
    const submittedAt = toDate(row.get("MARCA_TEMPORAL"))
    const email = text(row.get("CORREO")).toLowerCase()
    if (!stamp || !submittedAt) { reject("Falta una marca temporal válida (fecha y hora) para identificar la respuesta."); continue }
    if (!email) { reject("Falta el correo de origen que identifica la respuesta."); continue }
    // Misma identidad que el importador del formulario: las 142 filas que ya están en producción deben coincidir.
    const baseKey = `google-forms\n${stamp}\n${email}`
    const sourceKey = hash(baseKey)
    const previous = maintenanceKeys.get(sourceKey)
    if (previous) { reject(`Misma marca temporal y correo que la fila ${previous}: posible duplicado, no se importó.`); continue }
    maintenanceKeys.set(sourceKey, row.rowNumber)
    const fields = row.fields(isEvidenceColumn)
    if (oversize(fields)) { reject("Una celda es demasiado extensa."); continue }
    const warnings: string[] = []
    const code = text(row.get("ID_EQUIPO"))
    const plate = text(row.get("PATENTE"))
    const originalEquipment = text(row.get("EQUIPO_ORIGINAL"))
    const kindText = text(row.get("TIPO_ACCION"))
    maintenance.push({
      sourceKey, fingerprint: hash(JSON.stringify(fields)), sheet: CONSOLIDATED_SHEETS.maintenance, rowNumber: row.rowNumber, fields, warnings,
      sourceRecordId: recordId, originSource: text(row.get("FUENTE")) || null, submittedAt,
      worksiteText: text(row.get("FAENA")), equipmentText: originalEquipment || equipmentLabel(code, plate), code, plate, originalEquipment,
      orderText: text(row.get("OT")), kindText, readingText: text(row.get("ODOMETRO_HOROMETRO")), description: text(row.get("TRABAJO_REALIZADO")),
      entryDate: toDate(row.get("F_INGRESO")), exitDate: toDate(row.get("F_SALIDA")), hoursText: text(row.get("HORAS_TRABAJADAS")),
      actionType: actionTypeFromText(kindText),
      laborHours: storableNumber(row.get("HORAS_TRABAJADAS"), "HORAS_TRABAJADAS", 2, 1_000_000, warnings),
      downtimeDays: storableNumber(row.get("DIAS_DETENIDO"), "DIAS_DETENIDO", 1, 100_000, warnings),
      specialties: specialtiesFromText(text(row.get("TIPO_TRABAJO"))),
      contractText: text(row.get("CONTRATO")) || null, qualityNotes: text(row.get("OBS_CALIDAD")) || null,
      isTest: text(row.get("POSIBLE_PRUEBA")) !== "",
    })
  }

  /* INSPECCIONES */
  const inspectionTable = readTable(sheetOf(CONSOLIDATED_SHEETS.inspections)!, INSPECTION_HEADERS)
  if (!inspectionTable.ok) return inspectionTable
  const inspections: ConsolidatedInspectionRow[] = []
  const inspectionKeys = new Map<string, number>()
  const inspectionById = new Map<string, { sourceKey: string; inspectionDate: string } | null>()
  for (const row of inspectionTable.rows) {
    const inspectionId = text(row.get("ID_INSPECCION"))
    const reject = (reason: string) => {
      rejected.push({ sheet: CONSOLIDATED_SHEETS.inspections, rowNumber: row.rowNumber, recordId: inspectionId || null, reason })
      if (inspectionId) inspectionById.set(inspectionId, null)
    }
    const stamp = toTimestamp(row.get("MARCA_TEMPORAL"))
    const submittedAt = toDate(row.get("MARCA_TEMPORAL"))
    const inspectionDate = toDate(row.get("FECHA")) ?? submittedAt
    if (!stamp || !submittedAt || !inspectionDate) { reject("Falta una marca temporal o fecha de inspección válida."); continue }
    const unitKind = text(row.get("TIPO_UNIDAD"))
    const plate = text(row.get("PATENTE"))
    const base = `inspeccion\n${stamp}\n${text(row.get("N_FORMULARIO"))}\n${unitKind}\n${plateKey(text(row.get("PATENTE_ORIGINAL")) || plate)}`
    const { key: sourceKey, collision } = uniqueKey(base, inspectionKeys)
    const fields = row.fields(isEvidenceColumn)
    if (oversize(fields)) { reject("Una celda es demasiado extensa."); continue }
    const warnings: string[] = []
    const code = text(row.get("ID_EQUIPO"))
    if (inspectionId) inspectionById.set(inspectionId, { sourceKey, inspectionDate })
    inspections.push({
      sourceKey, fingerprint: hash(JSON.stringify(fields)), sheet: CONSOLIDATED_SHEETS.inspections, rowNumber: row.rowNumber, fields, warnings,
      sourceRecordId: inspectionId || null, inspectionId, submittedAt: stamp, inspectionDate,
      formKind: text(row.get("FORMULARIO")), unitKind, equipmentText: equipmentLabel(code, plate) || text(row.get("PATENTE_ORIGINAL")), code, plate,
      worksiteText: text(row.get("FAENA_GRUPO")),
      reading: storableNumber(row.get("KM_INSPECCION"), "KM_INSPECCION", 1, 1e13, warnings),
      goodCount: count(row.get("BUEN_ESTADO"), "BUEN_ESTADO", warnings), regularCount: count(row.get("REGULAR"), "REGULAR", warnings),
      badCount: count(row.get("MAL_ESTADO"), "MAL_ESTADO", warnings), missingCount: count(row.get("NO_TIENE"), "NO_TIENE", warnings),
      notApplicableCount: count(row.get("NO_APLICA"), "NO_APLICA", warnings), keyCollision: collision,
    })
  }

  /* HALLAZGOS_INSPECCION */
  const findingTable = readTable(sheetOf(CONSOLIDATED_SHEETS.findings)!, FINDING_HEADERS)
  if (!findingTable.ok) return findingTable
  const findings: ConsolidatedFindingRow[] = []
  const findingKeys = new Map<string, number>()
  for (const row of findingTable.rows) {
    const inspectionId = text(row.get("ID_INSPECCION"))
    const reject = (reason: string) => rejected.push({ sheet: CONSOLIDATED_SHEETS.findings, rowNumber: row.rowNumber, recordId: inspectionId || null, reason })
    if (!inspectionById.has(inspectionId)) { reject(inspectionId ? `La inspección ${inspectionId} no está en la hoja ${CONSOLIDATED_SHEETS.inspections}.` : "Falta el ID de la inspección."); continue }
    const inspection = inspectionById.get(inspectionId)
    if (!inspection) { reject(`La inspección ${inspectionId} fue rechazada; sus hallazgos no se importaron.`); continue }
    const level = compactKey(text(row.get("NIVEL")) || text(row.get("ESTADO")))
    const condition = level.startsWith("REGULAR") ? "regular" : level.startsWith("MAL") ? "mal" : level.startsWith("NOTIENE") ? "no_tiene" : null
    if (!condition) { reject("El estado del ítem no es Regular, Mal ni No tiene."); continue }
    const section = text(row.get("SECCION"))
    const item = text(row.get("ITEM"))
    if (!item) { reject("Falta el nombre del ítem."); continue }
    const { key: sourceKey, collision } = uniqueKey(`${inspection.sourceKey}\n${section}\n${item}`, findingKeys)
    findings.push({
      sourceKey, sheet: CONSOLIDATED_SHEETS.findings, rowNumber: row.rowNumber,
      inspectionSourceKey: inspection.sourceKey, foundOn: inspection.inspectionDate, section, item, condition, keyCollision: collision,
    })
  }

  /* PAUTAS_PREVENTIVAS */
  const scheduleTable = readTable(sheetOf(CONSOLIDATED_SHEETS.scheduleChecks)!, SCHEDULE_HEADERS, { stopAtBlank: true })
  if (!scheduleTable.ok) return scheduleTable
  const scheduleChecks: ConsolidatedScheduleRow[] = []
  const scheduleKeys = new Map<string, number>()
  for (const row of scheduleTable.rows) {
    const reject = (reason: string) => rejected.push({ sheet: CONSOLIDATED_SHEETS.scheduleChecks, rowNumber: row.rowNumber, recordId: null, reason })
    const stamp = toTimestamp(row.get("MARCA_TEMPORAL"))
    const submittedAt = toDate(row.get("MARCA_TEMPORAL"))
    if (!stamp || !submittedAt) { reject("Falta una marca temporal válida para identificar la pauta."); continue }
    const plate = text(row.get("PATENTE"))
    const scheduleLabel = text(row.get("PAUTA"))
    const { key: sourceKey, collision } = uniqueKey(`pauta\n${stamp}\n${plateKey(plate)}\n${scheduleLabel}`, scheduleKeys)
    const fields = row.fields(isEvidenceColumn)
    if (oversize(fields)) { reject("Una celda es demasiado extensa."); continue }
    const warnings: string[] = []
    const done = count(row.get("REALIZADO"), "REALIZADO", warnings)
    const notDone = count(row.get("NO_REALIZADO"), "NO_REALIZADO", warnings)
    const declared = toNumber(row.get("%_CUMPLIMIENTO"))
    let compliance: number | null = null
    if (typeof declared === "number" && declared >= 0 && declared <= 1) compliance = Math.round(declared * 10_000) / 10_000
    else if (declared === "invalid") warnings.push("%_CUMPLIMIENTO no es un número legible; se calculó con los ítems realizados y no realizados.")
    else if (typeof declared === "number") warnings.push("%_CUMPLIMIENTO fuera de 0 a 1; se calculó con los ítems realizados y no realizados.")
    if (compliance === null && done + notDone > 0) compliance = Math.round((done / (done + notDone)) * 10_000) / 10_000
    const code = text(row.get("ID_EQUIPO"))
    const test = text(row.get("ES_PRUEBA"))
    const itemsNotDone = text(row.get("ITEMS_NO_REALIZADOS")).split(";").map((item) => item.trim()).filter(Boolean)
    scheduleChecks.push({
      sourceKey, fingerprint: hash(JSON.stringify(fields)), sheet: CONSOLIDATED_SHEETS.scheduleChecks, rowNumber: row.rowNumber, fields, warnings,
      submittedAt: stamp, performedOn: toDate(row.get("FECHA")), formKind: text(row.get("FORMULARIO")), scheduleLabel,
      equipmentText: equipmentLabel(code, plate), code, plate, worksiteText: text(row.get("FAENA")),
      reading: storableNumber(row.get("ODOMETRO_HOROMETRO"), "ODOMETRO_HOROMETRO", 1, 1e13, warnings),
      doneCount: done, notDoneCount: notDone, notApplicableCount: count(row.get("NO_APLICA"), "NO_APLICA", warnings), compliance,
      mechanic: text(row.get("MECANICO")) || null,
      observations: text(row.get("OBSERVACIONES")) || null,
      itemsNotDone,
      filtersPhotoUrl: text(row.get("IMG_FILTROS")) || null,
      stickerPhotoUrl: text(row.get("IMG_STICKER")) || null,
      // ES_PRUEBA distinto de «No» es prueba; vacío no se puede afirmar como prueba y se importa como pauta real.
      isTest: test !== "" && nameKey(test) !== "no", keyCollision: collision,
    })
  }

  /* Detalle por ítem: bloque que sigue a la fila en blanco. */
  const scheduleItems: ConsolidatedScheduleItemRow[] = []
  if (scheduleTable.stoppedAt) {
    const sheet = CONSOLIDATED_SHEETS.scheduleChecks
    const detail = readScheduleDetail(sheetOf(sheet)!, scheduleTable.stoppedAt + 1)
    if (!detail.ok) {
      notes.push(`${sheet}: ${detail.message}; las pautas quedan sin detalle por ítem.`)
    } else {
      const equipmentKey = (plate: string, code: string) => plateKey(plate) || compactKey(code)
      const exactKey = (formKind: string, date: string, plate: string, code: string, label: string) =>
        `${compactKey(formKind)}|${date}|${equipmentKey(plate, code)}|${compactKey(label)}`
      const looseKey = (formKind: string, plate: string, code: string, label: string) =>
        `${compactKey(formKind)}|${equipmentKey(plate, code)}|${compactKey(label)}`
      const byExact = new Map<string, ConsolidatedScheduleRow[]>()
      const byLoose = new Map<string, ConsolidatedScheduleRow[]>()
      for (const check of scheduleChecks) {
        const date = check.performedOn ?? check.submittedAt.slice(0, 10)
        const exact = exactKey(check.formKind, date, check.plate, check.code, check.scheduleLabel)
        const loose = looseKey(check.formKind, check.plate, check.code, check.scheduleLabel)
        byExact.set(exact, [...(byExact.get(exact) ?? []), check])
        byLoose.set(loose, [...(byLoose.get(loose) ?? []), check])
      }
      const itemKeys = new Map<string, number>()
      const seenByCheck = new Map<string, Set<string>>()
      const orderByCheck = new Map<string, number>()
      let rejectedItems = 0
      for (const row of detail.rows) {
        const reject = (reason: string) => {
          rejectedItems++
          rejected.push({ sheet, rowNumber: row.rowNumber, recordId: null, reason })
        }
        const itemName = text(row.get("ITEM")).trim()
        if (!itemName) { reject("El detalle por ítem no trae el nombre del ítem."); continue }
        const date = toDate(row.get("FECHA"))
        const formKind = text(row.get("FORMULARIO"))
        const plate = text(row.get("PATENTE"))
        const code = text(row.get("ID_EQUIPO"))
        const label = text(row.get("PAUTA"))
        if (!date || !formKind || !label) { reject("El detalle por ítem no trae formulario, fecha o pauta."); continue }
        const exact = byExact.get(exactKey(formKind, date, plate, code, label)) ?? []
        const loose = byLoose.get(looseKey(formKind, plate, code, label)) ?? []
        const matches = exact.length > 0 ? exact : loose
        if (matches.length !== 1) {
          reject(matches.length > 1
            ? "Más de una pauta coincide con el detalle por ítem (formulario, fecha, patente y pauta)."
            : "No se encontró la pauta del detalle por ítem.")
          continue
        }
        const check = matches[0]!
        const seen = seenByCheck.get(check.sourceKey) ?? new Set<string>()
        if (seen.has(itemName)) { reject("El ítem está repetido en la misma pauta."); continue }
        const rawResult = compactKey(text(row.get("RESULTADO")))
        const result = rawResult === "REALIZADO" ? "realizado" as const
          : rawResult === "NOREALIZADO" ? "no_realizado" as const
            : rawResult === "NOAPLICA" ? "no_aplica" as const
              : null
        if (!result) { reject("El resultado del ítem no es Realizado, No realizado ni No aplica."); continue }
        seen.add(itemName)
        seenByCheck.set(check.sourceKey, seen)
        const sortOrder = orderByCheck.get(check.sourceKey) ?? 0
        orderByCheck.set(check.sourceKey, sortOrder + 1)
        const { key: sourceKey } = uniqueKey(`${check.sourceKey}\n${itemName}`, itemKeys)
        scheduleItems.push({ sourceKey, sheet, rowNumber: row.rowNumber, checkSourceKey: check.sourceKey, itemName, result, sortOrder })
      }
      notes.push(`${sheet}: ${scheduleItems.length} ítems de detalle leídos${rejectedItems > 0 ? `; ${rejectedItems} filas rechazadas` : ""}.`)
    }
  }

  /* EQUIPOS y CALIDAD_DATOS (sólo para clasificar e informar) */
  const equipment: ConsolidatedEquipmentRow[] = []
  const equipmentSheet = sheetOf(CONSOLIDATED_SHEETS.equipment)
  if (equipmentSheet) {
    const table = readTable(equipmentSheet, ["ID_EQUIPO", "PATENTE", "CATEGORIA"])
    if (!table.ok) return table
    for (const row of table.rows) {
      const category = text(row.get("CATEGORIA"))
      equipment.push({ rowNumber: row.rowNumber, code: text(row.get("ID_EQUIPO")), plate: text(row.get("PATENTE")), category, type: text(row.get("TIPO")), notEquipment: nameKey(category).startsWith("no es equipo") })
    }
    // Hace auditable el rechazo de «lo que no es equipo»: cuántas filas de EQUIPOS lo son (sin copiar
    // sus textos, que pueden ser nombres de personas). Las filas de mantención que apunten a ellas se
    // cuentan como rechazadas en su hoja.
    const notEquipmentRows = equipment.filter((row) => row.notEquipment).length
    notes.push(`${CONSOLIDATED_SHEETS.equipment}: ${notEquipmentRows} de ${equipment.length} filas tienen categoría «No es equipo»; se usan para rechazar las filas de las otras hojas que las nombren.`)
  } else notes.push(`No se encontró la hoja ${CONSOLIDATED_SHEETS.equipment}: no se pudo clasificar lo que no es equipo ni cotejar la flota.`)
  const quality: ConsolidatedQualityRow[] = []
  const qualitySheet = sheetOf(CONSOLIDATED_SHEETS.quality)
  if (qualitySheet) {
    const table = readTable(qualitySheet, ["FUENTE", "PROBLEMA", "CANTIDAD"])
    if (table.ok) {
      for (const row of table.rows) {
        const amount = toNumber(row.get("CANTIDAD"))
        if (amount === "invalid") notes.push(`${CONSOLIDATED_SHEETS.quality}, fila ${row.rowNumber}: la cantidad no es un número; queda sin cifra.`)
        quality.push({ source: text(row.get("FUENTE")), problem: text(row.get("PROBLEMA")), count: typeof amount === "number" ? amount : null })
      }
    }
  }

  return { ok: true, data: { maintenance, inspections, findings, scheduleChecks, scheduleItems, equipment, quality, rejected, notes } }
}
