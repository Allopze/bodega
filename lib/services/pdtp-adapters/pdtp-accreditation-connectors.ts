/**
 * lib/services/pdtp-adapters/pdtp-accreditation-connectors.ts
 *
 * Conectores thin entre los servicios de dominio de prevención y el motor de
 * auto-acreditación PDTP (`accreditPdtpFromEvent`). Cada conector se llama
 * desde el servicio de dominio correspondiente justo después de que el evento
 * quedó confirmado/cerrado (nunca en borrador).
 *
 * Mapeos de actividad PDTP:
 * - Inspecciones → según el `pdtpActivityNumbers` de la plantilla del run
 *   (campo `pdtpActivityNumbers` en `preventionInspectionTemplates`). Si la
 *   plantilla no declara actividades, el conector es no-op.
 * - Capacitación → números declarados en el `courseVersionId` del curso, o
 *   pasados explícitamente por el caller.
 * - EPP (entrega de equipo) → actividades declaradas en el tipo de EPP o
 *   pasadas explícitamente.
 * - CPHS → constituir el comité acredita la N°11 (PDTP_CPHS_ACTIVITY_NUMBERS).
 * - Revisión por la dirección → N°9.
 * - Aprobación del programa → N°1, en todas las faenas del programa.
 * - Emergencia/Simulacro → actividades pasadas explícitamente o configuradas
 *   en el plan de emergencia.
 *
 * Los conectores generales siguen siendo tolerantes a fallos post-commit. El
 * conector de inspecciones acepta además la transacción fuente: cierre/reapertura
 * y cumplimiento se confirman entonces como una sola operación atómica.
 */

import { and, eq } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { pdtpProgramWorksites, pdtpPrograms, worksites } from "@/db/schema"
import {
  accreditPdtpFromEvent,
  PdtpNoActiveProgramError,
  PdtpWorksiteNotInProgramError,
  revokePdtpAccreditationWithClient,
  type AccreditationInput,
} from "@/lib/services/pdtp/accreditation"
import {
  linkPdtpScheduledInstancesToFulfillment,
  recordPdtpFulfillmentEvent,
  recordPdtpFulfillmentEventOutsideProgram,
  recordPendingPdtpFulfillmentEvent,
  recordPdtpFulfillmentRevocation,
  recordRejectedPdtpFulfillmentEvent,
  recordResolvedPdtpFulfillmentRevocation,
} from "@/lib/services/pdtp/fulfillment"
import { hasPdtpAccreditationTarget } from "@/lib/services/pdtp/instrument-links-contract"
import { recordPdtpTriggerEventSafe } from "@/lib/services/pdtp/trigger-events"
import { PDTP_CPHS_ACTIVITY_NUMBERS } from "@/lib/services/pdtp/worksites"
import { pdtpCatalogActivityIdForLegacyNumber, pdtpCatalogActivityIdsForLegacyNumbers } from "./catalog-activities-2026"

/** N°9: "Reunión revisión gestión preventiva SG-SST". */
const PDTP_MANAGEMENT_REVIEW_ACTIVITY_NUMBER = 9
/** N°1: "Aprobar el Programa de Prevención de Riesgos". */
const PDTP_PROGRAM_APPROVAL_ACTIVITY_NUMBER = 1
/** N°35: "Mantener y actualizar inventario de riesgos MIPER". */
const PDTP_MIPER_ACTIVITY_NUMBER = 35
/** N°83: "Plan emergencia por cada amenaza". */
const PDTP_EMERGENCY_PLAN_ACTIVITY_NUMBER = 83
/** N°7: "Envío de estadística de cada faena (indicadores de seguridad)". */
const PDTP_INDICATORS_ACTIVITY_NUMBER = 7
/** N°79: "Constitución Comité de Gestión de Riesgos de desastres (CGRD)". */
const PDTP_GRD_COMMITTEE_ACTIVITY_NUMBER = 79
/** N°80: "Implementación de matriz GRD". */
const PDTP_GRD_MATRIX_ACTIVITY_NUMBER = 80
/** N°81: "Actas de reunión CGRD". */
const PDTP_GRD_MEETING_ACTIVITY_NUMBER = 81

// ── Helper ────────────────────────────────────────────────────────────────────

/**
 * Ejecuta la acreditación y absorbe errores no críticos (log sin throw).
 * El caller controla si quiere propagar el error; normalmente no lo hace
 * porque el evento ya fue persistido en su propia transacción.
 */
async function safeAccredit(input: AccreditationInput): Promise<void> {
  await recordPdtpFulfillmentEvent(input)
}

// ── Conector: Inspecciones ────────────────────────────────────────────────────

/**
 * Llama desde `completeInspectionRun` o `reviewInspectionRun` cuando la
 * inspección queda en estado `completed` o `reviewed`.
 *
 * @param activityNumbers - Números de actividad PDTP que esta inspección cubre.
 *   Viene de la plantilla de la inspección (`pdtpActivityNumbers`). Si el array
 *   está vacío, es un no-op (inspección no vinculada al PDTP).
 */
export async function onInspectionCompleted(input: {
  runId: string
  worksiteId: string
  completedAt: string
  completedByUserId: string
  activityNumbers?: number[]
  catalogActivityIds?: string[]
  /** Compatibilidades de la plantilla: el motor aplica sus vínculos operativos. */
  instrumentBindingIds?: string[]
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}, client?: Tx): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "inspections",
    eventKey: "inspection_completed",
    sourceType: "inspeccion",
    sourceId: input.runId,
    worksiteId: input.worksiteId,
    occurredAt: input.completedAt,
    payload: { runId: input.runId, completedByUserId: input.completedByUserId },
    client,
  })
  if (!hasPdtpAccreditationTarget(input)) return

  // Cantidad 1 porque el modelo es una inspección por sujeto: el run declara su
  // `subjectResourceId`/`subjectVehicleId`, y la cobertura del PDTP sale de
  // sumar ejecuciones contra el `expectedSubjectCount` de la faena
  // (`lib/services/pdtp/compliance.ts`). Antes había aquí dos parámetros
  // —`coveredSubjectCount`/`expectedSubjectCount`— para una regla de
  // todo-o-nada que ningún llamador alimentó nunca: se retiraron porque una
  // regla que no corre leída en el código se confunde con una que sí.
  const executedQuantity = 1

  const accreditation: AccreditationInput = {
    actorUserId: input.actorUserId ?? input.completedByUserId,
    sourceType: "inspeccion",
    sourceId: input.runId,
    worksiteId: input.worksiteId,
    ...(input.catalogActivityIds?.length ? { catalogActivityIds: input.catalogActivityIds } : { activityNumbers: input.activityNumbers }),
    ...(input.instrumentBindingIds?.length ? { instrumentBindingIds: input.instrumentBindingIds } : {}),
    occurredAt: input.completedAt,
    executedQuantity,
    evidenceRef: `Inspección completada: ${input.runId}`,
    autoApproveByUserId: input.completedByUserId,
  }
  if (client) {
    /* Comparte la transacción con el cierre del run: nunca puede quedar el run
     * completado sin su cumplimiento ni una ejecución PDTP sin la inspección
     * que la respalda.
     *
     * La excepción es "todavía no hay programa activo", y no es una
     * inconsistencia: es el estado de la plataforma durante todo el período en
     * que el programa anual se redacta y se firma. Dejarlo propagar revertía la
     * transacción entera, así que aprobar una plantilla antes de activar el
     * programa —un orden perfectamente posible, porque activar es una decisión
     * y aprobar plantillas es un trámite— impedía **cerrar la inspección**, con
     * un mensaje sobre el PDTP que a quien está en terreno no le dice nada.
     *
     * En ese caso el hecho queda anotado como `pending` **en la misma
     * transacción** y el run se cierra. `reconcilePdtpFulfillmentEvents` lo
     * acredita al activar el programa. Va en la transacción y no por la
     * conexión global a propósito: si el cierre se revierte, el evento se
     * revierte con él. */
    try {
      const result = await accreditPdtpFromEvent(accreditation, client)
      if (result.skippedNotFound.length > 0) {
        throw new Error(
          `La plantilla de inspección referencia actividades PDTP inexistentes: ${result.skippedNotFound.join(", ")}.`,
        )
      }
      if (result.skippedYearClosed) {
        // PREV-C03.6: el año del hecho ya se cerró formalmente. El trabajo de
        // terreno ocurrió y la inspección se cierra igual; el hecho tardío
        // queda rechazado y visible en el libro de cumplimiento.
        await recordRejectedPdtpFulfillmentEvent(accreditation, result, client)
        return
      }
      if (result.skippedOutOfPeriod) {
        throw new Error(
          `La inspección ocurrió en ${result.skippedOutOfPeriod.occurredYear}, fuera del programa PDTP ${result.skippedOutOfPeriod.programYear}.`,
        )
      }
      if (
        result.accredited.length === 0
        && (result.skippedNotLinked?.length || result.noLinkForBindings?.length || result.skippedSubjectRule?.length)
      ) {
        // El instrumento existe pero ninguna actividad lo tiene vinculado en la
        // fecha y faena del hecho (o la regla de sujetos lo descartó): no es un
        // error del cierre. Se deja el rechazo explicado en el libro, en esta
        // misma transacción, para que no sea un hecho que simplemente no cuenta.
        await recordRejectedPdtpFulfillmentEvent(accreditation, result, client)
        return
      }
      // La rama transaccional acredita directamente con el cliente del cierre
      // de la inspección; enlazar aquí, con el mismo cliente, evita que la
      // ocurrencia programada quede pendiente sólo porque el conector necesitó
      // atomicidad con su registro nativo.
      await linkPdtpScheduledInstancesToFulfillment(accreditation, result, client)
    } catch (err) {
      // PREV-I16 (D16): una faena fuera de la membresía del programa vigente
      // no bloquea el cierre. La membresía de un programa activo no se edita,
      // así que bloquear sólo frenaba el trabajo en terreno sin corregir nada:
      // el run se cierra y el hecho queda rechazado, con su motivo, en esta
      // misma transacción. El error lo lanza la resolución, antes de escribir.
      if (err instanceof PdtpWorksiteNotInProgramError) {
        await recordPdtpFulfillmentEventOutsideProgram(accreditation, err, client)
        return
      }
      // "Sin programa activo" queda pendiente. Un número inexistente sigue
      // tumbando el cierre: ése sí hay que corregirlo antes de firmar.
      if (!(err instanceof PdtpNoActiveProgramError)) throw err
      await recordPendingPdtpFulfillmentEvent(accreditation, client)
    }
  } else {
    await safeAccredit(accreditation)
  }
}

/**
 * Revierte la acreditación cuando la inspección deja de sostenerla: se cancela,
 * o se reabre para rectificar.
 *
 * Sin esto el programa anual seguía contando una inspección que el propio
 * motor había anulado —`transitionInspectionRun` borra `compliancePercent`,
 * `executedAt` y `reviewedAt` al reabrir— y con la acreditación de la revisión
 * el desfase era doble: quedaba viva la firma de un run sin firmante.
 *
 * Las ejecuciones ya aprobadas por una persona también se revierten
 * (PREV-B01): `revokePdtpAccreditation` las reporta en `revertedApproved` y
 * deja la reversión en el control de cambios del programa.
 */
export async function onInspectionReverted(input: {
  runId: string
  worksiteId: string
  reason: string
  revokedBy?: string
}, client?: Tx): Promise<void> {
  const revocation = {
    sourceType: "inspeccion" as const,
    sourceId: input.runId,
    worksiteId: input.worksiteId,
    revokedBy: input.revokedBy,
    reason: input.reason,
  }
  if (client) {
    const result = await revokePdtpAccreditationWithClient(revocation, client)
    // PREV-I16: la revocación también queda en el libro, así un `completed`
    // que esperaba la activación del programa no se acredita después.
    await recordResolvedPdtpFulfillmentRevocation(revocation, result, client)
    return
  }
  await recordPdtpFulfillmentRevocation(revocation)
}

// ── Conector: Capacitación ────────────────────────────────────────────────────
// La capacitación acredita por ocurrencia (`prevention-training-occurrences.ts`).
// `onTrainingSessionClosed/Cancelled` se retiraron (M-22, 2026-09-28): nadie
// los llamaba desde que se eliminó el modelo de cursos por persona.

// ── Conector: EPP ─────────────────────────────────────────────────────────────

/**
 * Llama cuando se registra/aprueba una entrega de EPP a trabajadores.
 * La cantidad ejecutada es el número de personas que recibieron el EPP.
 *
 * @param activityNumbers - Números de actividad PDTP que cubre esta entrega.
 */
export async function onEppDeliveryCompleted(input: {
  deliveryId: string
  worksiteId: string
  deliveredAt: string
  workerCount: number
  activityNumbers?: number[]
  catalogActivityIds?: string[]
  evidenceRef?: string
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "epp",
    eventKey: "delivery_completed",
    sourceType: "epp",
    sourceId: input.deliveryId,
    worksiteId: input.worksiteId,
    occurredAt: input.deliveredAt,
    payload: { deliveryId: input.deliveryId, workerCount: input.workerCount },
  })
  const catalogActivityIds = input.catalogActivityIds?.length
    ? input.catalogActivityIds
    : pdtpCatalogActivityIdsForLegacyNumbers(input.activityNumbers ?? [])
  if (catalogActivityIds.length === 0) return

  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "epp",
    sourceId: input.deliveryId,
    worksiteId: input.worksiteId,
    catalogActivityIds,
    occurredAt: input.deliveredAt,
    executedQuantity: Math.max(1, input.workerCount),
    evidenceRef: input.evidenceRef ?? `Entrega EPP: ${input.deliveryId}`,
  })
}

// ── Conector: CPHS ────────────────────────────────────────────────────────────

/**
 * Llama desde `constituteCommittee`: la N°11 del PDTP ("constituir el o los
 * Comités Paritarios cuando proceda") se cumple al crear el comité en la faena.
 *
 * Antes esto colgaba del cierre de un acta (`closeCommitteeMeeting`), que es
 * otra cosa: un acta cerrada prueba que el comité sesionó, no que exista. La
 * reunión mensual además ya no es actividad del PDTP — pasó al programa propio
 * del comité (D5 del diseño 2026-08-12).
 */
export async function onCphsCommitteeConstituted(input: {
  committeeId: string
  worksiteId: string
  constitutedOn: string
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "cphs",
    eventKey: "committee_constituted",
    sourceType: "cphs",
    sourceId: input.committeeId,
    worksiteId: input.worksiteId,
    occurredAt: input.constitutedOn,
    payload: { committeeId: input.committeeId },
  })
  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "cphs",
    sourceId: input.committeeId,
    worksiteId: input.worksiteId,
    catalogActivityIds: pdtpCatalogActivityIdsForLegacyNumbers(PDTP_CPHS_ACTIVITY_NUMBERS),
    occurredAt: input.constitutedOn,
    executedQuantity: 1,
    evidenceRef: `Comité paritario constituido: ${input.committeeId}`,
  })
}

/**
 * Llama desde `closeManagementReview` cuando la revisión por la dirección
 * queda registrada. Acredita la N°9 ("Reunión revisión gestión preventiva
 * SG-SST", responsable Gerencia Legal y RRHH + JDPR + PRF).
 *
 * Apuntaba a la N°14, que es el plan de trabajo del comité paritario y salió
 * del PDTP al programa propio del CPHS (D5). La reunión de revisión de la
 * gestión que registra este módulo es la N°9, no la 14.
 */
export async function onManagementReviewClosed(input: {
  reviewId: string
  worksiteId: string
  heldAt: string
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "cphs",
    eventKey: "management_review_closed",
    sourceType: "cphs",
    sourceId: input.reviewId,
    worksiteId: input.worksiteId,
    occurredAt: input.heldAt,
    payload: { reviewId: input.reviewId },
  })
  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "cphs",
    sourceId: input.reviewId,
    worksiteId: input.worksiteId,
    catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(PDTP_MANAGEMENT_REVIEW_ACTIVITY_NUMBER)],
    occurredAt: input.heldAt,
    executedQuantity: 1,
    evidenceRef: `Revisión por la dirección cerrada: ${input.reviewId}`,
  })
}

// ── Conector: Emergencias ─────────────────────────────────────────────────────

/**
 * Llama desde `completeEmergencyDrill` cuando el simulacro queda `completed`.
 *
 * @param activityNumbers - Números de actividad PDTP del simulacro.
 *   Usualmente declarados en el plan de emergencia. Si vacío, es no-op.
 */
export async function onEmergencyDrillCompleted(input: {
  drillId: string
  worksiteId: string
  executedAt: string
  activityNumbers?: number[]
  catalogActivityIds?: string[]
  /** Compatibilidades del plan: el motor aplica sus vínculos operativos. */
  instrumentBindingIds?: string[]
  /**
   * Posición de la casilla del cronograma que este simulacro cumple, cuando
   * cumple alguna (`preventionEmergencyDrillSlots.year/scheduledMonth/scheduledWeek`).
   * Un simulacro extraordinario no llena casilla y no la trae: el motor
   * entonces resuelve el período con `executedAt`, como antes.
   *
   * Existe para que un simulacro registrado tarde no pague el mes en que
   * llegó el hecho, sino la celda que el programa ya tenía planificada — el
   * mismo criterio que capacitación (`prevention-training-occurrences.ts`).
   */
  plannedPeriod?: { year: number; month: number; week: number }
  /** La ruta del acta. Siempre presente: desde el 2026-09-19 no existe un
   *  camino que cierre un simulacro sin evidencia. */
  evidencePath: string
  /**
   * Quien completó el simulacro (`completeEmergencyDrill`, `access.userId`).
   * M0.4: el cierre de un simulacro con acta real ya es la validación —
   * `accreditPdtpFromEvent` exige además `evidencePath` real para auto-aprobar
   * (`AUTO_APPROVE_SOURCE_TYPES_WITH_REAL_EVIDENCE`); si el motor alguna vez
   * recibiera una ruta sintética, la ejecución queda `submitted` igual.
   */
  completedByUserId: string
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "emergencies",
    eventKey: "drill_completed",
    sourceType: "emergencia",
    sourceId: input.drillId,
    worksiteId: input.worksiteId,
    occurredAt: input.executedAt,
    payload: { drillId: input.drillId },
  })
  if (!hasPdtpAccreditationTarget(input)) return

  await safeAccredit({
    actorUserId: input.actorUserId ?? input.completedByUserId,
    sourceType: "emergencia",
    sourceId: input.drillId,
    worksiteId: input.worksiteId,
    ...(input.catalogActivityIds?.length ? { catalogActivityIds: input.catalogActivityIds } : { activityNumbers: input.activityNumbers }),
    ...(input.instrumentBindingIds?.length ? { instrumentBindingIds: input.instrumentBindingIds } : {}),
    occurredAt: input.executedAt,
    ...(input.plannedPeriod ? { plannedPeriod: input.plannedPeriod } : {}),
    /* Un simulacro es una actividad, no una cuenta de asistentes. Acá iba
     * `Math.max(1, participantCount)`, así que un simulacro con 30 presentes
     * acreditaba cantidad 30 contra una cantidad planificada de 1 e inflaba el
     * indicador del programa. La celda planifica un simulacro; se ejecuta uno. */
    executedQuantity: 1,
    /*
     * EMG-001 (auditoría 2026-09-14) dejó acá el rótulo sintético «Simulacro
     * completado: <id>» —una cadena que se ve como evidencia y no lo es— para
     * los cierres sin acta. Esos cierres ya no existen, así que el rótulo
     * tampoco: siempre se referencia el archivo real.
     */
    evidenceRef: input.evidencePath,
    autoApproveByUserId: input.completedByUserId,
  })
}

// ── Conector: aprobación del propio programa ──────────────────────────────────

/**
 * Llama desde `recordPdtpApprovalDecision` cuando el paso `legal` queda
 * aprobado. La N°1 del programa —"Aprobar el Programa de Prevención de
 * Riesgos"— es autorreferente: se cumple con la firma de Legal y RRHH sobre
 * este mismo programa, así que nadie tiene que marcarla a mano.
 *
 * Acredita en **todas** las faenas declaradas del programa, no en una sola: la
 * planilla y el % de cumplimiento son por faena. Sin membresía sólo expande a
 * todas las faenas activas cuando el programa declaró alcance corporativo;
 * una versión sin alcance no inventa acreditaciones.
 *
 * Idempotente por construcción: la clave del motor incluye `sourceId`, que acá
 * es el id del programa.
 */
export async function onPdtpProgramLegallyApproved(input: {
  programId: string
  approvedAt: string
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  const [[program], members] = await Promise.all([
    db.select({ appliesToAllWorksites: pdtpPrograms.appliesToAllWorksites })
      .from(pdtpPrograms)
      .where(eq(pdtpPrograms.id, input.programId))
      .limit(1),
    db.select({ worksiteId: pdtpProgramWorksites.worksiteId })
      .from(pdtpProgramWorksites)
      .where(and(
        eq(pdtpProgramWorksites.programId, input.programId),
        eq(pdtpProgramWorksites.isActive, true),
      )),
  ])

  const worksiteIds = members.length > 0
    ? members.map((row) => row.worksiteId)
    : program?.appliesToAllWorksites
      ? (await db.select({ id: worksites.id }).from(worksites).where(eq(worksites.isActive, true))).map((row) => row.id)
      : []

  for (const worksiteId of worksiteIds) {
    await safeAccredit({
      actorUserId: input.actorUserId ?? null,
      sourceType: "aprobacion_programa",
      sourceId: input.programId,
      worksiteId,
      programId: input.programId,
      catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(PDTP_PROGRAM_APPROVAL_ACTIVITY_NUMBER)],
      occurredAt: input.approvedAt,
      executedQuantity: 1,
      evidenceRef: `Programa aprobado por Legal y RRHH: ${input.programId}`,
    })
  }
}

// ── Conector: MIPER ───────────────────────────────────────────────────────────

/**
 * Llama desde `approveMiperFinal` cuando la versión queda sellada, después del
 * commit.
 *
 * Cada versión sellada es una actualización del inventario (N°35). La MIPER es
 * un documento vivo: la clave de idempotencia lleva la versión para que cada
 * actualización aprobada cuente una vez y sólo una.
 */
export async function onRiskMatrixPublished(input: {
  matrixId: string
  worksiteId: string
  matrixVersion: number
  publishedAt: string
  entryCount: number
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "miper",
    eventKey: "review_published",
    sourceType: "miper",
    sourceId: `miper:${input.matrixId}:v${input.matrixVersion}`,
    worksiteId: input.worksiteId,
    occurredAt: input.publishedAt,
    payload: { matrixId: input.matrixId, matrixVersion: input.matrixVersion, entryCount: input.entryCount },
  })
  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "miper",
    sourceId: `miper:${input.matrixId}:v${input.matrixVersion}`,
    worksiteId: input.worksiteId,
    catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(PDTP_MIPER_ACTIVITY_NUMBER)],
    occurredAt: input.publishedAt,
    executedQuantity: 1,
    evidenceRef: `MIPER v${input.matrixVersion} aprobada: ${input.matrixId}`,
    metadata: { matrixVersion: input.matrixVersion, entryCount: input.entryCount },
  })
}

// ── Conector: Documentación SST ───────────────────────────────────────────────

/**
 * Llama desde `publishDocumentVersion` cuando la versión queda vigente.
 *
 * @param activityNumbers - Los que declara el **tipo** del documento
 *   (`sst_document_types.pdtp_activity_numbers`). Vacío es no-op: la enorme
 *   mayoría de los documentos no acredita nada del programa.
 */
export async function onDocumentVersionPublished(input: {
  documentId: string
  versionId: string
  worksiteId: string
  publishedAt: string
  activityNumbers?: number[]
  catalogActivityIds?: string[]
  /** Compatibilidades del tipo documental: el motor aplica sus vínculos operativos. */
  instrumentBindingIds?: string[]
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "documentation",
    eventKey: "document_published",
    sourceType: "documento",
    sourceId: `documento:${input.versionId}`,
    worksiteId: input.worksiteId,
    occurredAt: input.publishedAt,
    payload: { documentId: input.documentId, versionId: input.versionId },
  })
  if (!hasPdtpAccreditationTarget(input)) return

  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "documento",
    sourceId: `documento:${input.versionId}`,
    worksiteId: input.worksiteId,
    ...(input.catalogActivityIds?.length ? { catalogActivityIds: input.catalogActivityIds } : { activityNumbers: input.activityNumbers }),
    ...(input.instrumentBindingIds?.length ? { instrumentBindingIds: input.instrumentBindingIds } : {}),
    occurredAt: input.publishedAt,
    executedQuantity: 1,
    evidenceRef: `Versión de documento publicada: ${input.versionId}`,
    metadata: { documentId: input.documentId },
  })
}

/**
 * Llama desde `acknowledgeDocumentVersion` cuando una persona acusa recibo.
 *
 * La difusión se mide por cobertura: una acreditación por acuse, y el padrón son
 * los destinatarios. Por eso el `sourceId` lleva al destinatario y no a la
 * versión — si llevara la versión, el segundo acuse sería un reintento
 * idempotente del primero y la cobertura nunca pasaría de uno.
 */
export async function onDocumentAcknowledged(input: {
  versionId: string
  targetId: string
  worksiteId: string
  acknowledgedAt: string
  activityNumbers?: number[]
  catalogActivityIds?: string[]
  /** Compatibilidades del tipo documental (acuse): el motor aplica sus vínculos operativos. */
  instrumentBindingIds?: string[]
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "documentation",
    eventKey: "document_acknowledged",
    sourceType: "documento",
    sourceId: `acuse:${input.versionId}:${input.targetId}`,
    worksiteId: input.worksiteId,
    occurredAt: input.acknowledgedAt,
    payload: { versionId: input.versionId, targetId: input.targetId },
  })
  if (!hasPdtpAccreditationTarget(input)) return

  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "documento",
    sourceId: `acuse:${input.versionId}:${input.targetId}`,
    worksiteId: input.worksiteId,
    ...(input.catalogActivityIds?.length ? { catalogActivityIds: input.catalogActivityIds } : { activityNumbers: input.activityNumbers }),
    ...(input.instrumentBindingIds?.length ? { instrumentBindingIds: input.instrumentBindingIds } : {}),
    occurredAt: input.acknowledgedAt,
    executedQuantity: 1,
    evidenceRef: `Acuse de recibo registrado: ${input.targetId}`,
    metadata: { versionId: input.versionId },
  })
}

// ── Conector: plan de emergencia publicado ────────────────────────────────────

/**
 * Llama desde `approveEmergencyPlan`, después del commit. Acredita la N°83
 * ("Plan emergencia por cada amenaza").
 *
 * Es un conector aparte de `onEmergencyDrillCompleted` a propósito: hasta ahora
 * lo único que acreditaba en el módulo era completar un simulacro, así que la
 * N°83 quedaba huérfana —declarar su número en el plan sólo la habría acreditado
 * al correr un simulacro, que es la N°84 y es otra cosa—.
 *
 * La cantidad son los **escenarios**, no el plan: el programa la planifica por
 * amenaza (decisión D13), y la aprobación ya exige que el plan tenga al menos un
 * escenario, así que el número nunca es cero.
 */
export async function onEmergencyPlanApproved(input: {
  planId: string
  worksiteId: string
  planCode: string
  approvedAt: string
  scenarioCount: number
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "emergencies",
    eventKey: "plan_approved",
    sourceType: "emergencia",
    sourceId: `plan:${input.planId}`,
    worksiteId: input.worksiteId,
    occurredAt: input.approvedAt,
    payload: { planId: input.planId, planCode: input.planCode, scenarioCount: input.scenarioCount },
  })
  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "emergencia",
    sourceId: `plan:${input.planId}`,
    worksiteId: input.worksiteId,
    catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(PDTP_EMERGENCY_PLAN_ACTIVITY_NUMBER)],
    occurredAt: input.approvedAt,
    // PRV-19 #16 (auditoría 2026-09-28): un plan aprobado es una ejecución de la
    // N°83, no una por escenario; la cantidad de escenarios queda en metadatos.
    executedQuantity: 1,
    evidenceRef: `Plan de emergencia aprobado: ${input.planCode}`,
    metadata: { planCode: input.planCode, scenarioCount: input.scenarioCount },
  })
}

// ── Conector: cierre del período de indicadores ───────────────────────────────

/**
 * Llama desde `closeSafetyIndicatorPeriod`, después del commit. Acredita la
 * N°7 ("Envío de estadística de cada faena"): el hecho que la actividad mide
 * es el cierre del mes, no el simple ingreso de cifras —`upsertSafetyIndicatorMonth`
 * es un teclado sin estado y `upsertSafetyIndicatorDenominator` deja el mes en
 * `draft`/`pending_review`, ninguno de los dos es un cumplimiento—.
 *
 * `sourceId` lleva el snapshot, no el período: un re-cierre (`closeReason`
 * corregido) genera un snapshot nuevo y por tanto una fila propia, coherente
 * con que cada snapshot es la versión vigente de ese mes.
 *
 * `occurredAt` es el `closedAt`, no el mes que se cierra: un diciembre cerrado
 * en enero cae fuera del año del programa si se sellara con el mes, y el
 * motor no acreditaría nada. El cierre real ocurrió cuando se pulsó "cerrar".
 */
export async function onSafetyIndicatorPeriodClosed(input: {
  worksiteId: string
  snapshotId: string
  year: number
  month: number
  closedAt: string
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "indicators",
    eventKey: "period_closed",
    sourceType: "indicadores",
    sourceId: `indicadores:${input.snapshotId}`,
    worksiteId: input.worksiteId,
    occurredAt: input.closedAt,
    payload: { snapshotId: input.snapshotId, year: input.year, month: input.month },
  })
  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "indicadores",
    sourceId: `indicadores:${input.snapshotId}`,
    worksiteId: input.worksiteId,
    catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(PDTP_INDICATORS_ACTIVITY_NUMBER)],
    occurredAt: input.closedAt,
    // PRV-19 #15 (auditoría 2026-09-28): acredita el mes del indicador, no el
    // del cierre. Cerrar agosto en septiembre pagaba septiembre, y diciembre
    // cerrado en enero caía en el programa del año siguiente.
    plannedPeriod: { year: input.year, month: input.month, week: 4 },
    executedQuantity: 1,
    evidenceRef: `Período de indicadores ${input.year}-${String(input.month).padStart(2, "0")} cerrado.`,
    metadata: { year: input.year, month: input.month },
  })
}

/**
 * Revierte la N°7 cuando un período cerrado se reabre.
 *
 * **El `snapshotId` es obligatorio y no es un detalle.** La revocación busca la
 * ejecución por `sourceType` y `sourceId` exactos, y el cierre la selló con
 * `indicadores:${snapshotId}`. Esta función estuvo escrita —y sin cablear—
 * usando el `worksiteId` en su lugar: conectada así habría revocado **cero**
 * ejecuciones y habría dejado un evento `revoked` en el libro afirmando algo
 * que no ocurrió. Un par acreditar/revertir que no comparte clave no es un par.
 *
 * Se dispara después del commit, con el patrón acumulador: `reopenClosedPeriod`
 * devuelve qué hay que revocar y no revoca nada por su cuenta, porque corre
 * dentro de la transacción de quien la llama y esta función abre la suya.
 */
export async function onSafetyIndicatorPeriodReopened(input: {
  worksiteId: string
  snapshotId: string
  year: number
  month: number
  reason: string
}): Promise<void> {
  await recordPdtpFulfillmentRevocation({
    sourceType: "indicadores",
    sourceId: `indicadores:${input.snapshotId}`,
    worksiteId: input.worksiteId,
    reason: input.reason,
  })
}

// ── Conector: CGRD del DS 44 (G15) ────────────────────────────────────────────

/**
 * Llama desde `constituteGrdCommittee` o desde `designateGrdCoordinator`: la
 * N°79 se cumple con **el órgano que corresponda a la dotación** —hasta 25
 * personas, coordinador; desde 26, comité— y las dos vías acreditan la misma
 * actividad.
 *
 * `kind` no es cosmético: entra en el `sourceId` (para que un comité y un
 * coordinador de la misma faena no compartan clave idempotente) y decide el
 * texto de la evidencia. Antes la vía del coordinador reusaba el conector del
 * comité pasándole `committeeId: "coordinator:<id>"`, así que la ejecución
 * quedaba con una referencia que afirmaba un comité constituido donde sólo
 * hubo una designación — falso ante quien audite el expediente.
 */
export async function onGrdStructureEstablished(input: {
  kind: "committee" | "coordinator"
  id: string
  worksiteId: string
  establishedOn: string
  evidenceUrl: string
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "cgrd",
    eventKey: "structure_established",
    sourceType: "cgrd",
    sourceId: `cgrd-${input.kind}:${input.id}`,
    worksiteId: input.worksiteId,
    occurredAt: input.establishedOn,
    payload: { kind: input.kind, id: input.id },
  })
  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "cgrd",
    sourceId: `cgrd-${input.kind}:${input.id}`,
    worksiteId: input.worksiteId,
    catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(PDTP_GRD_COMMITTEE_ACTIVITY_NUMBER)],
    occurredAt: input.establishedOn,
    executedQuantity: 1,
    evidenceRef: input.evidenceUrl,
    metadata: { kind: input.kind },
  })
}

/** Llama desde `publishGrdMatrix` cuando la matriz GRD queda `published`. */
export async function onGrdMatrixPublished(input: {
  matrixId: string
  worksiteId: string
  matrixVersion: number
  publishedAt: string
  threatCount: number
  evidenceUrl: string
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "cgrd",
    eventKey: "matrix_published",
    sourceType: "cgrd",
    sourceId: `cgrd-matrix:${input.matrixId}`,
    worksiteId: input.worksiteId,
    occurredAt: input.publishedAt,
    payload: { matrixId: input.matrixId, matrixVersion: input.matrixVersion, threatCount: input.threatCount },
  })
  await safeAccredit({
    actorUserId: input.actorUserId ?? null,
    sourceType: "cgrd",
    sourceId: `cgrd-matrix:${input.matrixId}`,
    worksiteId: input.worksiteId,
    catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(PDTP_GRD_MATRIX_ACTIVITY_NUMBER)],
    occurredAt: input.publishedAt,
    executedQuantity: 1,
    evidenceRef: input.evidenceUrl,
    metadata: { matrixVersion: input.matrixVersion, threatCount: input.threatCount },
  })
}

/**
 * Llama desde `recordGrdMeeting` cuando el acta queda registrada. A diferencia
 * del CPHS —que no acredita su reunión mensual porque esa actividad salió
 * del PDTP (D5)— la N°81 sí es una actividad propia del programa.
 */
export async function onGrdMeetingClosed(input: {
  meetingId: string
  worksiteId: string
  /** Cuándo se realizó la sesión — no cuándo se digitó el acta: es la fecha
   *  con la que el motor resuelve el período y el año del programa. */
  heldOn: string
  evidenceUrl: string
  /**
   * Posición de la casilla de sesión que esta acta cumple, cuando cumple
   * alguna (`preventionGrdMeetingSlots.year/scheduledMonth/scheduledWeek`).
   * Una sesión extraordinaria no llena casilla y no la trae: el motor
   * resuelve el período con `heldOn`, como antes.
   *
   * Sin esto, un acta cargada después de que el mes planificado ya cerró
   * acreditaba el mes de la digitación en vez de la celda que el programa
   * esperaba.
   */
  plannedPeriod?: { year: number; month: number; week: number }
  /**
   * Quien registró el acta (`recordGrdMeeting`, `access.userId`). M0.4: el
   * acta ya exige `evidenceUrl` real por validación
   * (`lib/validation/prevention-module/cgrd.ts`), así que en la práctica esta
   * fuente siempre auto-aprueba — el gate de evidencia real lo aplica
   * igualmente `accreditPdtpFromEvent`, no este conector.
   */
  recordedByUserId: string
  /** PRV-02: quién registró el hecho de origen. */
  actorUserId?: string | null
}): Promise<void> {
  await recordPdtpTriggerEventSafe({
    connectorKey: "cgrd",
    eventKey: "meeting_closed",
    sourceType: "cgrd",
    sourceId: `cgrd-meeting:${input.meetingId}`,
    worksiteId: input.worksiteId,
    occurredAt: input.heldOn,
    payload: { meetingId: input.meetingId },
  })
  await safeAccredit({
    actorUserId: input.actorUserId ?? input.recordedByUserId,
    sourceType: "cgrd",
    sourceId: `cgrd-meeting:${input.meetingId}`,
    worksiteId: input.worksiteId,
    catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(PDTP_GRD_MEETING_ACTIVITY_NUMBER)],
    occurredAt: input.heldOn,
    executedQuantity: 1,
    evidenceRef: input.evidenceUrl,
    ...(input.plannedPeriod ? { plannedPeriod: input.plannedPeriod } : {}),
    autoApproveByUserId: input.recordedByUserId,
  })
}
