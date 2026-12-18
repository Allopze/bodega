import { addDaysToPlainDate, formatDate } from "@/lib/utils"

/**
 * Corte de los formularios de Google (decisión del usuario, 2026-11-22): la plataforma reemplaza a los
 * Forms desde el **01-12-2026**, el día de la auditoría Trinorma.
 *
 * - Antes del corte, los trabajos que no pasaron por una OT se cuentan desde el historial de formularios
 *   (`mant_historical_records`).
 * - Desde el corte, se cuentan desde los registros firmados en la plataforma (`mant_records` sin una OT que
 *   cuente: sin OT, o con la OT anulada o sin ingreso a taller; ver `recordCountsOnItsOwnSql`).
 * - Las OT de la plataforma cuentan siempre: nunca estuvieron en los Forms.
 *
 * Así el Panel no cuenta dos veces un trabajo que se cargó en el formulario y en la app durante la
 * transición, sin tener que cruzar fila por fila. Una respuesta de Forms posterior al corte se guarda en el
 * historial (es evidencia), pero no entra en las cifras.
 *
 * Es una constante a propósito: moverla cambia cifras ya informadas, así que pasa por un commit y no por
 * un parámetro editable.
 */
export const FORMS_CUTOVER_DATE = "2026-12-01"

/** Último día en que el historial de formularios cuenta en las cifras (`YYYY-MM-DD`). */
export const FORMS_LAST_COUNTED_DATE = addDaysToPlainDate(FORMS_CUTOVER_DATE, -1)

/** El trabajo de esa fecha (`YYYY-MM-DD`) se cuenta desde el historial de formularios. */
export function countsFromForms(date: string): boolean {
  return date < FORMS_CUTOVER_DATE
}

/** El trabajo de esa fecha (`YYYY-MM-DD`) se cuenta desde los registros de la plataforma. */
export function countsFromPlatform(date: string): boolean {
  return date >= FORMS_CUTOVER_DATE
}

/**
 * Aviso de las respuestas de Forms del corte en adelante: se guardan en el historial, pero no cuentan.
 * Lo comparten la vista previa del importador (cliente) y el mensaje de la carga (servidor).
 */
export function cutoverNotice(count: number): string {
  return `${count === 1 ? "1 respuesta es" : `${count} respuestas son`} del ${formatDate(FORMS_CUTOVER_DATE)} o posteriores: quedan en el historial, pero no cuentan en el Panel; desde esa fecha cuentan los registros firmados en la plataforma.`
}

/**
 * El período mide al menos un día en que los formularios aún contaban (`from <= FORMS_LAST_COUNTED_DATE`). Es el único
 * criterio con que el Panel, su libro y el informe impreso deciden mostrar lo de los formularios: la nota del corte, el
 * «Checklist de pauta» y la sección de pautas y hallazgos importados. Un período entero desde el corte no tiene nada de
 * eso que decir, y mostrarlo sólo deja cifras vacías («Sin dato») y una nota sobre algo que ya pasó (SIM-PAN-2).
 *
 * Sólo mira el inicio: el término del período nunca antecede al inicio, así que no hace falta.
 *
 * RETIRO (sugerido: 2027-06-01): desde esa fecha el período por defecto («este mes») y la ventana de seis meses de los
 * gráficos ya no alcanzan noviembre de 2026, y sólo un rango elegido a mano llega a los formularios. Entonces conviene
 * revisar si el historial importado se sigue consultando; si no, se borran este helper, `formsCutoverNote`, el cargador
 * `loadScheduleCompliance` y la sección «Pautas y hallazgos de formularios» junto con sus usos. El rango máximo es de
 * cinco años, así que ningún período futuro queda fuera por sí solo: es una decisión de producto, no un vencimiento.
 */
export function periodIncludesForms(period: { from: string }): boolean {
  return period.from <= FORMS_LAST_COUNTED_DATE
}

/**
 * UI-PAN-2: los registros firmados en la plataforma cuentan desde el corte; antes, los formularios importados. Se dice
 * sólo si la pestaña muestra datos de AMBOS lados del corte (el período empieza antes del último día de formularios y
 * termina después del corte). Un período todo de un lado no lo necesita, y el aviso no se repite en cada pestaña.
 */
export function formsCutoverNote(period: { from: string; to: string }): string | null {
  if (!periodIncludesForms(period) || period.to < FORMS_CUTOVER_DATE) return null
  return `Hasta el ${formatDate(FORMS_LAST_COUNTED_DATE)} cuentan los formularios importados; desde el ${formatDate(FORMS_CUTOVER_DATE)}, los registros firmados en la plataforma. Un registro firmado antes de esa fecha se ve en Registros, no aquí.`
}

/**
 * Resumen de una línea de qué cuenta y desde cuándo, para la sección «Trabajos de mantención» del Panel y su nota. Un
 * período entero desde el corte no menciona los formularios (`null` = nada que decir sobre ellos).
 */
export function formsCutoverDefinition(period: { from: string }): string | null {
  if (!periodIncludesForms(period)) return null
  return `Hasta el ${formatDate(FORMS_LAST_COUNTED_DATE)} cuentan los formularios; desde el ${formatDate(FORMS_CUTOVER_DATE)}, los registros firmados en la plataforma.`
}
