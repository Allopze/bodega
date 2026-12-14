export interface OcDetailItem {
  id: string
  requestItemId: string | null
  productId: string | null
  productNameFree: string | null
  quantity: number
  unitOfMeasure: string
  /** `null` means the service cost is still pending; it is not a zero-price line. */
  unitPrice: number | null
  subtotal: number | null
  notes: string | null
  /** Instrumento y colaborador del ítem de origen, cuando el servicio los nombra. */
  equipmentLabel: string | null
  workerName: string | null
  /** Equipo de flota y OT de mantención para los que se pidió el repuesto o servicio. */
  vehicleLabel?: string | null
  workOrderFolio?: string | null
  /** Sólo en una OC en borrador cuya línea hay que catalogar antes de emitirla: lo que la hoja «Catalogar» necesita. */
  catalogLine?: { requestId: string; requestCode: string; vehicleId: string | null; requestedPartNumber: string | null } | null
  /** Traza del costo registrado a posteriori: cuándo y quién. */
  costRecordedAt: string | null
  costRecordedByName: string | null
}

export interface OcDetailOrder {
  code: string
  status: string
  netAmount: number
  taxAmount: number
  totalAmount: number
  paymentTerms: string | null
  estimatedDelivery: string | null
  notes: string | null
  items: OcDetailItem[]
  worksite: { name: string } | null
  supplier: { name: string } | null
}
