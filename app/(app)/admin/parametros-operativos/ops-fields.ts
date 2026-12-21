import type { NumberRange } from "../parametros/number-field"

/**
 * Los campos numéricos de Parámetros operativos y su rango. La acción los valida uno por uno para
 * devolver todos los errores a la vez, y el formulario los usa para la ayuda y para `min`/`max`.
 *
 * El servicio (`updateOperationalSettings`, `lib/services/system-settings.ts`) sigue validando el mismo
 * rango como última defensa: si cambia allá, cambia aquí.
 */
export const OPS_NUMBER_FIELDS = {
  exportMaxRows: { min: 100, max: 100_000 },
  mantencionFindingWithoutOtDays: { min: 1, max: 60 },
  notificationRetentionDays: { min: 7, max: 3650 },
  feedbackAttachmentMaxMb: { min: 1, max: 20 },
  pdtpEvidenceMaxMb: { min: 1, max: 100 },
  pdtpEvidenceRetentionDays: { min: 30, max: 3650 },
} as const satisfies Record<string, NumberRange>

export type OpsNumberField = keyof typeof OPS_NUMBER_FIELDS

/** Unidad de cada campo, para el mensaje de rango fuera de límites. */
export const OPS_NUMBER_UNITS: Partial<Record<OpsNumberField, string>> = {
  exportMaxRows: "filas",
  mantencionFindingWithoutOtDays: "días",
  notificationRetentionDays: "días",
  feedbackAttachmentMaxMb: "MB",
  pdtpEvidenceMaxMb: "MB",
  pdtpEvidenceRetentionDays: "días",
}

export const PURCHASE_FIELDS = {
  purchasingClpTolerance: { min: 0, max: 100_000 },
  repuestosQuotationThresholdClp: { min: 0, max: 50_000_000 },
} as const satisfies Record<string, NumberRange>
