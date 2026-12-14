"use server"

import { eq } from "drizzle-orm"
import { db } from "@/db"
import { worksites } from "@/db/schema"
import { canAccessWorksite, canAny, requireAuth } from "@/lib/auth/can"
import { readStockGlance, stockGlanceKey } from "@/lib/services/stock-glance"
import { logger } from "@/lib/logger"

export interface StockGlanceResult {
  ok: boolean
  /** La bodega de la que se habla («Faena Norte»): el formulario la nombra junto a la cantidad. */
  worksiteName: string
  /** Cantidad en bodega por producto. Sólo vienen los que tienen algo: sin entrada, no hay nada que mostrar. */
  byProduct: Record<string, number>
}

const EMPTY: StockGlanceResult = { ok: false, worksiteName: "", byProduct: {} }
const MAX_PRODUCTS = 50

/**
 * SRE-4 (M23): cuánto hay en la bodega de la faena de la solicitud de los productos que se van
 * eligiendo, para decirlo en la fila del ítem y no sólo en el diálogo al enviar (cuando ya se llenó
 * todo). Sólo lectura, sin bloqueo (`readStockGlance`): informa, no autoriza ni reserva.
 *
 * Lo ve quien puede crear solicitudes de EPP u otros, sólo de las faenas a las que tiene acceso, y
 * sólo la cantidad agregada: no exige `warehouse:view_stock` (D40) porque no abre la ubicación,
 * el kárdex ni el valor, que es lo que ese permiso protege.
 */
export async function getStockGlanceAction(input: { worksiteId?: string; productIds?: string[] }): Promise<StockGlanceResult> {
  let session
  try { session = await requireAuth() }
  catch { return EMPTY }
  if (!canAny(session, "requests:create")) return EMPTY

  const worksiteId = typeof input.worksiteId === "string" ? input.worksiteId : ""
  const productIds = Array.isArray(input.productIds)
    ? [...new Set(input.productIds.filter((id): id is string => typeof id === "string" && id.length > 0))].slice(0, MAX_PRODUCTS)
    : []
  if (!worksiteId || productIds.length === 0) return EMPTY
  // El id de la faena llega del cliente: sin acceso a ella no se lee su bodega.
  if (!canAccessWorksite(session, worksiteId)) return EMPTY

  try {
    const [worksite] = await db.select({ name: worksites.name }).from(worksites).where(eq(worksites.id, worksiteId)).limit(1)
    if (!worksite) return EMPTY
    const glance = await readStockGlance(db, productIds.map((productId) => ({ worksiteId, productId })))
    const byProduct: Record<string, number> = {}
    for (const productId of productIds) {
      const quantity = glance.get(stockGlanceKey(worksiteId, productId)) ?? 0
      if (quantity > 0) byProduct[productId] = quantity
    }
    return { ok: true, worksiteName: worksite.name, byProduct }
  } catch (error) {
    // Sólo informa: sin la cifra el formulario sigue igual.
    logger.error("[getStockGlanceAction]", error)
    return EMPTY
  }
}
