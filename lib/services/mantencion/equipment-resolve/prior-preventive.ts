/** Preventiva declarada anterior a la plataforma: validación y respaldo. */

import { formatNumber, formatReading } from "@/lib/mantencion/format"
import { serviceOfMilestone } from "@/lib/mantencion/milestones"
import type { MantUnit } from "@/lib/mantencion/types"
import { formatDate } from "@/lib/utils"
import { type FieldErrors } from "./types"

const PLAIN_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

export function isRealDate(value: string): boolean {
  const match = PLAIN_DATE.exec(value)
  if (!match) return false
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

export interface PriorPreventiveInput {
  date: string | null
  reading: number | null
  intervalValue: number | null
  /**
   * El hito que cubrió (UI-PAN-6): la lectura nominal, múltiplo de la base de la pauta (400.000, no 414.394), cuyo servicio es
   * `intervalValue`. Una declaración nueva o editada lo exige; sin él (`undefined` o `null`) sólo vale una declaración que no
   * cambió y ya estaba por confirmar (`plan.allowMissingMilestone`).
   */
  milestone?: number | null
  evidence: string | null
}

export interface ResolvedPriorPreventive {
  date: string
  reading: number
  intervalValue: number
  /** `null` = por confirmar (sólo una declaración anterior a los hitos que no cambió). */
  milestone: number | null
  evidence: string
}

/** Textos de relleno que no son un respaldo, aunque no estén vacíos. */
const EVIDENCE_PLACEHOLDERS = new Set(["-", "--", "?", "x", "no", "na", "n/a", "s/r", "sr", "s/n", "sin", "sin respaldo", "no tiene", "pendiente", "ninguno", "nada"])

/**
 * ¿El respaldo es una referencia verificable? Un número de orden de trabajo o de factura siempre
 * lleva un número: sin dígitos, o si es un relleno conocido («S/R», «N/A», «-»…), no sirve.
 */
export function isEvidenceReference(text: string | null | undefined): boolean {
  const value = (text ?? "").trim()
  if (!value || EVIDENCE_PLACEHOLDERS.has(value.toLowerCase())) return false
  return /\d/.test(value)
}

export const EVIDENCE_REFERENCE_MESSAGE = "El respaldo tiene que ser un número de orden de trabajo o de factura (por ejemplo, «OT 35513» o «Factura 9876»)."

/**
 * La última preventiva anterior a la plataforma, DECLARADA por jefatura con su respaldo (Trinorma,
 * decisión del usuario del 2026-11-21, opción A). Reglas del servidor, no sólo del formulario:
 * - van las cuatro: fecha, lectura, servicio de la pauta y respaldo (orden de trabajo o factura);
 * - necesita la lectura inicial: la fecha no puede ser posterior a la de esa lectura ni futura, y la
 *   lectura no puede pasar de la inicial. Un equipo SIN lectura inicial pero con registros vigentes (ya
 *   no se puede fijar una, EQN-1) se valida contra su primer registro vigente: ni la fecha ni la lectura
 *   pueden ser posteriores a las de ese registro. Sin lectura inicial ni registros, se exige la lectura;
 * - el servicio tiene que existir en la pauta vigente del equipo.
 * Todo vacío = borrarla.
 */
export function resolvePriorPreventive(
  input: PriorPreventiveInput,
  plan: {
    initialReading: number | null
    initialReadingDate: string | null
    hasSchedule: boolean
    intervals: readonly number[]
    /** Primer registro vigente del equipo: sólo se mira si NO hay lectura inicial. */
    firstActiveRecord?: { date: string; reading: number } | null
    /** Unidad del equipo, para escribir las lecturas con su unidad en los mensajes. */
    unit?: MantUnit | null
    /** El servicio de la declaración guardada: sigue valiendo aunque la pauta se haya republicado sin él. */
    storedInterval?: number | null
    /** La pauta es cíclica (para saber qué servicio le toca a un hito). */
    cyclic?: boolean
    /** La declaración guardada no cambió y su hito está por confirmar: guardar otra cosa de la ficha no obliga a resolverlo. */
    allowMissingMilestone?: boolean
  },
  today: string,
): { value: ResolvedPriorPreventive | null; errors: FieldErrors } {
  const errors: FieldErrors = {}
  const evidence = input.evidence?.trim() ?? ""
  if (!input.date && input.reading === null && input.intervalValue === null && !evidence) return { value: null, errors }

  if (!input.date) errors.priorPreventiveDate = "Indica la fecha de la preventiva."
  else if (!isRealDate(input.date)) errors.priorPreventiveDate = "La fecha de la preventiva no es válida."
  else if (input.date > today) errors.priorPreventiveDate = "La fecha de la preventiva no puede ser futura."
  if (input.reading === null) errors.priorPreventiveReading = "Indica la lectura de la preventiva."
  else if (!Number.isFinite(input.reading) || input.reading < 0 || input.reading > 99_999_999) {
    errors.priorPreventiveReading = "Escribe una lectura válida: un número que no sea negativo."
  }
  if (input.intervalValue === null) errors.priorPreventiveInterval = "Indica qué servicio de la pauta fue."
  if (!evidence) errors.priorPreventiveEvidence = "Indica el respaldo: número de orden de trabajo o de factura."
  else if (evidence.length > 120) errors.priorPreventiveEvidence = "El respaldo es demasiado largo (máximo 120 caracteres)."
  else if (!isEvidenceReference(evidence)) errors.priorPreventiveEvidence = EVIDENCE_REFERENCE_MESSAGE

  const readingText = (value: number) => (plan.unit ? formatReading(value, plan.unit) : formatNumber(value))
  const hasInitial = plan.initialReading !== null && !!plan.initialReadingDate
  if (hasInitial) {
    if (!errors.priorPreventiveDate && input.date && input.date > (plan.initialReadingDate as string)) {
      errors.priorPreventiveDate = `La fecha de la preventiva no puede ser posterior a la de la lectura inicial (${formatDate(plan.initialReadingDate as string)}).`
    }
    if (!errors.priorPreventiveReading && input.reading !== null && input.reading > (plan.initialReading as number)) {
      errors.priorPreventiveReading = `La lectura de la preventiva no puede ser mayor que la lectura inicial (${readingText(plan.initialReading as number)}).`
    }
  } else if (plan.firstActiveRecord) {
    // Sin lectura inicial pero con registros: la declarada tiene que ser anterior a lo que la plataforma ya registró.
    const first = plan.firstActiveRecord
    if (!errors.priorPreventiveDate && input.date && input.date > first.date) {
      errors.priorPreventiveDate = `La fecha de la preventiva no puede ser posterior a la del primer registro del equipo (${formatDate(first.date)}).`
    }
    if (!errors.priorPreventiveReading && input.reading !== null && input.reading > first.reading) {
      errors.priorPreventiveReading = `La lectura de la preventiva no puede ser mayor que la del primer registro del equipo (${readingText(first.reading)}).`
    }
  } else {
    errors.priorPreventiveDate ??= "Primero indica la lectura inicial: la preventiva declarada no puede ser posterior a ella."
  }
  if (!plan.hasSchedule) errors.priorPreventiveInterval ??= "Asigna una pauta: el servicio tiene que existir en ella."
  else if (input.intervalValue !== null && !plan.intervals.includes(input.intervalValue) && input.intervalValue !== plan.storedInterval) {
    errors.priorPreventiveInterval = `Ese servicio no existe en la pauta del equipo (${plan.intervals.join(", ")}).`
  }
  // El hito (UI-PAN-6): lo que cubrió la preventiva, no la lectura. Es un dato guardado, jamás se deduce de la lectura redondeada.
  const milestone = input.milestone ?? null
  if (milestone === null) {
    if (!plan.allowMissingMilestone) errors.priorPreventiveMilestone = "Indica qué hito cubrió esa preventiva (por ejemplo, el de 400.000 km)."
  } else if (!Number.isInteger(milestone) || milestone <= 0) {
    errors.priorPreventiveMilestone = "El hito tiene que ser un número entero mayor que cero."
  } else if (plan.hasSchedule && plan.intervals.length > 0) {
    const base = Math.min(...plan.intervals)
    if (milestone % base !== 0) errors.priorPreventiveMilestone = `El hito tiene que ser un múltiplo de ${plan.unit ? formatReading(base, plan.unit) : formatNumber(base)}, el intervalo base de la pauta.`
    else if (input.intervalValue !== null && plan.intervals.includes(input.intervalValue) && serviceOfMilestone(plan.intervals, plan.cyclic, milestone) !== input.intervalValue) {
      errors.priorPreventiveMilestone = `El hito de ${plan.unit ? formatReading(milestone, plan.unit) : formatNumber(milestone)} no corresponde al servicio de ${plan.unit ? formatReading(input.intervalValue, plan.unit) : formatNumber(input.intervalValue)}.`
    }
  }
  if (Object.keys(errors).length > 0) return { value: null, errors }
  return { value: { date: input.date as string, reading: input.reading as number, intervalValue: input.intervalValue as number, milestone, evidence }, errors }
}
