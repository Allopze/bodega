/**
 * IR-10 (F53): el acta del comité alimenta la reunión post accidente del expediente RE-20.
 *
 * La reunión post accidente («PASO A PASO 9», etapa 7) la hace el Comité Paritario el día del reintegro. Quien ya la dejó
 * escrita en el acta de una sesión extraordinaria por un accidente no tiene que entrar a otra pantalla y escribirla de
 * nuevo: «Registrar también como reunión post accidente» deja aquí la fecha de reintegro y las tres partes de la reunión.
 *
 * Es una escritura QUIRÚRGICA sobre el expediente (como la revisión de calidad): sólo el bloque `postAccidentMeeting` y la
 * tarea `post_accident_meeting`, con el bloqueo optimista del expediente. NO es un guardado del expediente completo y no
 * exige `investigate`: la tarea es del comité y su permiso es `prevention:cphs:manage` sobre la faena del incidente. Vive en
 * su propio archivo para no tocar `prevention-incidents.ts`.
 *
 * No bloquea el acta: el acta ya está cerrada cuando esto corre. Si la reunión no se puede registrar (el caso se cerró, el
 * expediente aún no existe, ya estaba registrada, no es un accidente del trabajo) devuelve el motivo y la interfaz lo dice.
 */
import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { preventionCommittees, preventionIncidentHistory, preventionIncidentRe20Workspaces, preventionIncidents } from "@/db/schema"
import { recordModuleHistory } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { re20NextTaskAfter } from "@/lib/prevention/incident-handoff"
import { RE20_TASK_DEFINITIONS, re20ApplicableTaskIds } from "@/lib/prevention/incidents"
import { nowIso, requireCphsAccess, type CphsAccess } from "@/lib/services/prevention-cphs-access"
import { noticeRe20Task } from "@/lib/services/prevention-incident-handoff"

const TASK = "post_accident_meeting"

export interface PostAccidentMeetingInput {
  /** Día en que la persona vuelve a sus actividades: es el vencimiento de la tarea. `YYYY-MM-DD`. */
  reintegrationDate: string
  causesReviewed: string
  newMeasures: string
  reinstruction: string
}

export type PostAccidentOutcome = { recorded: true } | { recorded: false; message: string }

const SERIOUS_SEVERITIES = new Set(["serious", "fatal"])

/**
 * Registra la reunión post accidente en el expediente RE-20 del incidente, a partir del acta de `meeting`.
 * Lanza sólo ante lo inesperado; lo previsible vuelve como `{ recorded: false, message }`.
 */
export async function recordPostAccidentMeetingFromCommittee(args: {
  incidentId: string
  meeting: { id: string; code: string; committeeId: string }
  input: PostAccidentMeetingInput
  access: CphsAccess
}): Promise<PostAccidentOutcome> {
  const { incidentId, meeting, input, access } = args
  const done = await db.transaction(async (tx): Promise<{ outcome: PostAccidentOutcome; notice?: Parameters<typeof noticeRe20Task>[0] }> => {
    const [incident] = await tx.select().from(preventionIncidents).where(eq(preventionIncidents.id, incidentId)).for("update").limit(1)
    if (!incident) return { outcome: { recorded: false, message: "El incidente de la sesión ya no existe." } }
    requireCphsAccess(access, "prevention:cphs:manage", incident.worksiteId)
    // El incidente sale del gatillo de la sesión, que es texto libre al convocar: sólo vale si es de la faena del propio comité.
    const [committee] = await tx.select({ worksiteId: preventionCommittees.worksiteId }).from(preventionCommittees).where(eq(preventionCommittees.id, meeting.committeeId)).limit(1)
    if (!committee || committee.worksiteId !== incident.worksiteId) {
      return { outcome: { recorded: false, message: "El incidente de la sesión es de otra faena que la del comité." } }
    }
    if (incident.status === "closed") {
      return { outcome: { recorded: false, message: "El incidente está cerrado y su expediente ya no admite cambios." } }
    }
    const [workspace] = await tx.select().from(preventionIncidentRe20Workspaces)
      .where(eq(preventionIncidentRe20Workspaces.incidentId, incident.id)).for("update").limit(1)
    if (!workspace) {
      return { outcome: { recorded: false, message: "El expediente RE-20 de este incidente aún no se abre." } }
    }

    const stored = workspace.data as {
      tasks?: Array<Record<string, unknown>>
      nearMiss?: { potential?: string | null }
      postAccidentMeeting?: Partial<Record<"causesReviewed" | "newMeasures" | "reinstruction", string | null>>
    }
    const applicable = new Set(re20ApplicableTaskIds(incident.eventType, {
      nearMissPotential: stored.nearMiss?.potential ?? incident.potentialSeverity,
      isFatalOrSerious: incident.isFatalOrSerious || SERIOUS_SEVERITIES.has(incident.actualSeverity),
    }))
    if (!applicable.has(TASK)) {
      return { outcome: { recorded: false, message: "La reunión post accidente sólo aplica a los accidentes del trabajo." } }
    }
    const tasks = Array.isArray(stored.tasks) ? stored.tasks : []
    if (tasks.some((task) => task.id === TASK && task.status === "completed")) {
      return { outcome: { recorded: false, message: "La reunión post accidente ya estaba registrada en el expediente." } }
    }

    // No se pisa en silencio lo que otra persona dejó en la etapa 7: un bloque de la reunión a medias (o distinto de lo que
    // trae el acta) o una nota en la tarea (las reuniones anteriores al bloque propio la guardaban ahí). Quien lo registró antes
    // lo revisa en el expediente; si el bloque es idéntico, registrarlo de nuevo no cambia nada que se pueda perder.
    const previousBlock = stored.postAccidentMeeting ?? null
    const previousTask = tasks.find((task) => task.id === TASK) ?? null
    const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "")
    const blockHasText = previousBlock !== null && Object.values(previousBlock).some((value) => clean(value) !== "")
    const sameAsAct = previousBlock !== null
      && clean(previousBlock.causesReviewed) === input.causesReviewed.trim()
      && clean(previousBlock.newMeasures) === input.newMeasures.trim()
      && clean(previousBlock.reinstruction) === input.reinstruction.trim()
    if ((blockHasText && !sameAsAct) || clean(previousTask?.note) !== "") {
      return { outcome: { recorded: false, message: "La etapa 7 ya tiene datos de la reunión: revísala en el expediente." } }
    }

    const now = nowIso()
    const patch = {
      status: "completed",
      completedAt: now,
      // El día del reintegro es el vencimiento de la tarea, como lo guarda la etapa 7 del expediente.
      dueAt: `${input.reintegrationDate}T12:00:00.000Z`,
      note: null,
      completedByUserId: access.userId,
    }
    const definition = RE20_TASK_DEFINITIONS.find((task) => task.id === TASK)
    const nextTasks = tasks.some((task) => task.id === TASK)
      ? tasks.map((task) => task.id === TASK ? { ...task, ...patch } : task)
      : [...tasks, { id: TASK, sheet: definition?.sheet ?? "PASO A PASO", label: definition?.label ?? TASK, ...patch }]
    // `updatedByUserId` no cambia: quien registra la reunión no pasa a ser autor del expediente (segregación de la revisión de calidad).
    const [bumped] = await tx.update(preventionIncidentRe20Workspaces).set({
      data: {
        ...workspace.data,
        postAccidentMeeting: { causesReviewed: input.causesReviewed, newMeasures: input.newMeasures, reinstruction: input.reinstruction },
        tasks: nextTasks,
      },
      version: workspace.version + 1,
      updatedAt: now,
    }).where(and(eq(preventionIncidentRe20Workspaces.id, workspace.id), eq(preventionIncidentRe20Workspaces.version, workspace.version)))
      .returning({ id: preventionIncidentRe20Workspaces.id })
    if (!bumped) throw new Error("El expediente RE-20 cambió mientras se registraba la reunión. Inténtalo de nuevo.")

    await tx.insert(preventionIncidentHistory).values({
      id: `inch-${nanoid()}`,
      incidentId: incident.id,
      changeType: "investigation",
      reason: `Reunión post accidente registrada desde el acta ${meeting.code}`,
      changeSet: {
        re20WorkspaceVersion: workspace.version + 1, committeeMeetingId: meeting.id, task: TASK,
        // Lo que había antes en la etapa 7 (un bloque vacío o igual al del acta), por si hay que reconstruirlo.
        previous: { postAccidentMeeting: previousBlock, dueAt: previousTask?.dueAt ?? null, status: previousTask?.status ?? null },
      },
      actorUserId: access.userId,
      createdAt: now,
    })
    await recordModuleHistory(tx, {
      module: "prevention_incident",
      entityType: "re20_workspace",
      entityId: incident.id,
      worksiteId: incident.worksiteId,
      changeType: "updated",
      reason: `Reunión post accidente registrada desde el acta ${meeting.code}`,
      beforeState: { version: workspace.version, postAccidentMeeting: previousBlock, task: previousTask ? { status: previousTask.status ?? null, dueAt: previousTask.dueAt ?? null } : null },
      afterState: { version: workspace.version + 1 },
      actorUserId: access.userId,
    })

    // Como al guardar el expediente: la entrega le avisa a quien sigue (el seguimiento de las medidas).
    const typedTasks = nextTasks as Array<{ id: string; status?: string; responsibleUserId?: string | null }>
    const next = re20NextTaskAfter(TASK, typedTasks, applicable)
    return {
      outcome: { recorded: true },
      ...(next ? { notice: { incident: { id: incident.id, code: incident.code, worksiteId: incident.worksiteId }, taskId: next, tasks: typedTasks, actorId: access.userId, from: { taskId: TASK, at: now } } } : {}),
    }
  })
  if (done.notice) noticeRe20Task(done.notice)
  return done.outcome
}
