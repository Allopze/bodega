import { RE20_TASK_DEFINITIONS } from "@/lib/prevention/incidents"
import type { NoticeOwnerRule } from "@/lib/services/notification-owners"

/** Etapas del RE-20 a las que un aviso puede llevar (`?etapa=`). Test de paridad contra `Re20StageId`. */
export type IncidentHandoffStage = "preliminar" | "declaraciones" | "diat" | "investigacion" | "calidad" | "difusion" | "seguimiento"

/** Las 11 tareas del protocolo (`RE20_TASK_DEFINITIONS`). Test de paridad: una tarea nueva no queda sin dueño. */
export type Re20TaskId =
  | "notify" | "preliminary_report" | "witness_statements" | "injured_interview" | "definitive_report"
  | "quality_review" | "diat" | "diffusion" | "post_accident_meeting" | "accident_followup" | "effectiveness_verification"

interface TaskHandoff {
  /** Quién ejecuta la tarea: es a quien se avisa cuando le toca. */
  rule: NoticeOwnerRule
  stage: IncidentHandoffStage | null
  /** Lo que se le pide, en su vocabulario. */
  ask: string
  /** El comité (D6): se avisa también al responsable nominal, no en lugar de los dueños. */
  withNominal?: boolean
}

/*
 * F90: las declaraciones, la entrevista a la persona afectada y la DIAT se hacen tras el velo de datos reservados
 * (`Re20SensitiveVeil`): quien tiene `investigate` o `notify` pero no `view_sensitive` abre el aviso y ve «Tu perfil no
 * tiene acceso a datos reservados». Por eso van a las reglas `*_sensitive`, que exigen los dos permisos.
 */
export const INCIDENT_TASK_HANDOFF: Record<Re20TaskId, TaskHandoff> = {
  notify: { rule: "incidents_notify", stage: null, ask: "Avisa y resguarda el lugar" },
  preliminary_report: { rule: "incidents_investigate", stage: "preliminar", ask: "Completa el informe preliminar" },
  witness_statements: { rule: "incidents_investigate_sensitive", stage: "declaraciones", ask: "Toma las declaraciones iniciales" },
  injured_interview: { rule: "incidents_investigate_sensitive", stage: "declaraciones", ask: "Entrevista a la persona afectada" },
  definitive_report: { rule: "incidents_investigate", stage: "investigacion", ask: "Completa el informe definitivo" },
  quality_review: { rule: "incidents_review_quality", stage: "calidad", ask: "Revisa la calidad de la investigación" },
  diat: { rule: "incidents_notify_sensitive", stage: "diat", ask: "Prepara y registra la DIAT" },
  diffusion: { rule: "incidents_diffuse", stage: "difusion", ask: "Difunde el ONE PAGE" },
  post_accident_meeting: { rule: "cphs_manage", stage: "seguimiento", ask: "Convoca la reunión post accidente", withNominal: true },
  accident_followup: { rule: "cphs_manage", stage: "seguimiento", ask: "Verifica las medidas (cada 14 días)", withNominal: true },
  effectiveness_verification: { rule: "incidents_close", stage: "seguimiento", ask: "Verifica la eficacia de las medidas" },
}

/**
 * F106: las tareas del equipo investigador cuyo aviso «Te toca» no llega a quien es sólo del comité (rol `cphs` cuyo
 * `incidents:investigate` no le llega por otro rol ni por un permiso directo, y sin triage ni revisión de calidad:
 * `committeeOnlyUserSql`). El rol trae `incidents:investigate` de fábrica, pero su parte es la reunión post accidente y el
 * seguimiento. Son las dos etapas que la cola de «Mis pendientes» tampoco le ofrece
 * (`COMMITTEE_ONLY_SKIPPED_ACTIONS` en `work-queue-eligibility.ts`): un guardián las mantiene alineadas. Con responsable
 * nombrado el aviso va a él.
 */
export const COMMITTEE_ONLY_SKIPPED_TASKS: readonly Re20TaskId[] = ["preliminary_report", "definitive_report"]

/**
 * Próxima tarea que le toca a alguien después de `fromTaskId`: la siguiente del protocolo que aplica y sigue
 * sin completarse. La DIAT queda fuera: ya tiene su propio aviso al asignarla en el triage.
 */
export function re20NextTaskAfter(
  fromTaskId: string,
  tasks: ReadonlyArray<{ id: string; status?: string }>,
  applicableIds: ReadonlySet<string>,
): Re20TaskId | null {
  const order = RE20_TASK_DEFINITIONS.map((task) => task.id)
  const from = order.indexOf(fromTaskId)
  if (from < 0) return null
  const done = new Set(tasks.filter((task) => task.status === "completed").map((task) => task.id))
  const next = order.slice(from + 1).find((id) => id !== "diat" && applicableIds.has(id) && !done.has(id))
  return (next as Re20TaskId | undefined) ?? null
}

/** De las tareas que este guardado pasó a «completada», la más avanzada del protocolo (la que fija a quién le toca). */
export function re20LatestNewlyCompleted(
  tasks: ReadonlyArray<{ id: string; status?: string; completedAt?: string | null }>,
  alreadyCompleted: ReadonlySet<string>,
) {
  const order = RE20_TASK_DEFINITIONS.map((task) => task.id)
  return tasks
    .filter((task) => task.status === "completed" && !alreadyCompleted.has(task.id) && order.includes(task.id))
    .sort((a, b) => order.indexOf(b.id) - order.indexOf(a.id))[0] ?? null
}

/**
 * D18: quién cerró cada tarea lo pone el servidor; lo que el cliente declare se descarta. Una tarea que sigue
 * completada conserva el cierre que ya tenía (si no se registró, queda sin él: no se le atribuye a quien guarda
 * después); la que pasa a completada es de quien guarda; la que no está completada no lleva a nadie. Sin la
 * marca, la tarea conserva su forma anterior (no se agregan claves a las tareas que no la necesitan).
 */
export function stampRe20TaskCompleters<T extends { id: string; status?: string }>(
  tasks: readonly T[],
  stored: ReadonlyArray<{ id: string; status?: string; completedByUserId?: string | null }>,
  actorUserId: string,
): T[] {
  const before = new Map(stored.map((task) => [task.id, task]))
  return tasks.map((task) => {
    const { completedByUserId: _declared, ...rest } = task as T & { completedByUserId?: string | null }
    if (task.status !== "completed") return rest as T
    const prior = before.get(task.id)
    const completer = prior?.status === "completed" ? prior.completedByUserId : actorUserId
    return (completer ? { ...rest, completedByUserId: completer } : rest) as T
  })
}
