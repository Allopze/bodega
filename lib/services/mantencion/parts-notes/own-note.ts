import { eq } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { users } from "@/db/schema"
import { safeActionMessage } from "@/lib/action-error"
import { logger } from "@/lib/logger"
import { roundQty } from "@/lib/services/stock-reservations"
import type { MantViewer } from "../access"
import { loadPartsNotePrefill } from "./prefill"
import { freeByProduct } from "./query"
import { sendPartsNoteLinesToPurchase, type SendToPurchaseResult } from "./send-to-purchase"

/**
 * La nota que pide quien puede aprobarla (ADR 0001, D41, 2026-12-22) no espera la aprobación de nadie: nace aceptada
 * (`insertPartsNoteTx`) y, ya confirmada, sus líneas salen solas a Compras por el mismo camino de «Aceptar y enviar a compra».
 * La compra se decide al hacer la OC.
 *
 * Se quedan en la nota las líneas de una OT que la bodega de la faena ya cubre con stock libre: nadie las miró antes de comprar,
 * como sí hace quien aprueba con el botón, así que quien pidió decide si las reserva o las compra.
 */
export interface OwnNotePurchase {
  /** La solicitud que salió a Compras, o `null` si no salió ninguna. */
  sent: SendToPurchaseResult | null
  /** Líneas que no se enviaron porque la faena ya las tiene en bodega. */
  inStock: number
  /** Por qué no se pudo enviar. La nota ya existe y queda aceptada, con sus líneas pendientes. */
  problem: string | null
}

/** Ninguna línea quedó por resolver: no hay nada que avisar a quienes resuelven las notas de la faena. */
export const ownNoteIsSettled = (purchase: OwnNotePurchase | null): boolean => !!purchase?.sent && purchase.inStock === 0

/** La sesión mínima que piden los servicios de solicitudes. La app del mecánico se autentica por credencial y no tiene una. */
async function sessionOf(viewer: MantViewer): Promise<Session> {
  const [user] = await db.select({ name: users.name }).from(users).where(eq(users.id, viewer.userId)).limit(1)
  return {
    expires: "",
    user: {
      id: viewer.userId, name: user?.name ?? null, email: viewer.email, permissions: [...viewer.permissions],
      worksiteIds: [...viewer.worksiteIds], isGlobal: viewer.isGlobal, roles: [], primaryWorksiteId: null, avatarColor: null, isActive: true,
    },
  }
}

/** Llamar DESPUÉS del commit del alta. No lanza: la nota ya está creada y un fallo aquí no puede contestarse como si no existiera. */
export async function sendOwnNoteToPurchase(viewer: MantViewer, noteId: string): Promise<OwnNotePurchase> {
  let inStock = 0
  try {
    const prefill = await loadPartsNotePrefill(viewer, noteId)
    if (!prefill) return { sent: null, inStock, problem: "No hay líneas pendientes por enviar." }
    // Reservar de bodega exige OT: sin ella, todo se compra.
    const productIds = prefill.workOrderId ? [...new Set(prefill.items.flatMap((line) => (line.productId ? [line.productId] : [])))] : []
    const free = await freeByProduct(prefill.worksiteId, productIds)
    const lineIds: string[] = []
    for (const line of prefill.items) {
      const available = line.productId ? free.get(line.productId) ?? 0 : 0
      if (line.productId && available >= line.quantity) {
        free.set(line.productId, roundQty(available - line.quantity))
        inStock += 1
      } else {
        lineIds.push(line.partsNoteItemId)
      }
    }
    if (lineIds.length === 0) return { sent: null, inStock, problem: null }
    return { sent: await sendPartsNoteLinesToPurchase(await sessionOf(viewer), { noteId, lineIds, origin: "lineas" }), inStock, problem: null }
  } catch (error) {
    logger.error("[sendOwnNoteToPurchase] la nota quedó aceptada sin enviar a compra", error)
    return { sent: null, inStock, problem: safeActionMessage(error, "error inesperado") }
  }
}
