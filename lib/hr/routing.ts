/**
 * A quién le toca resolver una ausencia. Regla pura: quien la llama trae los datos.
 *
 * Aprueba la jefatura directa. Si falta, si es quien pide o si hoy está ausente, aprueba quien tenga el permiso en
 * la faena y sí esté; si no hay nadie, Recursos Humanos. Van directo a RR. HH. los permisos reservados (los que da la ley y los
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
  /** Quiénes no pueden resolverla: las cuentas de quien pide y las de quien hoy está ausente. */
  unavailableUserIds: readonly string[]
  /** Cuenta activa de la jefatura directa, si tiene. */
  managerUserId: string | null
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
  const unavailable = new Set(input.unavailableUserIds)
  if (input.managerUserId && !unavailable.has(input.managerUserId)) return { level: "jefatura", userId: input.managerUserId }
  const others = input.worksiteApproverIds.filter((id) => !unavailable.has(id))
  if (others.length > 0) return { level: "faena", userId: others.length === 1 ? others[0]! : null }
  return { level: "rrhh", userId: null }
}
