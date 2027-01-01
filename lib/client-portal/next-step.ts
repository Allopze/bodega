/**
 * Lo que le falta a un mandante para que su portal sirva. La lista de Mandantes lo muestra donde falta, con el botón que lo
 * resuelve o con quién lo hace. Módulo puro.
 */
import { needsEquipment, type PortalBlock } from "./blocks"

export type PortalStep =
  /** No se eligió nada que mostrarle. */
  | { kind: "definir" }
  /** Su contrato no tiene faena: no hay dónde asignarle equipos. Se arregla creando el contrato en la faena. */
  | { kind: "faena" }
  /** No ve ningún equipo. Se asignan en la ficha de esa faena. */
  | { kind: "equipos"; worksiteId: string }
  /** Nadie de su gente tiene acceso. */
  | { kind: "personas" }
  /** Alguien no alcanzó a crear su contraseña. */
  | { kind: "reenviar"; userId: string; name: string }

export interface PortalReadiness {
  isActive: boolean
  contracts: ReadonlyArray<{ worksiteId: string | null }>
  equipment: { todos: number }
  people: ReadonlyArray<{ userId: string; name: string; status: string }>
  /** Qué ve en su portal. */
  blocks: readonly PortalBlock[]
}

/** ¿Ya puede entrar? Tiene acceso y creó su contraseña. */
export const canEnter = (person: { status: string }) => person.status === "activa"

/**
 * En el orden en que se resuelve. Lo que depende de otra cosa no aparece hasta que ésa se resuelve: a nadie se lo invita a
 * un portal sin nada que mostrar. Subir un informe no es un paso: el portal sirve con lo que la plataforma ya sabe. Vacío también si no hay qué completar:
 * su portal está cerrado o sus contratos ya terminaron.
 */
export function pendingPortalSteps({ isActive, contracts, equipment, people, blocks }: PortalReadiness): PortalStep[] {
  if (!isActive || contracts.length === 0) return []
  if (blocks.length === 0) return [{ kind: "definir" }]
  if (equipment.todos === 0 && needsEquipment(blocks)) {
    const worksiteId = contracts.find((contract) => contract.worksiteId)?.worksiteId
    return [worksiteId ? { kind: "equipos", worksiteId } : { kind: "faena" }]
  }
  if (people.length === 0) return [{ kind: "personas" }]
  const expired = people.find((person) => person.status === "vencida")
  return expired ? [{ kind: "reenviar", userId: expired.userId, name: expired.name }] : []
}

/** Lo que puede hacer quien mira la lista. */
export interface PortalPermissions { contracts: boolean; assign: boolean; invite: boolean; configure: boolean }

const NEEDS: Record<PortalStep["kind"], keyof PortalPermissions> = {
  faena: "contracts", equipos: "assign", personas: "invite", reenviar: "invite", definir: "configure",
}

/** `tuyo` = lo resuelve quien mira; `ajeno` = lo hace otra persona. */
export type ViewedPortalStep = PortalStep & { turn: "tuyo" | "ajeno" }

/** Cada mandante tiene a lo más un paso `tuyo`: es el que lleva botón (TB4) y el que cuenta «Requiere tu atención» (TB5). */
export function portalStepsFor(client: PortalReadiness, can: PortalPermissions): ViewedPortalStep[] {
  return pendingPortalSteps(client).map((step) => ({ ...step, turn: can[NEEDS[step.kind]] ? "tuyo" : "ajeno" }))
}
