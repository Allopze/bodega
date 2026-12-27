/**
 * A quién le toca resolver una ausencia. Regla pura: quien la llama trae los datos.
 *
 * Aprueba la jefatura directa. Si falta, si es quien pide o si hoy está ausente, aprueba quien tenga el permiso en
 * la faena; si no hay nadie, Recursos Humanos. Van directo a RR. HH. los permisos reservados (los que da la ley y los
 * de salud: la jefatura sólo se entera de que habrá una ausencia) y las vacaciones que dejarían el saldo negativo o de
 * quien no tiene saldo inicial.
 */
import { isReservedAbsence } from "./catalog"
import type { ApproverLevel, LegalKind } from "./types"

export interface ApprovalRouteInput {
  legalKind: LegalKind | null
  /** Saldo proyectado al día de inicio, con esta ausencia ya descontada. Nulo si no son vacaciones. */
  balanceAfter: number | null
  /** Son vacaciones y la persona no tiene saldo inicial: no hay número con qué decidir. */
  balanceMissing?: boolean
  /** Cuentas de quien pide: no puede resolver lo suyo. */
  requesterUserIds: readonly string[]
  /** Cuenta activa de la jefatura directa, si tiene. */
  manager: { userId: string; absentToday: boolean } | null
  /** Cuentas con `rrhh:absences:approve` asignadas a la faena, sin contar a Recursos Humanos. */
  worksiteApproverIds: readonly string[]
}

export interface ApprovalRoute {
  level: ApproverLevel
  /** Persona exacta; nulo cuando resuelve cualquiera del nivel. */
  userId: string | null
}

export function routeApproval(input: ApprovalRouteInput): ApprovalRoute {
  if (isReservedAbsence({ type: "permiso_con_goce", legalKind: input.legalKind })) return { level: "rrhh", userId: null }
  if (input.balanceMissing || (input.balanceAfter !== null && input.balanceAfter < 0)) return { level: "rrhh", userId: null }
  const requesters = new Set(input.requesterUserIds)
  if (input.manager && !input.manager.absentToday && !requesters.has(input.manager.userId)) {
    return { level: "jefatura", userId: input.manager.userId }
  }
  const others = input.worksiteApproverIds.filter((id) => !requesters.has(id))
  if (others.length > 0) return { level: "faena", userId: others.length === 1 ? others[0]! : null }
  return { level: "rrhh", userId: null }
}
