/** Quién resuelve cada ausencia. Dueña: línea 2. La regla pura está en `lib/hr/routing.ts`. */
import type { ApproverLevel, HrActor, LegalKind } from "@/lib/hr/types"
import type { HrClient } from "./actor"

const pending = (): never => { throw new Error("Pendiente: línea 2") }

export interface ResolvedApprover { level: ApproverLevel; userId: string | null; name: string }

export async function resolveApprover(
  _client: HrClient, _input: { workerId: string; legalKind: LegalKind | null; balanceAfter: number | null; balanceMissing?: boolean; requesterUserIds: string[] },
): Promise<ResolvedApprover> { return pending() }

/** Cuentas que deben recibir el aviso de una ausencia por resolver, sin quien la pidió. */
export async function approverRecipientIds(_approver: ResolvedApprover, _worksiteId: string, _requesterUserIds: string[]): Promise<string[]> { return pending() }

/**
 * Recalcula a quién le toca lo pendiente de esas personas (o de todas) y avisa a quien lo recibe. Se llama al cambiar
 * una jefatura, dentro de la misma transacción, y cada mañana. Devuelve cuántas cambiaron de manos.
 */
export async function reroutePendingAbsences(_client: HrClient, _workerIds?: string[]): Promise<number> { return pending() }

/** Es la jefatura directa de esa persona según su ficha. */
export async function isDirectManager(_actor: HrActor, _workerId: string, _client?: HrClient): Promise<boolean> { return pending() }
