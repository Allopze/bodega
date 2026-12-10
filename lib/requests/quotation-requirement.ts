/**
 * Regla única de cotizaciones para enviar una solicitud de repuestos o servicios.
 *
 * Hasta el 2026-11-07 la regla («al menos una cotización; con menos de 3, una
 * justificación») vivía copiada en el servidor (`submit-request.ts`) y en tres
 * superficies del cliente, y exigía lo mismo a un filtro de $20.000 que a un
 * motor. La decisión de ese día:
 *
 * - **Repuestos** tiene un umbral configurable (`ops.repuestos.quotation_threshold_clp`).
 *   Hasta ese monto basta una cotización o, sin ninguna, el precio estimado de
 *   todos los ítems. Sobre él vuelve la regla de las 3 cotizaciones o justificación.
 * - **Vía rápida de repuestos:** urgencia crítica con el equipo detenido o con
 *   una OT vinculada permite enviar con menos cotizaciones (incluso sin
 *   ninguna, si hay estimados), pero con la justificación obligatoria.
 *
 * Con los ajustes de negocio (2026-12) hay tres cosas más que la regla recibe y
 * que antes eran constantes:
 *
 * - **El mínimo de cotizaciones** (`purchasing.quotation.min_count`, default 3).
 * - **El umbral de servicios** (`purchasing.quotation.services_threshold_clp`,
 *   default 0). Antes servicios no tenía umbral: `0` conserva esa conducta
 *   («el monto nunca exime»); subirlo deja que un servicio barato se envíe con
 *   lo estimado, igual que un repuesto.
 * - **La vía rápida es sólo de repuestos**: por eso `allowFastPath` existe y es
 *   `false` para servicios. Cuando no se informa se deduce del umbral
 *   (`thresholdClp === null` = la regla legada de servicios, sin vía rápida ni
 *   umbral), para que los llamadores antiguos no cambien de conducta.
 *
 * Es pura y no lee la base: el servidor la evalúa dentro de la transacción de
 * envío con los datos bloqueados y los ajustes leídos con el `tx`, y el cliente
 * con lo que tiene en pantalla sólo para avisar antes.
 */

import { formatCLP } from "@/lib/utils"

export type QuotationRequirementReason =
  /** Ni cotización ni precio estimado en todos los ítems. */
  | "no_quotation_or_estimate"
  /** Sobre el umbral (o servicios) sin cotización alguna. */
  | "needs_quotation"
  /** Menos cotizaciones que el mínimo configurado, sin justificación. */
  | "needs_three"
  /** Vía rápida usada sin justificación. */
  | "needs_justification"

/** Mínimo de cotizaciones con el que la plataforma operaba antes del ajuste. */
export const DEFAULT_MIN_QUOTATIONS = 3

export interface QuotationRequirementInput {
  /** Totales de las cotizaciones vigentes (pendientes) de la solicitud. */
  quotationTotals: readonly number[]
  /** Σ cantidad × precio estimado; `null` si algún ítem no tiene precio. */
  estimatedTotal: number | null
  /**
   * Umbral en CLP del tipo de solicitud. `0` = el monto nunca exime. `null` =
   * regla legada sin umbral ni vía rápida (el caso de servicios previo al ajuste).
   */
  thresholdClp: number | null
  /**
   * Cotizaciones exigidas para enviar sin justificación
   * (`purchasing.quotation.min_count`). Default 3.
   */
  minQuotations?: number
  /**
   * ¿La solicitud puede usar la vía rápida? Sólo repuestos. Default: sí, salvo
   * que `thresholdClp` sea `null` (regla legada de servicios).
   */
  allowFastPath?: boolean
  urgency: string
  /** La vía rápida cubre la solicitud (ver `fastPathCoversRequest`). */
  fastPathEligible: boolean
  /** La solicitud trae notas (la justificación vive en las notas generales). */
  hasJustification: boolean
}

export type QuotationRequirementResult =
  | { ok: true }
  | { ok: false; reason: QuotationRequirementReason }

const OK: QuotationRequirementResult = { ok: true }

/** «1 cotización» / «3 cotizaciones», para que los mensajes no digan «1 cotizaciones». */
function quotationCountLabel(count: number): string {
  return count === 1 ? "1 cotización" : `${count} cotizaciones`
}

/** Un mínimo fuera de rango o corrupto no deja la regla sin mínimo: cae al default. */
function normalizeMinQuotations(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value < 1) return DEFAULT_MIN_QUOTATIONS
  return Math.trunc(value)
}


/** Σ cantidad × precio estimado, o `null` si no hay ítems o a alguno le falta el precio. */
export function estimatedRequestTotal(
  items: ReadonlyArray<{ quantity: number; estimatedUnitPrice: number | null | undefined }>,
): number | null {
  if (items.length === 0) return null
  let total = 0
  for (const item of items) {
    const price = item.estimatedUnitPrice
    if (price == null || !Number.isFinite(price) || !Number.isFinite(item.quantity)) return null
    total += item.quantity * price
  }
  return total
}

/**
 * ¿La vía rápida cubre la solicitud entera?
 *
 * La vía rápida la habilita un ítem con una OT vinculada o con un equipo que no
 * está operativo, pero no puede arrastrar a los demás: una línea barata de una OT
 * no exime del umbral a otra línea de $2.000.000 sin OT. Cubre la solicitud sólo
 * si todos los ítems son de vía rápida, o si los que no lo son suman, por sí
 * solos, un monto estimado conocido bajo el umbral (los que están sobre él
 * siguen exigiendo sus cotizaciones). Sin umbral (servicios) o con umbral 0 los
 * ítems fuera de la vía rápida nunca quedan bajo él.
 */
export function fastPathCoversRequest(
  items: ReadonlyArray<{
    quantity: number
    estimatedUnitPrice: number | null | undefined
    /** Ítem con OT vinculada abierta o con equipo no operativo. */
    fastPath: boolean
  }>,
  thresholdClp: number | null,
): boolean {
  if (!items.some((item) => item.fastPath)) return false
  const rest = items.filter((item) => !item.fastPath)
  if (rest.length === 0) return true
  if (thresholdClp === null || thresholdClp <= 0) return false
  const restTotal = estimatedRequestTotal(rest)
  return restTotal !== null && restTotal <= thresholdClp
}

export function evaluateQuotationRequirement(input: QuotationRequirementInput): QuotationRequirementResult {
  const totals = input.quotationTotals.filter((total) => Number.isFinite(total))
  const minQuotations = normalizeMinQuotations(input.minQuotations)
  // Sin umbral no se informa la vía rápida: es la regla legada de servicios.
  const allowFastPath = input.allowFastPath ?? input.thresholdClp !== null
  const thresholdClp = input.thresholdClp

  // Con cotizaciones manda la mayor: es el compromiso más caro que se está
  // pidiendo aprobar. Sin ellas, lo que estimó quien pide.
  const amount = totals.length > 0 ? Math.max(...totals) : input.estimatedTotal

  // El umbral exime a repuestos y servicios por igual; 0 = nunca exime.
  if (thresholdClp !== null && thresholdClp > 0 && amount !== null && amount <= thresholdClp) return OK

  if (totals.length === 0 && input.estimatedTotal === null) {
    // Pedir el estimado sólo destraba el envío si la regla lo admite como
    // salida: en repuestos sí (el precio estimado reemplaza a la cotización) y
    // en servicios sólo cuando hay un umbral que pueda eximirlos.
    const estimateHelps = allowFastPath || (thresholdClp !== null && thresholdClp > 0)
    return { ok: false, reason: estimateHelps ? "no_quotation_or_estimate" : "needs_quotation" }
  }
  if (totals.length >= minQuotations) return OK

  const fastPath = allowFastPath && input.urgency === "critical" && input.fastPathEligible
  if (totals.length === 0 && !fastPath) return { ok: false, reason: "needs_quotation" }
  if (!input.hasJustification) return { ok: false, reason: fastPath ? "needs_justification" : "needs_three" }
  return OK
}

/** Mensaje en español para el motivo; el mismo en servidor y cliente. */
export function quotationRequirementMessage(
  reason: QuotationRequirementReason,
  thresholdClp: number | null,
  minQuotations: number = DEFAULT_MIN_QUOTATIONS,
): string {
  const over = thresholdClp != null && thresholdClp > 0 ? `Sobre ${formatCLP(thresholdClp)} ` : null
  const minimum = normalizeMinQuotations(minQuotations)
  switch (reason) {
    case "no_quotation_or_estimate":
      return "Adjunta al menos una cotización o indica el precio unitario estimado de todos los ítems."
    case "needs_quotation":
      return over
        ? `${over}se necesita al menos una cotización adjunta.`
        : "Adjunta al menos una cotización antes de enviar la solicitud."
    case "needs_three":
      return over
        ? `${over}se ${minimum === 1 ? "requiere" : "requieren"} ${quotationCountLabel(minimum)}. Si no es posible, agrega una justificación en las notas de la solicitud.`
        : `Se ${minimum === 1 ? "requiere" : "requieren"} al menos ${quotationCountLabel(minimum)}. Si no es posible, agrega una justificación en las notas de la solicitud.`
    case "needs_justification":
      return "Urgencia crítica con el equipo detenido o en una OT: puedes enviar con menos cotizaciones de las exigidas, pero debes justificarlo en las notas de la solicitud."
  }
}
