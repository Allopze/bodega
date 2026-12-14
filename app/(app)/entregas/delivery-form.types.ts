export interface DeliveryWorksiteOption {
  id: string
  name: string
}

export interface DeliveryWorkerOption {
  id: string
  worksiteId: string
  worksiteName: string
  name: string
  rut: string | null
  position: string | null
  /**
   * Tallas habituales del padrón. Sólo sugieren y etiquetan la opción: una
   * entrega excepcional de otra talla sigue siendo válida.
   */
  sizeTop: string | null
  sizeBottom: string | null
  sizeShoe: string | null
  sizeGloves: string | null
  sizeHelmet: string | null
}

export interface DeliveryStockProductOption {
  variantLabel?: string
  displayName?: string
  sourceWorksiteId: string
  productId: string
  productName: string
  productSku: string | null
  isEpp: boolean
  unitOfMeasure: string
  stockQuantity: number
  /**
   * Familia y talla de la variante. La variante **es** el producto, así que
   * estos campos sólo describen la fila que ya identifica `productId`: no son
   * un eje nuevo, y el formulario sigue enviando `productId`.
   *
   * `sizeLabel` es null en los productos sin talla (casco, lentes), y entonces
   * el formulario no pide talla en vez de mostrar un selector vacío.
   */
  familyId: string | null
  familyName: string | null
  sizeLabel: string | null
  sizeAttributeName: string | null
}

// Definido junto al servicio para que la página, el servicio y otras pantallas
// (Bodega) lo importen sin ciclos.
export type { DeliverableEppOption } from "@/lib/services/epp-pending-delivery.types"
// SRE-3: las solicitudes de EPP u otro que el stock de la bodega cubre enteras.
export type { StockCoverableRequestItem } from "@/lib/services/stock-cover-candidates.types"

/**
 * FR-14: quién puede marcar una entrega como «Carga inicial» (historial real
 * del arranque, sin tope de retroactividad ni firma). Hoy el tope de 90 días lo
 * tienen todos los que registran entregas, así que no existe un permiso de
 * «fechas retroactivas»: se usa el de quien gestiona el EPP o anula entregas.
 */
export const INITIAL_LOAD_PERMISSIONS = ["prevention:epp:manage", "deliveries:void"] as const

/** Respuesta de `deliveryAdvisoriesAction`. */
export interface DeliveryAdvisoriesResult {
  ok: boolean
  canInitialLoad: boolean
  /** «EPP sin certificación registrada…», «Capacitación de EPP pendiente (art. 13 DS 44)…». */
  messages: string[]
  trainingPending: boolean
}
