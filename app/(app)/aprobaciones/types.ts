"use client"

import type { ServerListFilterOption } from "@/components/ui/server-list-filters"
import { URGENCY_OPTIONS as CANONICAL_URGENCY_OPTIONS, URGENCY_LABELS } from "@/lib/urgency-labels"

export const URGENCY_OPTIONS: ServerListFilterOption[] = CANONICAL_URGENCY_OPTIONS.map((o) => ({ value: o.value, label: o.label }))


// Re-export del diccionario canónico (lib/request-types.ts) en vez de una copia
// local: la copia sólo tenía epp/otro —los tipos que esta cola atiende— pero ya
// había divergido en el label ("Otro" acá, "Otros" en /solicitudes) para el
// mismo estado. Un diccionario por pantalla es el mecanismo exacto que produjo
// A-8/H-1.
export { REQUEST_TYPE_LABELS, REQUEST_TYPE_VARIANTS } from "@/lib/request-types"

export const URGENCY_LABEL: Record<string, string> = URGENCY_LABELS

export interface ApprovalAttribute {
  attributeName: string
  value:         string
}

export interface ApprovalItem {
  id:                    string
  productName:           string
  productSku:            string | null
  quantity:              number
  unitOfMeasure:         string
  urgency:               string
  requiredDate:          string | null
  notes:                 string | null
  status:                string
  attributes:            ApprovalAttribute[]
  suggestedSupplierName?: string | null
  supplierHint?:         string | null
  /**
   * SRE-10 (M23, D40): cuánto hay de este producto en la bodega de la faena de la solicitud, SÓLO la
   * cantidad agregada (lectura sin bloqueo, `readStockGlance`): el aprobador la ve aunque no tenga
   * `warehouse:view_stock`, porque no abre ubicación, kárdex ni valor. `null`/ausente = no hay stock
   * (o el producto no es físico de catálogo): no hay nada que decir.
   */
  stockAvailable?:       number | null
}

export interface ApprovalRequest {
  id:              string
  code:            string
  requestType:     string
  worksiteId:      string
  worksiteName:    string
  requesterName:   string
  requestUrgency:  string
  submittedAt:     string | null
  /**
   * Días civiles (Chile) desde el envío, calculados en SQL con la misma fórmula
   * que el gráfico de antigüedad y el filtro `?antiguedad=` (ver `queue-age.ts`).
   * `null` si la solicitud no tiene fecha de envío.
   */
  ageDays:         number | null
  deliveryMode:    "via_oficina" | "directo_faena"
  pendingItems:    ApprovalItem[]
  pendingCount:    number
}

/** ADQ-05 · solicitud de repuestos/servicios que espera que se elija una cotización. */
export interface QuotationPendingRequest {
  id:            string
  code:          string
  requestType:   string
  worksiteName:  string
  itemCount:     number
  /** Días desde que se envió; `null` si no hay fecha de envío. */
  ageDays:       number | null
}
