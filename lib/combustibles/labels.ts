/**
 * Diccionarios de etiquetas para los enums del módulo combustibles, en un solo
 * lugar sin `"use client"` para que tanto componentes de UI como server
 * actions (exportaciones XLSX) puedan importarlos.
 *
 * Antes había 3 copias de las etiquetas de estado TAE (tae/page.tsx,
 * tae/[id]/page.tsx, tae/[id]/review-controls.tsx) con una discrepancia real:
 * review-controls.tsx decía `submitted: "Enviada"` mientras las otras dos —y
 * el filtro de la lista— dicen "Recibida". Colapsarlas aquí la resuelve de
 * paso.
 */

/** Misma unión que acepta `Badge`/`MetaBadge` (components/states/state-badge). */
export type BadgeVariant =
  | "default" | "neutral" | "primary" | "success" | "warning" | "signal" | "info" | "danger" | "outline"

export interface FuelLabelMeta {
  label: string
  variant: BadgeVariant
}

export const FUEL_LOAD_STATUS_LABELS: Record<string, FuelLabelMeta> = {
  draft:
  { label: "Borrador",   variant: "default" },
  registered: { label: "Registrado", variant: "primary" },
  reconciled: { label: "Conciliado", variant: "outline" },
  cancelled:  { label: "Anulado",
  variant: "danger" },
}

/**
 * Cómo se pagó un estado de cuenta. Antes era texto libre («Transf.», «transferencia»,
 * «Transferencia»), así que dos pagos del mismo medio no se podían agrupar ni contar por
 * método. El valor guardado es el de esta lista y la etiqueta se pinta con
 * `fuelPaymentMethodLabel`; un registro viejo conserva su texto tal cual.
 */
export const FUEL_PAYMENT_METHODS = ["transferencia", "cheque", "efectivo", "otro"] as const

export type FuelPaymentMethod = (typeof FUEL_PAYMENT_METHODS)[number]

export const FUEL_PAYMENT_METHOD_LABELS: Record<FuelPaymentMethod, string> = {
  transferencia: "Transferencia",
  cheque: "Cheque",
  efectivo: "Efectivo",
  otro: "Otro",
}

export function fuelPaymentMethodLabel(value: string | null | undefined): string {
  if (!value) return "—"
  return FUEL_PAYMENT_METHOD_LABELS[value as FuelPaymentMethod] ?? value
}

export const FUEL_STATEMENT_STATUS_LABELS: Record<string, FuelLabelMeta> = {
  open:
  { label: "Abierto",      variant: "default" },
  partial:  { label: "Pago parcial", variant: "outline" },
  paid:
  { label: "Pagado",       variant: "success" },
  overdue:  { label: "Vencido",
  variant: "danger" },
  cancelled: { label: "Anulado",
  variant: "danger" },
}

/**
 * «Por validar» reemplazó a «Recibida» en el rediseño (2026-10-31): el estado
 * dice qué falta, y es el mismo rótulo en la lista, el filtro y la ficha.
 */
export const TAE_STATUS_LABELS: Record<string, FuelLabelMeta> = {
  submitted: { label: "Por validar", variant: "primary" },
  observed:  { label: "Con observación", variant: "warning" },
  validated: { label: "Validada",  variant: "success" },
  voided:
  { label: "Anulada",   variant: "danger" },
}

/** No existía ningún diccionario para esto — la fuente de la lectura de
 *  medidor salía cruda ("ocr"/"manual"/"import") en la exportación XLSX. */
export const TAE_METER_SOURCE_LABELS: Record<string, string> = {
  ocr: "OCR",
  manual: "Manual",
  import: "Importación",
}

export function fuelLoadStatusLabel(status: string): string {
  return FUEL_LOAD_STATUS_LABELS[status]?.label ?? status
}

export function fuelStatementStatusLabel(status: string): string {
  return FUEL_STATEMENT_STATUS_LABELS[status]?.label ?? status
}

export function taeStatusLabel(status: string): string {
  return TAE_STATUS_LABELS[status]?.label ?? status
}

export function taeMeterSourceLabel(source: string | null): string {
  if (!source) return ""
  return TAE_METER_SOURCE_LABELS[source] ?? source
}
