import { z } from "zod"
import { eq, and, inArray, desc, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { sstEvaluations, sstEvaluationVisits, sstResponses, sstScheduledFollowups, sstWeeklyEvaluations, type SstEvaluation } from "@/db/schema/sst"
import { workers, worksites } from "@/db/schema/worksites"
import { preventionCapaActions } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { addDays } from "@/lib/sst/date"
import { getDefinition } from "@/lib/sst/definitions/index"
import { isPersonEvaluationDefinition } from "@/lib/sst/definitions"
import { calculateCompliance, getAutomaticResultadoFinal, classifyEfficacy, requiresObservation } from "@/lib/sst/compliance"
import { onSensitiveWorkerIdentificationClosed } from "@/lib/services/pdtp-adapters/worker-sensitivity-connector"
import { onWorkerOnboardingClosed } from "@/lib/services/pdtp-adapters/worker-onboarding-connector"
import { recordPdtpFulfillmentRevocation } from "@/lib/services/pdtp/fulfillment"
import { sstEvaluationCreateSchema, sstCloseEvaluationSchema } from "@/lib/validation/sst"
import { actaRequiresWorkerSignature } from "@/lib/sst/cargos"
import { captureSignature, listSignatures, voidSignature } from "@/lib/services/prevention-signatures"
import { linkRiskInformationToActa } from "@/lib/services/prevention-risk-information-triggers"
import { todayInChile } from "@/lib/utils"
import { isEffectiveSignature, type SignatureCaptureInput } from "@/lib/prevention/signatures"
import type { StatusValue, EvaluatorRole } from "@/lib/sst/types"
import { transitionCapaActionWithClient } from "@/lib/services/prevention-capa"
import { assertEditable, getEvaluationApplicableItems, getEvaluationMandatoryItems, SECTIONS_EXCLUDED_FROM_PERCENTAGE } from "./helpers"

export async function createEvaluation(input: z.infer<typeof sstEvaluationCreateSchema>, userId: string, evaluatorRole?: EvaluatorRole): Promise<SstEvaluation> {
  const data = sstEvaluationCreateSchema.parse(input)
  if (!isPersonEvaluationDefinition(data.definicionCode)) {
    throw new Error("Esta definición corresponde a una inspección y debe ejecutarse desde el Programa preventivo.")
  }
  const id = nanoid()
  const now = new Date().toISOString()
  const definition = getDefinition(data.definicionCode)
  const resolvedRole: EvaluatorRole | null = evaluatorRole ?? data.evaluatorRole ?? null

  await db.transaction(async (tx) => {
    const visitId = data.visitId ?? nanoid()
    if (data.visitId) {
      const [visit] = await tx.select().from(sstEvaluationVisits).where(eq(sstEvaluationVisits.id, data.visitId)).limit(1)
      if (!visit || visit.workerId !== data.workerId || visit.worksiteId !== data.worksiteId) {
        throw new Error("La visita seleccionada no corresponde al trabajador y faena de esta evaluación.")
      }
    } else {
      await tx.insert(sstEvaluationVisits).values({
        id: visitId,
        worksiteId: data.worksiteId,
        workerId: data.workerId,
        fechaVisita: data.fechaEvaluacion,
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
      })
    }

    await tx.insert(sstEvaluations).values({
      id, visitId, worksiteId: data.worksiteId, workerId: data.workerId, createdBy: userId,
      definicionCode: data.definicionCode, definicionVersion: definition.version,
      tipo: data.tipo, evaluatorRole: resolvedRole, motivo: data.motivo ?? null,
      motivoOtro: data.motivoOtro ?? null, descripcionEvento: data.descripcionEvento ?? null,
      equipoPatente: data.equipoPatente ?? null, fechaEvaluacion: data.fechaEvaluacion,
      estado: "borrador", cargosJson: data.cargos, resultadoFinal: null,
      porcentajeCumplimiento: null, resultadoEficacia: null, restricciones: null,
      observacionesGenerales: null, schemaJson: null, createdAt: now, updatedAt: now,
    })

    // El `tipo` no basta: un registro de una sola vez comparte `seguimiento`
    // con el control post-incidente y no tiene sus hitos. La definición decide.
    if (data.tipo === "seguimiento" && definition.schedulesFollowups !== false) {
      const followups = [
        { instancia: "dia_0", days: 0 },
        { instancia: "dia_7", days: 7 },
        { instancia: "dia_15", days: 15 },
        { instancia: "dia_30", days: 30 },
      ] as const
      await tx.insert(sstScheduledFollowups).values(followups.map(({ instancia, days }) => ({
        id: nanoid(),
        evaluationId: id,
        instancia,
        fechaProgramada: addDays(data.fechaEvaluacion, days),
        cumple: null,
        observaciones: null,
        realizado: false,
      })))
    }

    if (resolvedRole === "conductor_lider" && data.definicionCode === "trabajador_nuevo") {
      const weeklyEvaluations = [
        { semana: 1, days: 0 },
        { semana: 2, days: 7 },
        { semana: 3, days: 14 },
        { semana: 4, days: 21 },
      ] as const
      await tx.insert(sstWeeklyEvaluations).values(weeklyEvaluations.map(({ semana, days }) => ({
        id: nanoid(),
        evaluationId: id,
        semana,
        fechaDesbloqueo: addDays(data.fechaEvaluacion, days),
        estado: "pendiente" as const,
        fechaCompletada: null,
        alertSentAt: null,
      })))
    }
  })

  const [evaluation] = await db.select().from(sstEvaluations).where(eq(sstEvaluations.id, id)).limit(1)
  if (!evaluation) throw new Error("No se pudo crear la evaluación.")
  return evaluation
}

/**
 * `tx` es obligatorio cuando se llama desde dentro de una transacción: con el
 * `db` de nivel superior se toma una SEGUNDA conexión del pool mientras la
 * transacción retiene la primera (autodeadlock bajo PGlite, presión de pool
 * bajo Postgres) y además el control de acceso se evalúa sobre un snapshot
 * distinto del que se escribe. Mismo contrato que `assertEditable`.
 */
export async function getEvaluation(id: string, worksiteIds: string[] | "all", tx?: Tx): Promise<SstEvaluation | null> {
  if (worksiteIds !== "all" && worksiteIds.length === 0) return null
  const client = tx ?? db
  const [evaluation] = await client.select().from(sstEvaluations).where(eq(sstEvaluations.id, id)).limit(1)
  if (!evaluation) return null
  if (worksiteIds !== "all" && !worksiteIds.includes(evaluation.worksiteId)) return null
  return evaluation
}

export async function listEvaluations(filters: { worksiteIds: string[] | "all"; tipo?: string; estado?: string; workerId?: string }, limit = 50, offset = 0) {
  if (filters.worksiteIds !== "all" && filters.worksiteIds.length === 0) return []
  const conditions = []
  if (filters.worksiteIds !== "all") conditions.push(inArray(sstEvaluations.worksiteId, filters.worksiteIds))
  if (filters.tipo) conditions.push(eq(sstEvaluations.tipo, filters.tipo))
  if (filters.estado) conditions.push(eq(sstEvaluations.estado, filters.estado))
  if (filters.workerId) conditions.push(eq(sstEvaluations.workerId, filters.workerId))

  const rows = await db.select({
    id: sstEvaluations.id, visitId: sstEvaluations.visitId, worksiteId: sstEvaluations.worksiteId, workerId: sstEvaluations.workerId,
    createdBy: sstEvaluations.createdBy, definicionCode: sstEvaluations.definicionCode,
    definicionVersion: sstEvaluations.definicionVersion, tipo: sstEvaluations.tipo,
    evaluatorRole: sstEvaluations.evaluatorRole, motivo: sstEvaluations.motivo,
    motivoOtro: sstEvaluations.motivoOtro, descripcionEvento: sstEvaluations.descripcionEvento,
    equipoPatente: sstEvaluations.equipoPatente, fechaEvaluacion: sstEvaluations.fechaEvaluacion,
    estado: sstEvaluations.estado, cargosJson: sstEvaluations.cargosJson,
    resultadoFinal: sstEvaluations.resultadoFinal, porcentajeCumplimiento: sstEvaluations.porcentajeCumplimiento,
    resultadoEficacia: sstEvaluations.resultadoEficacia, restricciones: sstEvaluations.restricciones,
    observacionesGenerales: sstEvaluations.observacionesGenerales, schemaJson: sstEvaluations.schemaJson,
    createdAt: sstEvaluations.createdAt, updatedAt: sstEvaluations.updatedAt,
    workerFirstName: workers.firstName, workerLastName: workers.lastName, worksiteName: worksites.name,
  }).from(sstEvaluations).leftJoin(workers, eq(sstEvaluations.workerId, workers.id)).leftJoin(worksites, eq(sstEvaluations.worksiteId, worksites.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined).orderBy(desc(sstEvaluations.createdAt)).limit(limit).offset(offset)

  return rows.map((r) => ({ ...r, workerName: `${r.workerFirstName ?? ""} ${r.workerLastName ?? ""}`.trim(), worksiteName: r.worksiteName ?? "" }))
}

export interface WorkerEvaluationGroup {
  workerId: string; workerName: string; workerRut: string; worksiteId: string
  worksiteName: string; evaluations: (SstEvaluation & { workerName: string; worksiteName: string; workerRut: string })[]
}

export async function listEvaluationsGroupedByWorker(worksiteIds: string[] | "all", limit = 50, offset = 0): Promise<WorkerEvaluationGroup[]> {
  if (worksiteIds !== "all" && worksiteIds.length === 0) return []
  const scopeCond = worksiteIds !== "all" ? inArray(sstEvaluations.worksiteId, worksiteIds) : undefined

  // Phase 1: paginate by worker, using MAX(createdAt) to order by most recently evaluated
  const ranked = db
    .select({
      workerId: sstEvaluations.workerId,
      maxCreatedAt: sql<string>`MAX(${sstEvaluations.createdAt})`.as("max_created_at"),
    })
    .from(sstEvaluations)
    .where(scopeCond)
    .groupBy(sstEvaluations.workerId)
    .as("ranked")

  const paginated = await db
    .select({ workerId: ranked.workerId })
    .from(ranked)
    .orderBy(desc(ranked.maxCreatedAt))
    .limit(limit)
    .offset(offset)

  if (paginated.length === 0) return []

  const workerIds = paginated.map((w) => w.workerId)

  // Phase 2: fetch all evaluations for those workers
  const rows = await db.select({
    id: sstEvaluations.id, visitId: sstEvaluations.visitId, worksiteId: sstEvaluations.worksiteId, workerId: sstEvaluations.workerId,
    createdBy: sstEvaluations.createdBy, definicionCode: sstEvaluations.definicionCode,
    definicionVersion: sstEvaluations.definicionVersion, tipo: sstEvaluations.tipo,
    evaluatorRole: sstEvaluations.evaluatorRole, motivo: sstEvaluations.motivo,
    motivoOtro: sstEvaluations.motivoOtro, descripcionEvento: sstEvaluations.descripcionEvento,
    equipoPatente: sstEvaluations.equipoPatente, fechaEvaluacion: sstEvaluations.fechaEvaluacion,
    estado: sstEvaluations.estado, cargosJson: sstEvaluations.cargosJson,
    resultadoFinal: sstEvaluations.resultadoFinal, porcentajeCumplimiento: sstEvaluations.porcentajeCumplimiento,
    resultadoEficacia: sstEvaluations.resultadoEficacia, restricciones: sstEvaluations.restricciones,
    observacionesGenerales: sstEvaluations.observacionesGenerales, schemaJson: sstEvaluations.schemaJson,
    createdAt: sstEvaluations.createdAt, updatedAt: sstEvaluations.updatedAt,
    workerFirstName: workers.firstName, workerLastName: workers.lastName, workerRut: workers.rut, worksiteName: worksites.name,
  }).from(sstEvaluations).leftJoin(workers, eq(sstEvaluations.workerId, workers.id)).leftJoin(worksites, eq(sstEvaluations.worksiteId, worksites.id))
    .where(inArray(sstEvaluations.workerId, workerIds))
    .orderBy(desc(sstEvaluations.createdAt))

  const groupMap = new Map<string, WorkerEvaluationGroup>()
  for (const r of rows) {
    const ev: SstEvaluation & { workerName: string; worksiteName: string; workerRut: string } = { id: r.id, visitId: r.visitId, worksiteId: r.worksiteId, workerId: r.workerId, createdBy: r.createdBy, definicionCode: r.definicionCode, definicionVersion: r.definicionVersion, tipo: r.tipo, evaluatorRole: r.evaluatorRole, motivo: r.motivo, motivoOtro: r.motivoOtro, descripcionEvento: r.descripcionEvento, equipoPatente: r.equipoPatente, fechaEvaluacion: r.fechaEvaluacion, estado: r.estado, cargosJson: r.cargosJson, resultadoFinal: r.resultadoFinal, porcentajeCumplimiento: r.porcentajeCumplimiento, resultadoEficacia: r.resultadoEficacia, restricciones: r.restricciones, observacionesGenerales: r.observacionesGenerales, schemaJson: r.schemaJson, createdAt: r.createdAt, updatedAt: r.updatedAt, workerName: `${r.workerFirstName ?? ""} ${r.workerLastName ?? ""}`.trim(), worksiteName: r.worksiteName ?? "", workerRut: r.workerRut ?? "" }
    const existing = groupMap.get(r.workerId)
    if (existing) existing.evaluations.push(ev)
    else groupMap.set(r.workerId, { workerId: r.workerId, workerName: `${r.workerFirstName ?? ""} ${r.workerLastName ?? ""}`.trim(), workerRut: r.workerRut ?? "", worksiteId: r.worksiteId, worksiteName: r.worksiteName ?? "", evaluations: [ev] })
  }
  return [...groupMap.values()]
}

/**
 * `actorUserId` es opcional y cae a `createdBy` del acta: los llamadores que no
 * lo pasan siguen funcionando, y quien cierra queda atribuido igual. Se necesita
 * porque la N°15 y la N°52 ya no acreditan directo sino reportando su
 * obligación, y un reporte lleva autor.
 */
export async function closeEvaluation(id: string, input: z.infer<typeof sstCloseEvaluationSchema>, worksiteIds: string[] | "all", actorUserId?: string): Promise<SstEvaluation> {
  const evaluation = await getEvaluation(id, worksiteIds)
  if (!evaluation) throw new Error("Evaluación no encontrada o sin acceso.")
  if (evaluation.estado === "cerrado") return evaluation

  const data = sstCloseEvaluationSchema.parse(input)
  // Desde la versión 02 del acta de trabajador nuevo la persona trabajadora firma
  // aquí mismo (art. 15 DS 44). «No pudo firmar» deja el acta cerrada con la
  // firma pendiente a la vista; sin ninguna de las tres opciones no se cierra.
  const requiresWorkerSignature = actaRequiresWorkerSignature(evaluation)
  if (requiresWorkerSignature && !data.firmaTrabajador) {
    throw new Error("No se puede cerrar el acta sin la firma de la persona trabajadora. Si no pudo firmar, elige «No pudo firmar» y explica el motivo.")
  }
  const definition = getDefinition(evaluation.definicionCode, evaluation.definicionVersion)
  const cargos = (evaluation.cargosJson as string[]) ?? []
  const applicableItems = getEvaluationApplicableItems(definition, cargos, evaluation.evaluatorRole)
  const applicableSet = new Set(applicableItems.map((ai) => `${ai.seccionId}::${ai.item.id}`))
  // Distinto de `applicableItems`: incluye también las secciones marcadas
  // `requiresCompletion` que no puntúan (RE-28) — esas no entran al % de
  // cumplimiento, pero el acta no puede cerrarse sin responderlas. El % y el
  // resultado automático siguen usando sólo `applicableItems`/`applicableSet`.
  const mandatoryItems = getEvaluationMandatoryItems(definition, cargos, evaluation.evaluatorRole)

  let updated: SstEvaluation | undefined
  let accreditation: Parameters<typeof onWorkerOnboardingClosed>[0] | null = null
  let sensitiveAccreditation: Parameters<typeof onSensitiveWorkerIdentificationClosed>[0] | null = null
  await db.transaction(async (tx) => {
    await assertEditable(id, tx)
    const allResponses = await tx.select().from(sstResponses).where(eq(sstResponses.evaluationId, id))
    const applicableResponses = allResponses.filter((r) => applicableSet.has(`${r.seccionId}::${r.itemId}`))
    // Construido desde TODAS las respuestas (no sólo `applicableResponses`):
    // las secciones sólo obligatorias (no puntuables) quedan fuera de
    // `applicableSet`, así que buscar ahí siempre las reportaría como sin
    // responder aunque el usuario ya las haya contestado.
    const responseByItem = new Map(allResponses.map((r) => [`${r.seccionId}::${r.itemId}`, r]))
    const unanswered = mandatoryItems.filter(({ seccionId, item }) => { const resp = responseByItem.get(`${seccionId}::${item.id}`); return !resp || resp.estado === null })
    if (unanswered.length > 0) throw new Error(`No se puede cerrar la evaluación: hay ${unanswered.length} ítem(s) obligatorio(s) sin responder. Primer pendiente: ${unanswered[0]!.seccionId} / ${unanswered[0]!.item.label}.`)

    // Regular / Malo / No cumple exigen observación escrita (DS N°44: el acta
    // cerrada es inmutable). La UI lo avisa, pero el gate real vive acá — igual
    // que assertNonConformingItemsHaveObservation en el motor PDTP.
    // Un acta cerrada sin una sola respuesta mostraba «0 de 27, apto» (PER-14).
    if (applicableItems.length > 0 && !applicableResponses.some((r) => r.estado !== null)) {
      throw new Error("No se puede cerrar el acta sin respuestas: responde al menos un ítem del checklist.")
    }

    const sinObservacion = applicableItems.filter(({ seccionId, item }) => {
      const resp = responseByItem.get(`${seccionId}::${item.id}`)
      return resp?.estado != null && requiresObservation(resp.estado as StatusValue) && !resp.observacion?.trim()
    })
    if (sinObservacion.length > 0) throw new Error(`No se puede cerrar la evaluación: hay ${sinObservacion.length} ítem(s) con "Regular" o "No cumple" sin observación. Primer pendiente: ${sinObservacion[0]!.seccionId} / ${sinObservacion[0]!.item.label}.`)

    const excludedSections = new Set(SECTIONS_EXCLUDED_FROM_PERCENTAGE[evaluation.definicionCode] ?? [])
    const complianceInput: Array<{ estado: StatusValue }> = []
    for (const response of applicableResponses) {
      if (!excludedSections.has(response.seccionId)) {
        complianceInput.push({ estado: response.estado as StatusValue })
      }
    }
    const { percentage } = calculateCompliance(complianceInput)
    // El RE-28 no tiene ítems puntuables —nada suyo entra en `applicableResponses`—
    // pero su resultado sí depende de lo que se respondió: si el puesto exige
    // reubicar o ajustar tareas. Para ese instrumento se leen las respuestas
    // crudas; para el resto se conserva el criterio de siempre.
    const resultadoSource = evaluation.definicionCode === "identificacion_sensibles" ? allResponses : applicableResponses
    const responsesForResultado = resultadoSource.map((r) => ({ seccionId: r.seccionId, itemId: r.itemId, estado: r.estado as StatusValue }))
    const resultadoFinal = getAutomaticResultadoFinal(evaluation.definicionCode, percentage, responsesForResultado, data.hasCriticalDeviation ?? false, data.hasReincidence ?? false)

    let resultadoEficacia: string | null = null
    if (evaluation.definicionCode === "trabajador_antiguo") {
      const BLOCKER_SECTIONS = ["procedimientos_criticos", "control_ampliroll", "control_batea", "control_maquinaria"]
      const NEGATIVE_STATUSES = ["no_cumple", "no_entregado", "no_apto", "no"]
      const hasBlocker = applicableResponses.some((r) => r.itemId === "protocolos_minsal" ? false : BLOCKER_SECTIONS.includes(r.seccionId) && NEGATIVE_STATUSES.includes(r.estado ?? ""))
      resultadoEficacia = classifyEfficacy(percentage, data.hasCriticalDeviation ?? false, data.hasReincidence ?? false, hasBlocker).classification
    }

    const now = new Date().toISOString()
    await tx.update(sstEvaluations).set({ estado: "cerrado", porcentajeCumplimiento: percentage, resultadoFinal, resultadoEficacia, restricciones: data.restricciones ?? null, observacionesGenerales: data.observacionesGenerales ?? null, schemaJson: JSON.stringify(definition), updatedAt: now }).where(eq(sstEvaluations.id, id))
    const [row] = await tx.select().from(sstEvaluations).where(eq(sstEvaluations.id, id)).limit(1)
    updated = row

    if (requiresWorkerSignature && data.firmaTrabajador) {
      await captureSignature(tx, {
        subjectType: "sst_evaluation", subjectId: id, role: "trabajador", signature: data.firmaTrabajador,
        signerWorkerId: evaluation.workerId, worksiteId: evaluation.worksiteId, capturedByUserId: actorUserId ?? evaluation.createdBy,
      })
      // Art. 15: el cierre abre o completa el registro de información de riesgos del
      // ingreso y lo liga al acta (`sst_evaluation_id`); la firma del acta cuenta
      // como la de la persona, que así no firma dos veces.
      if (evaluation.workerId) {
        await linkRiskInformationToActa(tx, {
          evaluationId: id, workerId: evaluation.workerId, worksiteId: evaluation.worksiteId,
          closedOn: todayInChile(now), userId: actorUserId ?? evaluation.createdBy,
        })
      }
    }

    // Acreditación PDTP del acta de trabajador nuevo (N°15, 18, 23, 52 y 63,
    // según qué ítems quedaron conformes). Se prepara acá y se dispara DESPUÉS
    // del commit: el motor escribe con su propia conexión, así que llamarlo
    // dentro dejaría una ejecución PDTP huérfana si la transacción revierte.
    //
    // Sólo el acta de trabajador nuevo: la de trabajador antiguo es seguimiento,
    // no habilitación, y no cierra estas actividades.
    //
    // Tampoco la participación del conductor líder: esa acta sólo evalúa el
    // acompañamiento en terreno (Punto 3, secciones semanales), una sección
    // aparte de las bloqueantes 1.1/1.2 de la evaluación base. Con ≥90% ahí
    // `getAutomaticResultadoFinal` ya da `habilitado_autonomo` — porque no ve
    // ítems de esas secciones para bloquear, no porque estén respondidas—, y
    // dispararía la N°52 sin que la evaluación base exista o esté completa.
    // El conector no tiene hoy una actividad propia del acompañamiento que
    // reportar por separado, así que la participación del conductor líder
    // simplemente no dispara este conector.
    if (evaluation.definicionCode === "trabajador_nuevo" && evaluation.evaluatorRole !== "conductor_lider" && row) {
      accreditation = {
        evaluationId: row.id,
        worksiteId: row.worksiteId,
        workerId: row.workerId,
        fechaEvaluacion: row.fechaEvaluacion,
        resultadoFinal: row.resultadoFinal,
        responses: applicableResponses.map((r) => ({
          seccionId: r.seccionId, itemId: r.itemId, estado: r.estado,
        })),
        actorUserId: actorUserId ?? row.createdBy,
        // Desde la versión 02 la N°15 la acredita el registro firmado de
        // información de riesgos, no el ítem «Inducción IRL» del acta.
        inductionItemAccredits: !requiresWorkerSignature,
      }
    }

    // N°17: el RE-28 tiene su propia acta y su propio conector. La D06 separó
    // las dos y acá se mantienen separadas.
    if (evaluation.definicionCode === "identificacion_sensibles" && row) {
      sensitiveAccreditation = {
        evaluationId: row.id,
        worksiteId: row.worksiteId,
        workerId: row.workerId,
        fechaEvaluacion: row.fechaEvaluacion,
        resultadoFinal: row.resultadoFinal,
      }
    }
  })
  if (!updated) throw new Error("Evaluation not found after update")

  // `safeAccredit` absorbe el error: el acta ya está cerrada y es inmutable, así
  // que una acreditación fallida no puede tumbarla.
  if (accreditation) await onWorkerOnboardingClosed(accreditation)
  if (sensitiveAccreditation) await onSensitiveWorkerIdentificationClosed(sensitiveAccreditation)
  return updated
}

/**
 * Completa la firma de la persona trabajadora de un acta ya cerrada que quedó
 * con «No pudo firmar». La firma pendiente se anula (queda la fila, con quién y
 * por qué) y la nueva ocupa su lugar.
 */
export async function completeEvaluationWorkerSignature(id: string, signature: SignatureCaptureInput, worksiteIds: string[] | "all", actorUserId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [evaluation] = await tx.select().from(sstEvaluations).where(eq(sstEvaluations.id, id)).for("update").limit(1)
    if (!evaluation || (worksiteIds !== "all" && !worksiteIds.includes(evaluation.worksiteId))) throw new Error("Evaluación no encontrada o sin acceso.")
    if (!actaRequiresWorkerSignature(evaluation)) throw new Error("Esta acta no lleva la firma de la persona trabajadora.")
    if (evaluation.estado !== "cerrado") throw new Error("La firma se registra al cerrar el acta.")
    const existing = (await listSignatures("sst_evaluation", id, tx)).find((s) => s.role === "trabajador")
    if (existing && isEffectiveSignature(existing)) throw new Error("La persona trabajadora ya firmó esta acta.")
    if (existing) await voidSignature(tx, { signatureId: existing.id, userId: actorUserId, reason: "Reemplazada por una firma completa." })
    await captureSignature(tx, {
      subjectType: "sst_evaluation", subjectId: id, role: "trabajador", signature,
      signerWorkerId: evaluation.workerId, worksiteId: evaluation.worksiteId, capturedByUserId: actorUserId,
    })
  })
}

/**
 * El conector de trabajador nuevo (`worker-onboarding-connector.ts`) se
 * justificó diciendo que el acta es inmutable por DS 44/2024 y por eso "no
 * necesita camino de reversión" — pero esta misma función existe y la
 * contradice: si borrar un acta fuera posible, la premisa de inmutabilidad ya
 * no sería cierta. En la práctica sí se niega a borrar una cerrada (ver el
 * guard de abajo), que es justamente la que acredita, así que hoy esta
 * revocación nunca encuentra nada que revertir. Se agrega de todas formas como
 * defensa en profundidad: si ese guard cambiara, o una vía administrativa
 * lograra invalidar un acta cerrada por otro camino, la acreditación huérfana
 * no debe sobrevivir.
 */
export async function deleteEvaluation(id: string, worksiteIds: string[] | "all", actorUserId: string): Promise<void> {
  let revocation: Parameters<typeof recordPdtpFulfillmentRevocation>[0] | null = null

  await db.transaction(async (tx) => {
    const [evaluation] = await tx.select().from(sstEvaluations)
      .where(eq(sstEvaluations.id, id))
      .for("update")
      .limit(1)
    if (!evaluation || (worksiteIds !== "all" && !worksiteIds.includes(evaluation.worksiteId))) {
      throw new Error("Evaluación no encontrada o sin acceso.")
    }
    if (evaluation.estado === "cerrado") {
      throw new Error("Esta evaluación está cerrada y no puede eliminarse. Usa un flujo de anulación auditada si necesitas invalidarla.")
    }

    // Una CAPA verificada/cerrada ya constituye historial preventivo y no se
    // puede invalidar borrando su fuente. Las abiertas sí se cancelan usando la
    // máquina de estados compartida, con actor, versión y transición auditada.
    const actions = await tx.select().from(preventionCapaActions).where(and(
      eq(preventionCapaActions.sourceType, "sst_evaluation"),
      eq(preventionCapaActions.sourceId, id),
    ))
    const cancellable = new Set(["pending", "in_progress", "pending_verification", "reopened"])
    const protectedAction = actions.find((action) => action.status !== "cancelled" && !cancellable.has(action.status))
    if (protectedAction) {
      throw new Error(`La CAPA ${protectedAction.code} ya tiene historial verificado o cerrado; la evaluación debe conservarse.`)
    }
    const scope = worksiteIds === "all"
      ? { mode: "all" as const, ids: [] as [] }
      : worksiteIds.length > 0
        ? { mode: "some" as const, ids: worksiteIds }
        : { mode: "none" as const, ids: [] as [] }
    for (const action of actions.filter((item) => cancellable.has(item.status))) {
      await transitionCapaActionWithClient(tx, {
        actionId: action.id,
        expectedVersion: action.version,
        toStatus: "cancelled",
        reason: "La evaluación SST que originó esta acción fue eliminada en borrador.",
      }, {
        ctx: { userId: actorUserId },
        scope,
        permissions: ["prevention:capa:manage"],
      })
    }
    await tx.delete(sstScheduledFollowups).where(eq(sstScheduledFollowups.evaluationId, id))
    await tx.delete(sstResponses).where(eq(sstResponses.evaluationId, id))
    await tx.delete(sstEvaluations).where(eq(sstEvaluations.id, id))

    // El sourceId depende de qué conector acreditó, no del que borra: el de
    // trabajador nuevo sella con `habilitacion:`, el de personas sensibles con
    // `sensibles:` (ver worker-onboarding-connector.ts y
    // worker-sensitivity-connector.ts). Cualquier otra definición no acredita
    // nada bajo `evaluacion_sst` y no tiene nada que revocar.
    const sourceId = evaluation.definicionCode === "trabajador_nuevo"
      ? `habilitacion:${evaluation.id}`
      : evaluation.definicionCode === "identificacion_sensibles"
        ? `sensibles:${evaluation.id}`
        : null
    if (sourceId) {
      revocation = {
        sourceType: "evaluacion_sst",
        sourceId,
        worksiteId: evaluation.worksiteId,
        revokedBy: actorUserId,
        reason: "El acta que sostenía la acreditación fue eliminada.",
      }
    }
  })

  // Fuera de la transacción y sin propagar el error, mismo patrón que el resto
  // de los conectores post-commit.
  if (revocation) await recordPdtpFulfillmentRevocation(revocation)
}
