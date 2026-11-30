/**
 * Estados del padre desde los que una solicitud puede borrarse físicamente.
 *
 * Hasta 2026-11-30 sólo el borrador. Desde entonces también la solicitud viva
 * que todavía no se compró: en aprobación, aprobada o «en compras» con su OC
 * aún en borrador (caso SOL-0073). Esta lista no es la guarda de seguridad: la
 * que manda es `deleteRequest`, que bajo lock rechaza cualquier ítem con OC
 * emitida o anulada, recepción, entrega o caso de recarga, y deja en la
 * auditoría la copia de la solicitud, sus ítems y sus decisiones de aprobación.
 *
 * Fuera a propósito los terminales: `rejected`, `cancelled` y `closed`.
 */
export const DELETABLE_REQUEST_STATUSES = [
  "draft",
  "submitted",
  "in_review",
  "partially_approved",
  "approved",
  "in_purchasing",
] as const

export type DeletableRequestStatus = typeof DELETABLE_REQUEST_STATUSES[number]

export function isRequestDeletable(status: string): status is DeletableRequestStatus {
  return (DELETABLE_REQUEST_STATUSES as readonly string[]).includes(status)
}

/** Ítems que ya se compraron, recibieron o entregaron: su solicitud no se borra. */
export const DELETE_BLOCKING_ITEM_STATUSES = [
  "purchased",
  "partially_received",
  "received",
  "partially_delivered",
  "delivered",
] as const

export function isDeleteBlockingItemStatus(status: string): boolean {
  return (DELETE_BLOCKING_ITEM_STATUSES as readonly string[]).includes(status)
}

/**
 * Estados en los que la lista ofrece la papelera. `in_purchasing` queda fuera:
 * casi siempre ya tiene OC emitida y la papelera fallaría; la ficha sí lo
 * ofrece cuando comprobó que la OC sigue en borrador.
 */
export const LIST_DELETABLE_REQUEST_STATUSES = DELETABLE_REQUEST_STATUSES.filter(
  (status) => status !== "in_purchasing",
)

/**
 * El solicitante y quien tiene `requests:delete` comparten el mismo límite
 * (decisión 2026-11-30: el solicitante también borra sus aprobadas).
 */
export const OWNER_DELETABLE_REQUEST_STATUSES = DELETABLE_REQUEST_STATUSES

export function isOwnerDeletable(status: string): boolean {
  return (OWNER_DELETABLE_REQUEST_STATUSES as readonly string[]).includes(status)
}

/** Texto del diálogo de confirmación: la lista y la ficha dicen lo mismo. */
export function deleteRequestConfirmText(code: string, status: string): string {
  if (status === "draft") {
    return `La solicitud ${code} será eliminada permanentemente junto con todos sus ítems y archivos adjuntos. Esta acción no se puede deshacer.`
  }
  return `La solicitud ${code} se eliminará con sus ítems, aprobaciones y adjuntos. Si está en una OC en borrador, esa OC también se elimina. Queda una copia en la auditoría, pero la solicitud no se puede recuperar.`
}
