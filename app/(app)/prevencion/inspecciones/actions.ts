"use server"

import { actionErrorResult } from "@/lib/actions/action-error-result"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { guardAnyPermission, guardPermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  approveInspectionTemplate,
  assertProgramInScope,
  closeInspectionFinding,
  completeInspectionRun,
  createFindingCapa,
  createInspectionProgram,
  createInspectionRun,
  deleteAnswerEvidence,
  importInspectionTemplate,
  inspectionErrorCodeOf,
  linkInspectionTemplateSource,
  registerDeviation,
  registerInspectionPreventiveAction,
  remindInspectionReview,
  remindTemplateApproval,
  removeDeviation,
  retireInspectionTemplate,
  reviewInspectionRun,
  rollbackInspectionTemplate,
  saveInspectionAnswers,
  saveInspectionParticipants,
  setInspectionTemplateParity,
  setInspectionTemplatePdtpActivities,
  transitionInspectionRun,
  updateInspectionProgram,
  type InspectionAccess,
} from "@/lib/services/prevention-inspections"
import {
  promoteUnclassifiedDeviation,
  setTemplateDeviation,
} from "@/lib/services/prevention-deviations"
import { releaseEquipmentHoldWithSignature } from "@/lib/services/prevention-equipment-holds"
import { signatureCaptureSchema } from "@/lib/prevention/signatures"
import { materializeProgramRuns } from "@/lib/services/prevention-inspection-scheduler"
import type { ActionState } from "@/lib/validation/prevention"
import { revalidateOperationalViews } from "@/lib/services/operational-cache"
import { assertInspectionOperationEnabled } from "@/lib/services/prevention-inspections"
import { scheduleGeneratedDocumentDrain } from "@/lib/services/generated-documents/schedule"

const BASE = "/prevencion/inspecciones"

function accessFromSession(session: Awaited<ReturnType<typeof guardPermission>>["session"]): InspectionAccess {
  if (!session) throw new Error("Sesión no disponible.")
  return { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions }
}

/**
 * Qué se invalida tras una operación. Por defecto todo lo operacional
 * (`/dashboard`, `/pendientes` y los contadores del menú), que es lo correcto
 * cuando la operación cambia una etapa de trabajo. Guardar respuestas de una
 * inspección que ya está en ejecución no cambia ninguna: invalidarlo en cada
 * autoguardado (~1,2 s) recalculaba el centro operacional para nada.
 */
type RevalidateDecision = { operational: boolean; worksiteId?: string | null }
type RunOptions = { revalidate?: (result: unknown) => RevalidateDecision }

// La autorización se resuelve en cada acción, no dentro de este helper; el
// toggle del submódulo sí, que es uno solo para todo el motor.
async function run(
  access: InspectionAccess,
  operation: (access: InspectionAccess) => Promise<unknown>,
  /**
   * Datos que el cliente necesita de vuelta. Se usa para devolver la nueva
   * `version` del run tras guardar respuestas: el detalle mantiene su
   * `expectedVersion` en estado local y sin esto quedaría obsoleto en cuanto
   * el guardado sube la versión (C-02).
   */
  extract?: (result: unknown) => ActionState["data"],
  options?: RunOptions,
): Promise<ActionState> {
  try {
    await assertInspectionOperationEnabled()
    const result = await operation(access)
    const decision = options?.revalidate?.(result) ?? { operational: true }
    if (decision.operational) {
      revalidateOperationalViews([BASE, `${BASE}/plantillas`, `${BASE}/programacion`], { worksiteId: decision.worksiteId })
    } else {
      revalidatePath(BASE)
    }
    // Sin esto una respuesta, un cierre o una revisión recién guardada sigue
    // mostrando el valor anterior al volver al detalle, porque la ruta
    // dinámica no la cubre `BASE`.
    // La ruta dinámica conserva su propia invalidación explícita; los
    // detalles no comparten un identificador estable en este helper. También
    // sincroniza `run.version` y las respuestas guardadas del cliente: se
    // mantiene aunque la operación no sea operacional.
    revalidatePath(`${BASE}/[runId]`, "page")
    return { ok: true, data: extract?.(result) }
  } catch (error) {
    const failure = actionErrorResult(error, "No se pudo completar la operación.")
    // Un rechazo con código deja al cliente distinguir un conflicto de versión
    // (se arregla recuperando) de un error que reintentar no corrige.
    const code = inspectionErrorCodeOf(error)
    return code ? { ...failure, data: { code } } : failure
  }
}

/** Folio de la OT que abrió la derivación (hallazgos de equipo), para confirmarlo al usuario. */
function workOrderOf(result: unknown): ActionState["data"] {
  const value = result as { workOrder?: { id?: unknown; folio?: unknown } | null; workOrderSkipped?: unknown } | null
  const workOrder = value?.workOrder
  if (!workOrder || typeof workOrder.id !== "string" || typeof workOrder.folio !== "string") {
    return typeof value?.workOrderSkipped === "string" ? { workOrderSkipped: value.workOrderSkipped } : undefined
  }
  return { workOrderId: workOrder.id, workOrderFolio: workOrder.folio }
}

/** Versión del run devuelta por el servicio, para refrescar el CAS del cliente. */
function versionOf(result: unknown): ActionState["data"] {
  const version = (result as { version?: number; run?: { version?: number } } | null)?.version
    ?? (result as { run?: { version?: number } } | null)?.run?.version
  return typeof version === "number" ? { version } : undefined
}

/**
 * Las acciones que pueden pasar la ejecución de `planned` a `in_progress` (registrar una
 * desviación o una acción preventiva) devuelven la versión resultante como `runVersion`,
 * para que el cliente no choque con su propio bloqueo optimista en el siguiente guardado.
 */
function runVersionOf(result: unknown): ActionState["data"] {
  const version = (result as { runVersion?: unknown } | null)?.runVersion
  return typeof version === "number" ? { version } : undefined
}

/** I-08: nombres notificados, para que el botón confirme a quién le llegó. */
function notifiedOf(result: unknown): ActionState["data"] {
  const notified = (result as { notified?: unknown } | null)?.notified
  return Array.isArray(notified) ? { notified } : undefined
}

/** Guardar respuestas también devuelve las claves persistidas para que una
 * fotografía elegida antes del primer guardado pueda adjuntarse en el mismo
 * gesto, sin una recarga ni una segunda pasada por el checklist. */
function versionAndAnswerRefsOf(result: unknown): ActionState["data"] {
  const data = versionOf(result)
  const answerRefs = (result as { answerRefs?: unknown } | null)?.answerRefs
  return data && Array.isArray(answerRefs) ? { ...data, answerRefs } : data
}

export async function importInspectionTemplateAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => importInspectionTemplate(input, access))
}

export async function setInspectionTemplatePdtpActivitiesAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => setInspectionTemplatePdtpActivities(input, access))
}

/**
 * Declara la paridad de una plantilla documental contra su planilla oficial.
 *
 * Con `inspections:approve` y no con `manage`: contrastar la transcripción con
 * el papel es un acto de verificación, el mismo que después habilita el
 * instrumento, no parte de administrarlo.
 */
export async function setInspectionTemplateParityAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:approve")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => setInspectionTemplateParity(input, access))
}

/**
 * Vincula la planilla oficial de un borrador que se incorporó sin ella.
 *
 * Con `inspections:manage` y no con `approve`, a diferencia de la paridad: elegir
 * qué archivo respalda al instrumento es administrarlo; contrastarlo con el
 * papel y habilitarlo es lo que pide el permiso de aprobación. Cambiar la fuente
 * deja la paridad pendiente otra vez.
 */
export async function linkInspectionTemplateSourceAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => linkInspectionTemplateSource(input, access))
}

export async function approveInspectionTemplateAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:approve")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => approveInspectionTemplate(input, access))
}

/**
 * Retira una plantilla. Mismo permiso que aprobarla: quien habilita un
 * instrumento es quien puede sacarlo de circulación.
 */
export async function retireInspectionTemplateAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:approve")
  if (guard.error) return guard.error
  return run(
    accessFromSession(guard.session),
    (access) => retireInspectionTemplate(input, access),
    // El resultado decide el mensaje: borrada sin uso, o retirada con sus
    // ejecuciones conservadas y sus programaciones activas dejando de generar.
    (result) => {
      const info = result as { outcome?: unknown; runs?: unknown; programs?: unknown; activePrograms?: unknown } | null
      const outcome = info?.outcome
      return {
        outcome: outcome === "deleted" || outcome === "superseded" ? outcome : undefined,
        runs: typeof info?.runs === "number" ? info.runs : undefined,
        programs: typeof info?.programs === "number" ? info.programs : undefined,
        activePrograms: typeof info?.activePrograms === "number" ? info.activePrograms : undefined,
      }
    },
  )
}

export async function rollbackInspectionTemplateAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:approve")
  if (guard.error) return guard.error
  return run(
    accessFromSession(guard.session),
    (access) => rollbackInspectionTemplate(input, access),
    // Cuántas programaciones y ejecuciones planificadas pasaron a la versión restaurada.
    (result) => {
      const info = result as { restored?: unknown; programs?: unknown; plannedRuns?: unknown } | null
      return {
        restored: typeof info?.restored === "string" ? info.restored : undefined,
        programs: typeof info?.programs === "number" ? info.programs : undefined,
        plannedRuns: typeof info?.plannedRuns === "number" ? info.plannedRuns : undefined,
      }
    },
  )
}

export async function createInspectionProgramAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => createInspectionProgram(input, access))
}

export async function updateInspectionProgramAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => updateInspectionProgram(input, access))
}

/**
 * "Ejecutar ahora": materializa la inspección del programa bajo demanda, por el
 * mismo camino que usa el cron diario. Sin dos rutas de creación no hay dos
 * comportamientos que diverjan.
 */
export async function runProgramNowAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:manage")
  if (guard.error) return guard.error
  const { programId } = z.object({ programId: z.string().min(1) }).parse(input)
  return run(accessFromSession(guard.session), async (access) => {
    // El materializador no recibe `InspectionAccess` (el cron no tiene sesión),
    // así que el alcance de faena se comprueba aquí antes de invocarlo.
    await assertProgramInScope(programId, access)
    const result = await materializeProgramRuns({ programId })
    if (result.created === 0 && result.skippedTemplate > 0) {
      throw new Error("La plantilla del programa ya no está aprobada.")
    }
    if (result.created === 0) {
      throw new Error("La inspección de este período ya existe.")
    }
    return result
  }, (result) => {
    const created = (result as { createdRuns?: unknown } | null)?.createdRuns
    if (!Array.isArray(created) || !created[0] || typeof created[0] !== "object") return undefined
    const first = created[0] as { id?: unknown; code?: unknown }
    return typeof first.id === "string" ? { runId: first.id, runCode: typeof first.code === "string" ? first.code : undefined } : undefined
  })
}

export async function createInspectionRunAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:execute")
  if (guard.error) return guard.error
  // Devuelve el id para poder abrir la inspección recién creada, igual que
  // `runProgramNowAction`: crear y quedarse en la bandeja obligaba a buscar la
  // fila a mano, y crear una inspección es para ejecutarla ahora (INS-09).
  return run(
    accessFromSession(guard.session),
    (access) => createInspectionRun(input, access),
    (result) => {
      const created = (result as { run?: { id?: unknown; code?: unknown } } | null)?.run
      if (!created || typeof created.id !== "string") return undefined
      return { runId: created.id, runCode: typeof created.code === "string" ? created.code : undefined }
    },
  )
}

export async function saveInspectionAnswersAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:execute")
  if (guard.error) return guard.error
  return run(
    accessFromSession(guard.session),
    (access) => saveInspectionAnswers(input, access),
    versionAndAnswerRefsOf,
    {
      // Solo la primera vez, cuando la ejecución pasa de planificada a en curso, cambia algo que
      // vea el centro operacional. Si el servicio no informa `statusChanged`, se invalida (lo
      // conservador); lo que se evita es invalidarlo en cada autoguardado.
      revalidate: (result) => {
        const info = result as { statusChanged?: unknown; worksiteId?: unknown } | null
        return {
          operational: info?.statusChanged !== false,
          worksiteId: typeof info?.worksiteId === "string" ? info.worksiteId : undefined,
        }
      },
    },
  )
}

export async function saveInspectionParticipantsAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:execute")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => saveInspectionParticipants(input, access))
}

export async function completeInspectionRunAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:execute")
  if (guard.error) return guard.error
  const state = await run(
    accessFromSession(guard.session),
    (access) => completeInspectionRun(input, access),
    versionOf,
    {
      revalidate: (result) => {
        const worksiteId = (result as { run?: { worksiteId?: unknown } } | null)?.run?.worksiteId
        return { operational: true, worksiteId: typeof worksiteId === "string" ? worksiteId : undefined }
      },
    },
  )
  // El informe se imprime con esta sesión después de responder (Cloudreve).
  if (state.ok) await scheduleGeneratedDocumentDrain(guard.session.user.id)
  return state
}

export async function createFindingCapaAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:execute")
  if (guard.error) return guard.error
  const state = await run(
    accessFromSession(guard.session),
    (access) => createFindingCapa(input, access),
    workOrderOf,
  )
  // Con un equipo como sujeto la derivación abrió una OT: la lista de
  // Mantención (y su panel) tiene que verla sin esperar al siguiente refresco.
  if (state.ok && state.data?.workOrderId) {
    revalidatePath("/mantencion/ot")
    revalidatePath("/mantencion/panel")
  }
  return state
}

export async function reviewInspectionRunAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:review")
  if (guard.error) return guard.error
  const state = await run(accessFromSession(guard.session), (access) => reviewInspectionRun(input, access))
  if (state.ok) await scheduleGeneratedDocumentDrain(guard.session.user.id)
  return state
}

const releaseHoldSchema = z.object({
  holdId: z.string().min(1),
  releaseNote: z.string().trim().min(5, "Escribe qué se corrigió antes de liberar el equipo.").max(3000),
  signature: signatureCaptureSchema,
  overrideOpenWorkOrder: z.boolean().optional(),
})

/**
 * Libera un equipo del «No operar» con nota y firma (CTL-02). Quien revisa
 * inspecciones libera siempre; quien las ejecuta, sólo cuando la orden de
 * trabajo correctiva ya no está abierta (lo resuelve el servicio).
 */
export async function releaseEquipmentHoldAction(input: unknown): Promise<ActionState> {
  const guard = await guardAnyPermission(["prevention:inspections:review", "prevention:inspections:execute"])
  if (guard.error) return guard.error
  return run(
    accessFromSession(guard.session),
    async (access) => releaseEquipmentHoldWithSignature(releaseHoldSchema.parse(input), access),
    undefined,
    { revalidate: () => ({ operational: true }) },
  )
}

/**
 * Cancelar una inspección que ya no corresponde. El esquema soportaba el estado
 * `cancelled` con sus tres campos y su CHECK desde el principio, y nada podía
 * escribirlo: una planificada obsoleta quedaba viva para siempre en la cola de
 * pendientes (A-04).
 */
export async function cancelInspectionRunAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:manage")
  if (guard.error) return guard.error
  return run(
    accessFromSession(guard.session),
    (access) => transitionInspectionRun({ ...(input as object), toStatus: "cancelled" }, access),
    versionOf,
  )
}

/**
 * Reabrir para rectificar. Sin esto, un error de tipeo en una inspección ya
 * declarada quedaba firmado para siempre (A-05).
 */
export async function reopenInspectionRunAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:review")
  if (guard.error) return guard.error
  return run(
    accessFromSession(guard.session),
    (access) => transitionInspectionRun({ ...(input as object), toStatus: "in_progress" }, access),
    versionOf,
  )
}

/** Cierre manual de un hallazgo sin CAPA; los que la tienen se cierran con ella. */
export async function closeInspectionFindingAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:review")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => closeInspectionFinding(input, access))
}

/**
 * I-08 (auditoría UI/UX 2026-08-25): recordatorio manual de que una inspección
 * espera revisión. No es destructivo — sólo `view`, no `review` — el tope de
 * un recordatorio por día lo pone la deduplicación de la notificación.
 */
export async function remindInspectionReviewAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:view")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => remindInspectionReview(input, access), notifiedOf)
}

/** I-15: solicitar aprobación de un borrador desde quien lo incorporó sin poder aprobarlo. */
export async function remindTemplateApprovalAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => remindTemplateApproval(input, access), notifiedOf)
}

/* ── Qué desviaciones ofrece cada instrumento ─────────────────────────────
 * La lista maestra se mantiene en Administración; acá sólo se elige cuáles de
 * ella ofrece este instrumento y con qué gravedad. Eso es calibrarlo, y va con
 * el mismo permiso que administra los instrumentos.
 */

/** Marca, desmarca o recalibra una desviación del maestro en un instrumento. */
export async function setTemplateDeviationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:manage")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => setTemplateDeviation(input, access))
}

/**
 * Saca una desviación de la cola de "Otra" y la incorpora al maestro.
 *
 * Pide `admin:deviation_catalog` porque crea una entrada del catálogo
 * transversal, no sólo calibra este instrumento; el servicio revalida además
 * el permiso de calibración.
 */
export async function promoteUnclassifiedDeviationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("admin:deviation_catalog")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => promoteUnclassifiedDeviation(input, access))
}

/* ── Desviaciones en terreno ──────────────────────────────────────────────
 * Registrar es ejecutar (`:execute`); elegir qué ofrece el instrumento es
 * calibrarlo (`:manage`). Son dos actos distintos y por eso dos permisos.
 */

export async function registerDeviationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:execute")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => registerDeviation(input, access), runVersionOf)
}

export async function registerInspectionPreventiveActionAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:execute")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => registerInspectionPreventiveAction(input, access), runVersionOf)
}

export async function removeDeviationAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:execute")
  if (guard.error) return guard.error
  return run(accessFromSession(guard.session), (access) => removeDeviation(input, access))
}

/* ── Evidencia fotográfica de una respuesta ───────────────────────────────
 * Quitar una foto es editar la inspección (`:execute`), igual que adjuntarla.
 * Hasta ahora el servicio existía y ninguna pantalla lo llamaba: una foto
 * equivocada dejaba el ítem imposible de corregir, porque el servidor exige
 * quitar las fotografías antes de dejar una respuesta sin contestar.
 */

export async function removeAnswerEvidenceAction(input: unknown): Promise<ActionState> {
  const guard = await guardPermission("prevention:inspections:execute")
  if (guard.error) return guard.error
  return run(
    accessFromSession(guard.session),
    (access) => deleteAnswerEvidence(input as { evidenceId: string }, access),
    (result) => {
      const info = result as { answerId?: unknown; remaining?: unknown } | null
      return {
        answerId: typeof info?.answerId === "string" ? info.answerId : undefined,
        remaining: typeof info?.remaining === "number" ? info.remaining : undefined,
      }
    },
    // Quitar una foto no cambia ninguna etapa de trabajo.
    { revalidate: () => ({ operational: false }) },
  )
}
