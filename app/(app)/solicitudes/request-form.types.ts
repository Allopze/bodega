/**
 * Shared types for the request form and its sub-components.
 */

import type { RequestVehicleOption } from "@/lib/services/request-vehicle-options"

// ── External option types (passed as props from the server page) ──────────────

export interface ProductOption {
  id:              string
  sku:             string
  name:            string
  isEpp:           boolean
  /** Servicio: se solicita sin precio y su costo se registra al facturarlo. */
  isService:       boolean
  /** El ítem se pide para una persona concreta (vacunas, exámenes). */
  requiresWorker:  boolean
  /** Familia de equipos que atiende el servicio ('monogas', 'alcotest'). */
  equipmentKind:   string | null
  serviceSubjectKind?: string | null
  unitOfMeasure:   string
  categoryName:    string
  referencePrice:  number | null
  isInactive?:     boolean
  familyId:        string | null
  preferredSupplierId: string | null
  attributes:      { id: string; name: string; type: string; isRequired: boolean; options: string | null; drivesQuantity: boolean }[]
}

/**
 * Repuesto del catálogo que el buscador de «Solicitud de repuestos» ofrece
 * (`lib/services/spare-parts-catalog`). Es un tipo aparte de `ProductOption`: un
 * repuesto no tiene atributos, tallas ni colaborador, y sus datos propios (N° de
 * parte, marca, a qué equipos se compró) no caben en el producto general.
 */
export interface SparePartOption {
  id:             string
  sku:            string
  name:           string
  partNumber:     string | null
  partBrand:      string | null
  unitOfMeasure:  string
  /** Precio con el proveedor preferido o, si no tiene, el último conocido: precarga el precio estimado. */
  lastPrice:      number | null
  /** Precio orientativo de la ficha: precarga el estimado sólo cuando no hay `lastPrice`. */
  referencePrice?: number | null
  preferredSupplierId: string | null
  /** Equipos (dentro del alcance de quien pide) para los que ya se compró: sube en el buscador. */
  purchasedForVehicleIds: string[]
  /** Desactivado después de pedirse: se ve en la solicitud, pero no se ofrece en el buscador. */
  isInactive?:    boolean
}

export interface WorksiteOption {
  id: string
  name: string
}

export interface SupplierOption {
  id:   string
  name: string
}

/** Instrumento del registro que un servicio puede atender. */
export interface EquipmentOption {
  id:         string
  code:       string
  name:       string
  kind:       string
  worksiteId: string
}

/** Equipo de flota del selector «Equipo de flota», con sus OT abiertas. */
export type VehicleOption = RequestVehicleOption

export interface WorkerOption {
  id:         string
  firstName:  string
  lastName:   string
  rut?:       string | null
  sizeTop:    string | null
  sizeBottom: string | null
  sizeShoe:   string | null
  sizeGloves: string | null
  sizeHelmet: string | null
}

export interface EditRequest {
  id:          string
  code:        string
  worksiteId:  string
  requestType: string
  urgency:     string
  deliveryMode?: string | null
  requiredDate: string | null
  status:      string
  notes:       string | null
  items:       EditItem[]
  /** Calculado en el servidor: dueño o `requests:delete`, y estado borrable. */
  canDelete?:  boolean
  /**
   * Calculado en el servidor (A7): quien puede cancelarla, que incluye a quienes resuelven, compran o aprueban la nota de
   * pedido de la que nace. Sin este dato el formulario usa la regla general (`requests:create` o `view_all`).
   */
  canCancel?:  boolean
  /** Para quien NO puede cancelarla y la solicitud nace de una nota de pedido: quién sí puede (el botón no se ofrece). */
  cancelHint?: string | null
}

export interface EditItem {
  id:                  string
  updatedAt?:          string
  productId:           string | null
  productNameFree:     string | null
  quantity:            number
  unitOfMeasure:       string
  urgency:             string
  suggestedSupplierId: string | null
  supplierHint:        string | null
  notes:               string | null
  status:              string
  /** Colaborador del ítem (EPP nominado, vacunas). */
  workerId:            string | null
  workerName:          string | null
  /** Equipo del registro (mantención de monogás, calibración de alcotest). */
  equipmentCode:       string | null
  equipmentLabel:      string | null
  emergencyResourceId?: string | null
  emergencyResourceLabel?: string | null
  /** Equipo de flota y OT vinculados (repuestos/servicios), con su etiqueta ya resuelta. */
  vehicleId?:          string | null
  vehicleLabel?:       string | null
  workOrderId?:        string | null
  workOrderFolio?:     string | null
  /** Línea de la nota de pedido que el ítem compra (ADR mantención 0001); sólo con OT. */
  partsNoteItemId?:    string | null
  estimatedUnitPrice?: number | null
  attributes:          { attributeId: string | null; attributeName: string; value: string }[]
}

// ── Internal item state ───────────────────────────────────────────────────────

export interface ItemRow {
  _key:                string
  id?:                 string
  updatedAt?:          string
  status?:             string
  productId:           string | null
  productNameFree:     string
  quantity:            string
  unitOfMeasure:       string
  urgency:             string
  suggestedSupplierId: string
  supplierHint:        string
  notes:               string
  attributes:          AttrRow[]
  variantQuantities:   Record<string, number>
  workerId:            string
  workerName:          string
  /** Código interno del equipo; el registro lo da de alta si no lo tenía. */
  equipmentCode:       string
  equipmentLabel:      string
  emergencyResourceId?: string
  emergencyResourceLabel?: string
  /** Equipo de flota (`fuel_vehicles.id`); vacío = «otro equipo» con los campos libres. */
  vehicleId:           string
  vehicleLabel:        string
  /** OT abierta de ese equipo; sólo con `vehicleId`. */
  workOrderId:         string
  workOrderFolio:      string
  /**
   * Línea de la nota de pedido del mecánico que el ítem compra (`?np=`). Viaja oculta:
   * con ella el equipo y la OT no se pueden cambiar, porque la línea es de esa OT.
   */
  partsNoteItemId?:    string
  /** Precio unitario estimado en CLP, tal como se escribe ("" = sin indicar). */
  estimatedUnitPrice:  string
  isEpp:               boolean
  productName:         string
  showAttrs:           boolean
  cotizaciones:        PendingCotizacion[]
  /** Brecha de EPP que originó un ítem precargado; reserva su cupo al crear. */
  replenishmentGapKey?: string
  // Equipment data — only used by quotation types (repuestos/servicios).
  // Persisted as request item attributes via {REPUESTO,SERVICE}_ATTRIBUTE_NAMES.
  partNumber:          string
  location:            string
  equipmentName:       string
  patent:              string
  brand:               string
  model:               string
}

/**
 * Ítem con el que se abre el creador: sugerencia de reposición de EPP
 * (`?reposicion=1`) o copia de otra solicitud (`?desde=`).
 */
export interface PrefillItem {
  productId:            string | null
  productNameFree:      string
  quantity:             number
  unitOfMeasure:        string
  urgency:              string
  notes:                string
  workerId?:            string | null
  workerName?:          string | null
  equipmentCode?:       string | null
  equipmentLabel?:      string | null
  emergencyResourceId?: string | null
  emergencyResourceLabel?: string | null
  suggestedSupplierId?: string | null
  supplierHint?:        string | null
  /** Equipo de flota y OT con los que se abre el creador (`?ot=`, `?vehiculo=` o copia). */
  vehicleId?:           string | null
  vehicleLabel?:        string | null
  workOrderId?:         string | null
  workOrderFolio?:      string | null
  /** Línea de la nota de pedido que el ítem compra (`?np=`); sólo con `workOrderId`. */
  partsNoteItemId?:     string | null
  estimatedUnitPrice?:  number | null
  replenishmentGapKey?: string
  /** Atributos ya cargados (copia de otra solicitud), por nombre y valor. */
  attributes?:          { attributeId: string | null; attributeName: string; value: string }[]
}

export interface PendingCotizacion {
  _id:       string
  file:      File
  fileName:  string
  fileSize:  number
  // LOG-9/UX-3: mismos 3 campos que el panel de selección exige — sin esto,
  // toda cotización subida desde el formulario llegaba como "Proveedor sin
  // nombre · $0" y no se podía comparar para elegir ganadora.
  totalAmount:      string
  supplierId:       string
  supplierNameFree: string
}

export interface AttrRow {
  attributeId:   string | null
  attributeName: string
  value:         string
  isRequired:    boolean
  type:          string
  options:       string[]
  /** Su valor es la cantidad del ítem; el campo Cantidad pasa a ser de lectura. */
  drivesQuantity: boolean
}
