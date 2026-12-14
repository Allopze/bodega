/**
 * Request Module Config — parametriza la diferencia entre repuestos y servicios.
 *
 * Cada módulo (repuestos, servicios) provee una config de este tipo.
 * El factory en request-service.ts la usa para generar las funciones compartidas.
 */

import type { Session } from "next-auth"
import type { Permission } from "@/modules/permissions"
import type { repuestoQuotations, serviceQuotations } from "@/db/schema"

/** Attribute names map: field name on RequestItemInput → display label */
export type AttributeNamesMap = Partial<Record<keyof RequestItemInput, string>>

// ── Storage helpers config ────────────────────────────────────────────────────

export interface StorageConfig {
  /** Directory where files are stored (e.g. resolveRepuestosDir()) */
  dir: () => string
  /** Create a relative storage path from a safe file name */
  createPath: (storageName: string) => string
  /** Resolve a relative path to an absolute filesystem path (null = invalid) */
  resolveFile: (filePath: string) => string | null
}

// ── Quotation table reference ────────────────────────────────────────────────

// ── Service function signatures (shared by both modules) ──────────────────────

export interface RequestServiceInput {
  id?:            string
  worksiteId:     string
  urgency:        "normal" | "high" | "critical"
  /** Despacho sugerido por el solicitante; la jefatura lo confirma al aprobar. */
  deliveryMode?:  string
  /**
   * Fecha en que se necesita. Sólo la solicitud que arma «Aceptar y enviar a compra» desde una nota de pedido la deja en `null`
   * (nadie declaró una: F15); el esquema de los formularios (`lib/validation/*`) sigue exigiéndola.
   */
  requiredDate:   string | null
  justification?: string | null
  items:          RequestItemInput[]
}

export interface RequestItemInput {
  id?:            string
  /**
   * Repuesto del catálogo (`products.is_spare_part`). Sólo lo honra repuestos:
   * con él el ítem guarda el producto y no `description` ni «N° de Parte».
   * Servicios lo ignora y sigue guardando texto libre.
   */
  productId?:     string | null
  description:    string
  quantity:       number
  unitOfMeasure:  string
  sortOrder?:     number
  notes?:         string | null
  equipmentName?: string | null
  patent?:        string | null
  brand?:         string | null
  model?:         string | null
  partNumber?:    string | null
  location?:      string | null
  /**
   * Equipo de flota (`fuel_vehicles.id`). Con vehículo, Equipo/Patente/Marca/
   * Modelo libres no se guardan como atributos: los dice el registro.
   */
  vehicleId?:     string | null
  /** OT abierta del mismo vehículo; exige `vehicleId`. */
  workOrderId?:   string | null
  /**
   * Línea de la nota de pedido del mecánico que este ítem compra (ADR mantención
   * 0001). Sólo repuestos y sólo con `workOrderId`: el servidor verifica que la
   * línea sea de esa OT y que todavía se pueda comprar.
   */
  partsNoteItemId?: string | null
  /** Precio unitario estimado por quien pide (CLP); null = no lo indicó. */
  estimatedUnitPrice?: number | null
  /**
   * Proveedor sugerido del catálogo y/o texto libre. Sólo lo fija «Aceptar y enviar a compra» desde la línea de la nota de
   * pedido (que ya lo trae): los formularios de solicitudes no lo mandan y quedan como siempre.
   */
  suggestedSupplierId?: string | null
  supplierHint?: string | null
}

export interface AddQuotationInput {
  requestId:        string
  totalAmount:      number
  supplierId?:      string | null
  supplierNameFree?: string | null
  notes?:           string | null
  fileBuffer:       Buffer
  fileName:         string
  mimeType?:        string | null
  fileSize?:        number | null
  uploadedBy:       string
  userEmail?:       string
}

export interface DeleteQuotationInput {
  quotationId:       string
  expectedRequestId: string
  session:           Session
  elevatedPermission: Permission
  userEmail?:        string
}

export interface SubmitRequestInput {
  requestId: string
  userId:    string
  userEmail?: string
  /**
   * Sólo lo fija un llamador de SERVIDOR: `sendPartsNoteLinesToPurchase` (ADR mantención 0001, D30/D31), cuando quien
   * acepta una nota de pedido aprueba su compra. Una nota nace sin precio y la jefatura de mantención ya decidió, así que
   * la regla de cotización/umbral no se evalúa, pero SÓLO si todos los ítems a enviar compran una línea de nota
   * (`partsNoteItemId`): una solicitud normal, o una con algún ítem suelto, la sigue exigiendo. Ninguna Server Action
   * debe copiar datos del cliente a este campo: se arma el objeto de forma explícita, sin spread.
   */
  partsNoteAcceptance?: true
}

export interface SelectQuotationInput {
  requestId:   string
  quotationId: string
  userId:      string
  /**
   * COT-002: por qué se eligió esta oferta. Obligatorio cuando no es la más
   * económica; opcional en el resto, y guardado igual si viene.
   */
  justification?: string | null
  userEmail?:  string
  roleContext?: string
  /** Scope-defensive: if set, only allows access to matching worksites. */
  worksiteIds?: string[] | "all"
}

/**
 * Aprobación de una solicitud que se envió sin cotización (bajo el umbral de
 * repuestos o por la vía rápida de urgencia crítica). Mismos datos de alcance
 * que `SelectQuotationInput`, sin cotización ganadora.
 */
export interface ApproveWithoutQuotationInput {
  requestId:      string
  userId:         string
  userEmail?:     string
  roleContext?:   string
  /** Fundamento opcional; se guarda en la decisión si viene. */
  justification?: string | null
  /** Scope-defensive: if set, only allows access to matching worksites. */
  worksiteIds?:   string[] | "all"
}

/**
 * Typed service functions expected by the action factory.
 *
 * ARQ-1: acotado a las 3 acciones que el factory de acciones todavía
 * consume — persistDraft/submitRequest/cancelRequest ya no pasan por aquí
 * (viven en solicitudes/actions-module/, llamados directo a sus servicios).
 */
export interface RequestServiceFunctions {
  addQuotation:     (input: AddQuotationInput) => Promise<string>
  deleteQuotation:  (input: DeleteQuotationInput) => Promise<void>
  selectQuotation:  (input: SelectQuotationInput) => Promise<void>
  /** Sólo repuestos: aprobar sin cotización cuando la regla lo permitió al enviar. */
  approveWithoutQuotation?: (input: ApproveWithoutQuotationInput) => Promise<void>
}

// ── Complete module config ────────────────────────────────────────────────────

export interface RequestModuleConfig {
  /** The request_type discriminator column value */
  requestType: "repuestos" | "servicios"
  /** Prefix for auto-generated codes (e.g. "REP", "SER") */
  codePrefix: string
  /** Drizzle table reference for the quotations table */
  quotationsTable: typeof repuestoQuotations | typeof serviceQuotations
  /** Entity type value for audit logging */
  quotationEntityType: string
  /** Attribute names map: fieldName → displayLabel */
  attributeNames: AttributeNamesMap
  /** Storage paths */
  storage: StorageConfig
}
