/**
 * Avisos de la entrega de EPP (plan Prevención normativa, PER-09 y PER-10).
 *
 * Son avisos, no bloqueos: la entrega se registra igual y el aviso queda a la
 * vista de quien entrega.
 *
 * - **EPP sin certificación registrada.** La marca, el modelo y la certificación
 *   viven en la familia del producto (`epp_product_families`). Un EPP cuya
 *   familia no declara certificación no deja a la vista cómo se acredita el
 *   ISP (art. 13 DS 44).
 * - **Capacitación de EPP pendiente (art. 13 DS 44).** El art. 13 pide una
 *   capacitación de al menos 1 hora al ingresar y cada vez que cambia el EPP.
 *   Se avisa al entregar una familia de EPP que la persona no había recibido, a
 *   menos que ya tenga registrada hoy una sesión `epp_art13` a la que asistió.
 *   La capacitación sale de las sesiones del módulo de Capacitación, no de una
 *   casilla del acta ni de un archivo por faena.
 */
import { and, eq, inArray, isNull, ne } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  deliveries,
  deliveryItems,
  eppProductFamilies,
  preventionCourseAttendees,
  preventionCourseSessions,
  products,
} from "@/db/schema"
import { EPP_MIN_MINUTES } from "@/lib/prevention/courses"
import { todayInChile } from "@/lib/utils"

type Client = DB | Tx

export const NO_CERTIFICATION_NOTICE = "EPP sin certificación registrada"
export const EPP_TRAINING_PENDING_NOTICE = "Capacitación de EPP pendiente (art. 13 DS 44)"
/** Dónde se registra la sesión de capacitación de EPP. */
export const EPP_TRAINING_REGISTER_HREF = "/prevencion/capacitacion"

export interface DeliveryAdvisories {
  /** EPP de la entrega cuya familia no tiene certificación. */
  uncertified: Array<{ productId: string; productName: string }>
  /** Familias de EPP que la persona no había recibido antes. */
  newFamilies: Array<{ familyId: string; familyName: string }>
  /** Hay familias nuevas y la persona no tiene una sesión de EPP registrada hoy. */
  trainingPending: boolean
}

export const EMPTY_DELIVERY_ADVISORIES: DeliveryAdvisories = { uncertified: [], newFamilies: [], trainingPending: false }

/** Los textos que se muestran, en el orden en que se muestran. */
export function deliveryAdvisoryMessages(advisories: DeliveryAdvisories): string[] {
  const messages: string[] = []
  if (advisories.uncertified.length > 0) {
    messages.push(`${NO_CERTIFICATION_NOTICE}: ${advisories.uncertified.map((item) => item.productName).join(", ")}.`)
  }
  if (advisories.trainingPending) {
    messages.push(`${EPP_TRAINING_PENDING_NOTICE}: es la primera entrega de ${advisories.newFamilies.map((item) => item.familyName).join(", ")} a esta persona. Registra la sesión en Capacitación.`)
  }
  return messages
}

export async function getDeliveryAdvisories(
  input: { workerId: string | null; productIds: readonly string[] },
  client: Client = db,
): Promise<DeliveryAdvisories> {
  if (input.productIds.length === 0) return EMPTY_DELIVERY_ADVISORIES
  const rows = await client
    .select({
      productId: products.id,
      productName: products.name,
      familyId: products.familyId,
      familyName: eppProductFamilies.canonicalName,
      certification: eppProductFamilies.certification,
    })
    .from(products)
    .leftJoin(eppProductFamilies, eq(products.familyId, eppProductFamilies.id))
    .where(and(inArray(products.id, [...input.productIds]), eq(products.isEpp, true)))

  const uncertified = rows
    .filter((row) => !row.certification?.trim())
    .map((row) => ({ productId: row.productId, productName: row.productName }))

  const familyIds = [...new Set(rows.flatMap((row) => (row.familyId ? [row.familyId] : [])))]
  if (!input.workerId || familyIds.length === 0) return { uncertified, newFamilies: [], trainingPending: false }

  const received = await client
    .selectDistinct({ familyId: products.familyId })
    .from(deliveryItems)
    .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
    .innerJoin(products, eq(deliveryItems.productId, products.id))
    .where(and(
      eq(deliveries.workerId, input.workerId),
      isNull(deliveries.voidedAt),
      inArray(products.familyId, familyIds),
    ))
  const receivedFamilies = new Set(received.map((row) => row.familyId))
  const newFamilies = rows
    .filter((row): row is typeof row & { familyId: string } => Boolean(row.familyId) && !receivedFamilies.has(row.familyId))
    .map((row) => ({ familyId: row.familyId, familyName: row.familyName ?? row.productName }))
    .filter((family, index, all) => all.findIndex((other) => other.familyId === family.familyId) === index)
  if (newFamilies.length === 0) return { uncertified, newFamilies, trainingPending: false }

  const today = todayInChile()
  const todaySessions = await client
    .select({ minutes: preventionCourseAttendees.minutes, durationMinutes: preventionCourseSessions.durationMinutes, evaluationResult: preventionCourseAttendees.evaluationResult })
    .from(preventionCourseAttendees)
    .innerJoin(preventionCourseSessions, eq(preventionCourseAttendees.sessionId, preventionCourseSessions.id))
    .where(and(
      eq(preventionCourseAttendees.workerId, input.workerId),
      eq(preventionCourseAttendees.attended, true),
      eq(preventionCourseSessions.kind, "epp_art13"),
      ne(preventionCourseSessions.status, "anulada"),
      eq(preventionCourseSessions.startsOn, today),
    ))
  const coveredToday = todaySessions.some((row) => (row.minutes ?? row.durationMinutes) >= EPP_MIN_MINUTES && row.evaluationResult !== "reprobado")
  return { uncertified, newFamilies, trainingPending: !coveredToday }
}
