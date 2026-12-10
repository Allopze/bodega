import { EQUIPMENT_STATE_LABEL } from "@/lib/mantencion/format"
import { NEXT_THRESHOLD } from "@/lib/mantencion/status"
import type { MantUnit } from "@/lib/mantencion/types"
import type { ReportCell, ReportSheet } from "@/lib/reports/export-module/types"
import { EXCEL_DATE_FORMAT, excelPlainDate } from "@/lib/reports/excel-dates"
import { remainingTone, timingText, type PlanningTone } from "./planning-rules"
import type { PlanningRow, ResolvedCrossFilters } from "./types"

/**
 * Hoja de Planificación del Excel: las mismas columnas y el mismo vocabulario que la tabla «Detalle por equipo» de la
 * pantalla, para UNA unidad (km u horas: la de la pestaña). Módulo PURO (sin base de datos): recibe las filas que ya
 * cargó `loadPlanningTabData`. Una celda vacía es un dato que el equipo no tiene (sin lectura, sin pauta, sin
 * mantención, sin uso para estimar), nunca un cero.
 */

export const PLANNING_SHEET_NAMES: Record<MantUnit, string> = {
  km: "Consolidado por kilómetros",
  h: "Consolidado por horas",
}

/** El hito está por confirmar: ni un hueco ni un número calculado con la regla vieja (UI-PAN-6). */
const TO_CONFIRM = "Por confirmar"

const STATE: Record<PlanningTone, string> = {
  danger: "Vencida",
  warn: "Próxima",
  ok: "Al día",
  muted: "Sin dato",
}

/** La observación dice lo que la pantalla marca con un lápiz, con «Declarada» o con el tooltip de la fecha. */
function observation(row: PlanningRow): string | null {
  const parts: string[] = []
  if (row.manual) parts.push(row.manualReason ? `Salto decidido: ${row.manualReason}` : "Salto decidido por jefatura")
  if (row.milestoneToConfirm) parts.push("Hito por confirmar")
  if (row.declared) parts.push(row.evidence ? `Preventiva declarada (respaldo: ${row.evidence})` : "Preventiva declarada")
  if (row.estimatedDate == null && row.estimateNote) parts.push(`Sin fecha estimada: ${row.estimateNote}`)
  return parts.length > 0 ? parts.join("; ") : null
}

/**
 * `nextThreshold` es el umbral de «Próxima» como fracción (0,15 = 15 %): el ajuste `mant.next_threshold_pct`.
 * Sin él, el estado de la hoja sale con el valor por defecto de `NEXT_THRESHOLD`.
 */
export function planningSheet(
  rows: readonly PlanningRow[],
  unit: MantUnit,
  nextThreshold: number = NEXT_THRESHOLD,
): ReportSheet {
  const symbol = unit === "km" ? "km" : "h"
  // Las lecturas de un horómetro pueden traer decimales; las de un odómetro y los intervalos de la pauta, no.
  const decimals = unit === "h" ? "#,##0.0" : "#,##0"
  const data: ReportCell[][] = rows.map((row) => [
    row.plate || null,
    row.code || null,
    row.typeName || null,
    row.worksiteName,
    row.scheduleName,
    row.frequency,
    excelPlainDate(row.lastDate),
    row.milestoneToConfirm ? TO_CONFIRM : row.programmed,
    row.real,
    row.delta == null ? (row.milestoneToConfirm ? TO_CONFIRM : null) : timingText(row, unit),
    row.current,
    row.next,
    row.remaining,
    excelPlainDate(row.estimatedDate),
    row.dailyUsage,
    // Sin cálculo, la causa de la pantalla («Sin pauta», «Sin lecturas»…), no un «Sin dato» genérico (UI-PAN-4).
    row.remaining == null ? (EQUIPMENT_STATE_LABEL[row.state as keyof typeof EQUIPMENT_STATE_LABEL] ?? "Sin cálculo") : STATE[remainingTone(row, nextThreshold)],
    observation(row),
  ])
  return {
    worksheetName: PLANNING_SHEET_NAMES[unit],
    headers: [
      "Patente", "Código", "Tipo de equipo", "Faena", "Pauta", `Frecuencia (${symbol})`, "Última mantención",
      `Tocaba a los (${symbol})`, `Se hizo a los (${symbol})`, "¿La última fue a tiempo?", `Lectura actual (${symbol})`, `Próxima a los (${symbol})`,
      `Faltan (${symbol})`, "Fecha estimada", `Uso diario (${symbol}/día)`, "Estado", "Observación",
    ],
    rows: data,
    columnFormats: {
      5: "#,##0",
      6: EXCEL_DATE_FORMAT,
      7: "#,##0",
      8: decimals,
      10: decimals,
      11: "#,##0",
      12: decimals,
      13: EXCEL_DATE_FORMAT,
      14: "#,##0.0",
    },
  }
}

/** Las notas de lectura de la pantalla (y la de la selección por equipo) para la hoja «Filtros». */
/**
 * `undated`: cuántas próximas no tienen fecha estimada y quedan fuera de un rango (`PlanningTabData.undated`). Sin él,
 * la nota dice la regla sin el número. `nextThreshold` (fracción) es el umbral de «Próxima» configurado: la nota tiene
 * que citar el mismo número con que la hoja rotula el estado.
 */
export function planningNotes(
  cross: ResolvedCrossFilters,
  unit: MantUnit,
  undated?: number,
  nextThreshold: number = NEXT_THRESHOLD,
): string[] {
  const symbol = unit === "km" ? "km" : "horas"
  const notes = [
    "La pendiente se hace siempre: la próxima mantención es el hito siguiente al que cubrió la última, aunque se haya hecho tarde o antes. Si jefatura decidió hacer el hito siguiente al pendiente (un salto), la columna «Observación» lo indica con su motivo.",
    `«Tocaba a los» es el hito de la pauta que correspondía a la última mantención (guardado al firmarla); «Se hizo a los», la lectura real de ese día. «¿A tiempo?» dice la diferencia en ${symbol} entre ambos puntos; hasta el 1 % del intervalo cuenta como a tiempo. Si el hito está por confirmar, ambas columnas dicen «Por confirmar» hasta que jefatura lo resuelva.`,
    `«Faltan» = próxima − lectura actual (cero o negativo: vencida). «Estado» sigue el semáforo de la pantalla: Vencida (faltan 0 o menos), Próxima (faltan hasta el ${Math.round(nextThreshold * 100)} % del intervalo base) y Al día. Filas ordenadas por lo que falta: lo vencido primero.`,
    "La fecha estimada usa el uso diario de los últimos 30 días (lecturas oficiales del equipo). Es una referencia: no cambia el estado. Sin lecturas suficientes, sin uso o con un uso poco creíble queda vacía y la observación dice por qué.",
    "Una celda vacía es un dato que no existe, no un cero (p. ej. un equipo sin lectura, sin pauta o sin mantención).",
    `Con un rango de fechas, las vencidas entran siempre. Las próximas sin fecha estimada no entran${undated === undefined ? "" : ` (son ${undated})`}.`,
  ]
  if (cross.equipment && !cross.equipment.derivedFrom) {
    notes.push("Como en la pantalla, el equipo elegido con un clic no recorta la hoja: queda completa y sólo se resalta ese equipo en la tabla.")
  }
  return notes
}
