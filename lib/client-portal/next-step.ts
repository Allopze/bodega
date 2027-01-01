/**
 * Lo que le falta a un mandante para que su portal sirva. La lista de Mandantes lo muestra donde falta, con el botón que lo
 * resuelve o con quién lo hace. Módulo puro.
 */
export type PortalStep =
  /** Su contrato no tiene faena: no hay dónde asignarle equipos. Se arregla creando el contrato en la faena. */
  | { kind: "faena" }
  /** No ve ningún equipo. Se asignan en la ficha de esa faena. */
  | { kind: "equipos"; worksiteId: string }
  /** Nadie de su gente tiene acceso. */
  | { kind: "personas" }
  /** Alguien no alcanzó a crear su contraseña. */
  | { kind: "reenviar"; userId: string; name: string }
  /** No tiene ningún informe. */
  | { kind: "informe" }

export interface PortalReadiness {
  isActive: boolean
  contracts: ReadonlyArray<{ worksiteId: string | null }>
  equipment: { todos: number }
  people: ReadonlyArray<{ userId: string; name: string; status: string }>
  lastReport: object | null
}

/** ¿Ya puede entrar? Tiene acceso y creó su contraseña. */
export const canEnter = (person: { status: string }) => person.status === "activa"

/**
 * En el orden en que se resuelve. Lo que depende de otra cosa no aparece hasta que ésa se resuelve: a nadie se lo invita a
 * un portal sin equipos, ni se le pide un informe a un portal al que no entra nadie. Vacío también si no hay qué completar:
 * su portal está cerrado o sus contratos ya terminaron.
 */
export function pendingPortalSteps({ isActive, contracts, equipment, people, lastReport }: PortalReadiness): PortalStep[] {
  if (!isActive || contracts.length === 0) return []
  if (equipment.todos === 0) {
    const worksiteId = contracts.find((contract) => contract.worksiteId)?.worksiteId
    return [worksiteId ? { kind: "equipos", worksiteId } : { kind: "faena" }]
  }
  if (people.length === 0) return [{ kind: "personas" }]
  const expired = people.find((person) => person.status === "vencida")
  const steps: PortalStep[] = []
  if (expired) steps.push({ kind: "reenviar", userId: expired.userId, name: expired.name })
  if (!lastReport && people.some((person) => person.status !== "vencida")) steps.push({ kind: "informe" })
  return steps
}

/** Lo que puede hacer quien mira la lista. */
export interface PortalPermissions { contracts: boolean; assign: boolean; invite: boolean; publish: boolean }

const NEEDS: Record<PortalStep["kind"], keyof PortalPermissions> = {
  faena: "contracts", equipos: "assign", personas: "invite", reenviar: "invite", informe: "publish",
}

/** `tuyo` = lo resuelve quien mira, ahora; `despues` = también, pero hay otro antes; `ajeno` = lo hace otra persona. */
export type ViewedPortalStep = PortalStep & { turn: "tuyo" | "despues" | "ajeno" }

/** Cada mandante tiene a lo más un paso `tuyo`: es el que lleva botón (TB4) y el que cuenta «Requiere tu atención» (TB5). */
export function portalStepsFor(client: PortalReadiness, can: PortalPermissions): ViewedPortalStep[] {
  const steps = pendingPortalSteps(client)
  const first = steps.findIndex((step) => can[NEEDS[step.kind]])
  return steps.map((step, index) => ({ ...step, turn: index === first ? "tuyo" : can[NEEDS[step.kind]] ? "despues" : "ajeno" }))
}
