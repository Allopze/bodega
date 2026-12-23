import { and, asc, eq, isNotNull } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { mantPartsNoteItems, mantPartsNotes, purchaseRequestItems } from "@/db/schema"
import { can } from "@/lib/auth/can"
import { canAccessWorksite } from "@/lib/auth/scope"
import { canBuyPartsNoteLines } from "./linked-parts-note"

/**
 * Quién puede cancelar una solicitud (A7, D34).
 *
 * Una solicitud común la cancela quien la pidió (con `requests:create`) o quien ve todas (`requests:view_all`). Pero la
 * solicitud que nace de una NOTA DE PEDIDO la crea quien aprueba o compra, que no es quien necesita cancelarla cuando el
 * repuesto no se consigue: quien resuelve la nota (`mant:np:manage`), quien la compra (`mant:np:purchase`) y quien la
 * aprueba (`mant:np:approve`) también pueden, con motivo y en una faena de su alcance. Sólo para ESA clase de solicitud: una
 * solicitud sin líneas de nota de pedido no se cancela por esta vía, por mucho permiso de notas que tenga quien lo intenta.
 */

/** Las notas de pedido cuyas líneas compra la solicitud (ninguna si es una solicitud común). */
export async function partsNotesOfRequest(requestId: string): Promise<Array<{ noteId: string; code: string }>> {
  const rows = await db
    .selectDistinct({ noteId: mantPartsNotes.id, code: mantPartsNotes.code })
    .from(purchaseRequestItems)
    .innerJoin(mantPartsNoteItems, eq(mantPartsNoteItems.id, purchaseRequestItems.partsNoteItemId))
    .innerJoin(mantPartsNotes, eq(mantPartsNotes.id, mantPartsNoteItems.noteId))
    .where(and(eq(purchaseRequestItems.requestId, requestId), isNotNull(purchaseRequestItems.partsNoteItemId)))
    .orderBy(asc(mantPartsNotes.code))
  return rows
}

export interface RequestCancelSubject {
  requesterId: string
  worksiteId: string
  /** Códigos de las notas de pedido que la solicitud compra (`partsNotesOfRequest`); vacío si es común. */
  noteCodes: readonly string[]
}

export type RequestCancelAccess =
  | { allowed: true; via: "solicitante" | "nota_de_pedido" }
  | { allowed: false; message: string }

/** Quiénes cancelan la solicitud de una nota, dicho para quien no puede (sin nombres de rol: los roles se editan). */
export function whoCancelsPartsNoteRequestText(noteCodes: readonly string[]): string {
  const notes = noteCodes.length === 1 ? `la nota de pedido ${noteCodes[0]}` : `las notas de pedido ${noteCodes.join(", ")}`
  return `Esta solicitud la generó ${notes}: la cancelan quien la pidió o quienes resuelven, compran o aprueban notas de pedido (administrador de contrato, compras o el aprobador de notas), con un motivo.`
}

export function decideRequestCancelAccess(session: Session, subject: RequestCancelSubject): RequestCancelAccess {
  const userId = session.user.id
  const viaNote = subject.noteCodes.length > 0 && canBuyPartsNoteLines(session.user.permissions)
  const asRequester = can(session, "requests:create") || can(session, "requests:view_all")
  const isRequesterOrAll = subject.requesterId === userId || can(session, "requests:view_all")
  const ownPath = asRequester && isRequesterOrAll

  if (!ownPath && !viaNote) {
    if (subject.noteCodes.length > 0) return { allowed: false, message: whoCancelsPartsNoteRequestText(subject.noteCodes) }
    if (!asRequester) return { allowed: false, message: "Sin permisos para cancelar solicitudes" }
    return { allowed: false, message: "Solo puedes cancelar tus propias solicitudes" }
  }
  if (!canAccessWorksite(session, subject.worksiteId)) {
    return { allowed: false, message: "No tienes acceso a la faena de esta solicitud" }
  }
  return { allowed: true, via: ownPath ? "solicitante" : "nota_de_pedido" }
}
