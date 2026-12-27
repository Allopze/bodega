/** Ausencias que tienen que quedar también en Talana. Dueña: línea 1. */
import type { HrActor } from "@/lib/hr/types"
import type { HrClient } from "./actor"

const pending = (): never => { throw new Error("Pendiente: línea 1") }

export type OutboxOperation = "crear" | "anular"
export type OutboxStatus = "pendiente" | "enviado" | "manual" | "confirmado" | "fallido" | "descartado"

export interface OutboxItemView {
  id: string
  absenceId: string
  operation: OutboxOperation
  status: OutboxStatus
  workerName: string
  worksiteName: string
  /** Nombre completo: la lista la ve sólo `rrhh:transfer:manage`. */
  label: string
  startsOn: string
  endsOn: string
  businessDays: number
  lastError: string | null
  createdAt: string
}

/**
 * Se llama dentro de la transacción que aprueba, registra o anula, sólo para personas cuyas ausencias mandan en
 * Chome. Anular algo que nunca llegó a Talana descarta el «crear» pendiente en vez de pedir un «anular».
 */
export async function enqueueTalanaOutbox(_tx: HrClient, _input: { absenceId: string; operation: OutboxOperation }): Promise<void> { return pending() }
export async function listOpenOutbox(_actor: HrActor): Promise<OutboxItemView[]> { return pending() }
/** «Ya la anoté»: queda `manual` hasta que la revisión diaria la encuentra en Talana. */
export async function markOutboxHandled(_actor: HrActor, _outboxId: string): Promise<void> { return pending() }
/** Mientras queden envíos sin confirmar, una faena no puede volver a Talana. */
export async function countUnconfirmedOutbox(_worksiteId: string, _client?: HrClient): Promise<number> { return pending() }
