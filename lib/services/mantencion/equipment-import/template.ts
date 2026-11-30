/** Plantilla descargable: la flota pendiente de Mantención y las hojas de listas e instrucciones. */

import ExcelJS from "exceljs"
import { db } from "@/db"
import { normalizeCode } from "@/lib/mantencion/normalize"
import { EXCEL_DATE_FORMAT } from "@/lib/reports/excel-dates"
import { xlsxToBase64 } from "@/lib/reports/export-module/excel-builder"
import type { MantWorksiteScope } from "../fleet"
import { loadEquipmentCatalogs } from "../equipment-resolve"
import { styleHeaderRow } from "../export-equipment"
import { listIncorporationCandidates } from "../fleet-incorporation"
import { COLUMNS, IMPORT_MAX_ROWS } from "./parse"

/**
 * Plantilla descargable. La hoja «Equipos» viene con los vehículos de la flota
 * (del alcance de quien descarga) que aún no están en Mantención: código,
 * patente, tipo y faena llenos y bloqueados —la planilla no los cambia—, y la
 * marca sugerida; sólo falta completar marca, pauta y lectura. Debajo se pueden
 * agregar altas nuevas. Trae además las hojas de instrucciones y valores válidos.
 */
export async function buildEquipmentTemplate(scope: MantWorksiteScope = "all"): Promise<{ base64: string; filename: string }> {
  const catalogs = await loadEquipmentCatalogs(db)
  const candidates = (await listIncorporationCandidates(scope, catalogs)).filter((item) => !item.blocker).slice(0, IMPORT_MAX_ROWS)
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet("Equipos")
  sheet.columns = COLUMNS.map(({ header, key, width }) => ({ header, key, width }))
  styleHeaderRow(sheet, COLUMNS.length)
  sheet.getColumn("readingDate").numFmt = EXCEL_DATE_FORMAT
  sheet.getColumn("reading").numFmt = "#,##0"
  const brandName = new Map(catalogs.brands.map((brand) => [brand.id, brand.name]))
  const scheduleName = new Map(catalogs.schedules.map((schedule) => [schedule.id, schedule.name]))
  for (const item of candidates) {
    sheet.addRow({
      code: item.code, plate: item.code && normalizeCode(item.plate) === normalizeCode(item.code) ? "Sin patente" : item.plate,
      type: item.typeName, brand: item.suggestedBrandId ? brandName.get(item.suggestedBrandId) : undefined,
      model: item.model ?? undefined, year: item.year ?? undefined, worksite: item.worksiteName,
      schedule: item.suggestedScheduleId ? scheduleName.get(item.suggestedScheduleId) : undefined,
    })
  }
  // Bloqueo: sólo las celdas de la flota en las filas precargadas. El resto (y las filas nuevas) se edita.
  const lastEditableRow = IMPORT_MAX_ROWS + 1
  const fleetLocked = new Set(["A", "B", "C", "G"])
  for (let row = 2; row <= lastEditableRow; row++) {
    for (const column of ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]) {
      sheet.getCell(`${column}${row}`).protection = { locked: row <= candidates.length + 1 && fleetLocked.has(column) }
    }
  }
  if (candidates.length > 0) {
    await sheet.protect("", { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true, autoFilter: true })
  }

  const lists = workbook.addWorksheet("Listas")
  const types = catalogs.types.filter((item) => item.isActive && item.unit).sort((a, b) => a.name.localeCompare(b.name, "es"))
  const brands = catalogs.brands.filter((item) => item.isActive).sort((a, b) => a.name.localeCompare(b.name, "es"))
  const sites = catalogs.worksites.filter((item) => item.isActive).sort((a, b) => a.name.localeCompare(b.name, "es"))
  const schedules = [...catalogs.schedules].sort((a, b) => a.name.localeCompare(b.name, "es"))
  const lastRow = (count: number) => Math.max(2, count + 1)
  const unitLabel = (unit: string | null | undefined) => (unit ? (unit === "km" ? "kilómetros" : "horas") : undefined)
  lists.columns = [
    { header: "Tipo de equipo", key: "type", width: 24 }, { header: "Se mide en (por defecto)", key: "unit", width: 24 },
    { header: "Marca", key: "brand", width: 18 }, { header: "Faena", key: "site", width: 22 },
    { header: "Pauta", key: "schedule", width: 26 }, { header: "Pauta se mide en", key: "scheduleUnit", width: 16 },
  ]
  const longest = Math.max(types.length, brands.length, sites.length, schedules.length)
  for (let index = 0; index < longest; index++) {
    lists.addRow({
      type: types[index]?.name, unit: unitLabel(types[index]?.unit),
      brand: brands[index]?.name, site: sites[index]?.name,
      schedule: schedules[index]?.name, scheduleUnit: unitLabel(schedules[index]?.unit),
    })
  }
  styleHeaderRow(lists, 6)
  const dropdown = (column: string, key: string, count: number) => {
    for (let row = 2; row <= lastEditableRow; row++) {
      sheet.getCell(`${key}${row}`).dataValidation = {
        type: "list", allowBlank: true, formulae: [`Listas!$${column}$2:$${column}$${lastRow(count)}`],
        // Aviso, no bloqueo: una faena nueva se puede escribir; el resto lo valida la vista previa.
        errorStyle: "warning", showErrorMessage: true, errorTitle: "Valor fuera de la lista", error: "Ese valor no está en la hoja «Listas». La vista previa te dirá si se puede importar.",
      }
    }
  }
  dropdown("A", "C", types.length)
  dropdown("C", "D", brands.length)
  dropdown("D", "G", sites.length)
  dropdown("E", "H", schedules.length)

  const help = workbook.addWorksheet("Instrucciones")
  help.columns = [{ key: "text", width: 110 }]
  for (const line of [
    "Cómo llenar la planilla",
    "• Una fila por equipo, bajo los encabezados de la hoja «Equipos». Obligatorios: Código, Patente, Tipo de equipo, Marca y Faena.",
    "• Patente: formato ABCD-12 o AB-1234. Si el equipo no tiene, escribe «Sin patente»; su patente será igual a su código.",
    "• Tipo de equipo, Marca y Pauta deben ser los de la hoja «Listas». La Marca es de lista cerrada. La pauta debe medirse en la misma unidad que el equipo: la de su tipo, salvo los camiones y tractocamiones, que miden en horas (los de la faena Biodiversa, en kilómetros).",
    "• Faena: usa una de la hoja «Listas» (si ya existe con otro acento o mayúsculas, se usa la existente). Una faena que no existe no se crea sola: sólo quien ve todas las faenas puede crearla, marcando «Crear estas faenas» en la vista previa, y sólo para un equipo nuevo; si no, la fila queda con error. Las faenas nuevas también se crean en Administración › Faenas.",
    "• Lectura inicial: kilómetros u horas del equipo; es opcional. Con la lectura inicial y una preventiva (firmada o declarada) se calcula la próxima mantención; sin preventiva el equipo queda «Sin información de preventiva». Fecha de la lectura: dd-mm-aaaa (si la dejas vacía, hoy).",
    "• Las primeras filas ya traen los vehículos de la flota que aún no están en Mantención: completa su Marca, Pauta y Lectura. Su código, patente, tipo y faena vienen de la flota y no se pueden cambiar aquí.",
    "• Si el código ya existe, la fila actualiza ese equipo: lo que dejes en blanco no se toca. Si el vehículo ya estaba en la flota sin mantención, se incorpora.",
    "• Faena, patente y tipo de un vehículo que ya existe no se cambian con esta planilla: un traslado se hace en la ficha del equipo.",
    "• Para quitarle la pauta a un equipo, escribe «Sin pauta» en la columna Pauta.",
    "• Esta planilla no da de baja ni reactiva equipos, y no cambia la lectura inicial de un equipo que ya tiene registros.",
    `• Hasta ${IMPORT_MAX_ROWS.toLocaleString("es-CL")} filas por archivo. Antes de importar verás una vista previa con las filas válidas y las que traen error.`,
  ]) help.addRow({ text: line })
  help.getRow(1).font = { bold: true, size: 13 }
  help.getColumn("text").alignment = { wrapText: true, vertical: "top" }
  return { base64: await xlsxToBase64(workbook), filename: "plantilla-equipos-mantencion.xlsx" }
}
