import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import { pdtpActivities, pdtpActivityWorksiteAssignees, pdtpActivityWorksiteExclusions, pdtpExecutionDeviations, pdtpExecutions, pdtpChangeLog, pdtpObligations, pdtpPrograms, users, worksites } from "@/db/schema"
import { pdtpExecutionId } from "./helpers"
import { addPdtpChangeLogEntry, assertPdtpProgramEditableState, assertWorksiteAccess, pdtpCellLockKey } from "./helpers"
import type { WorksiteScope } from "./helpers"
import { assertPdtpWorksiteCanOperateProgram } from "./worksites"
import { pdtpExecutionSchema } from "@/lib/validation/prevention"
import { resolvePdtpEvidenceFile } from "@/lib/storage/config"
import { existsSync } from "node:fs"
import { logger } from "@/lib/logger"
import { recordOperationalActivity } from "@/lib/services/operational-activity"
import { isPdtpActivityEffectiveForPeriod } from "./retirement"
import { assertPdtpProgramAcceptsPeriod, assertPdtpProgramAcceptsReview } from "./version-window"
import { assertPdtpPeriodOpen } from "./period-guard"
import { syncPdtpScheduledInstanceFromExecution } from "./scheduled-execution"
import { todayInChile } from "@/lib/utils"
import { assertPdtpCellNotInFuture } from "./period"
import { PDTP_BATCH_APPROVAL_LIMIT, PDTP_REASON_MIN_LENGTH } from "@/lib/prevention/pdtp"
import { hashPdtpEvidenceFiles } from "./evidence-files"
import { createPdtpRevision } from "./programs"
import { notifyAfterCommit } from "@/lib/services/notification-create"
import { notifyPdtpExecutionRejected } from "./rejection-notify"
import { assertPdtpEvidenceLinkable } from "./evidence-references"
import { assertPdtpActorMayRegister, type PdtpRegistrationActor } from "./registration-authority"
import {
  pdtpExecutionHistorySnapshot,
  pdtpNextSubmissionMetadata,
  recordPdtpExecutionHistory,
} from "./execution-history"

export type MarkPdtpExecutionOptions = {
  /**
   * Quien administra el programa (`prevention:pdtp:override:manage`) puede
   * corregir el envío pendiente de otra persona y registrar por la persona
   * asignada. El resto sólo actúa sobre lo propio.
   */
  canActForOthers?: boolean
  /**
   * PREV-I03 (resto): quién registra, resuelto de la sesión. Con `actor`, la
   * ejecución sólo se acepta si es de su cargo, le está asignada o es
   * Prevención (`registration-authority.ts`). Las acciones de servidor siempre
   * lo pasan; sin él —llamadas internas y pruebas antiguas— sólo rige la
   * asignación nominal, como antes.
   */
  actor?: PdtpRegistrationActor
}

const EXECUTION_PERIOD_MESSAGES = {
  notAcceptingMessage: "Solo se pueden registrar ejecuciones contra programas PDTP en estado activo, o en los meses propios de una versión reemplazada.",
}

export async function markPdtpExecution(
  input: unknown,
  userId: string,
  scope: WorksiteScope,
  options: MarkPdtpExecutionOptions = {},
) {
  const data = pdtpExecutionSchema.parse(input)
  assertWorksiteAccess(data.worksiteId, scope)

  const [activity] = await db.select({
    programId: pdtpActivities.programId,
    n: pdtpActivities.n,
    status: pdtpActivities.status,
    retiredEffectiveFrom: pdtpActivities.retiredEffectiveFrom,
    evidenceRequirement: pdtpActivities.evidenceRequirement,
    mechanism: pdtpActivities.mechanism,
    manualEvidencePolicy: pdtpActivities.manualEvidencePolicy,
  }).from(pdtpActivities).where(eq(pdtpActivities.id, data.activityId)).limit(1)
  if (!activity) throw new Error("Actividad PDTP no encontrada.")

  const [program] = await db.select({
    status: pdtpPrograms.status,
    year: pdtpPrograms.year,
    version: pdtpPrograms.version,
    activatedAt: pdtpPrograms.activatedAt,
  }).from(pdtpPrograms).where(eq(pdtpPrograms.id, activity.programId)).limit(1)
  if (!program) throw new Error("Programa PDTP no encontrado.")
  // Espejo del guard de overrides.ts: sin esto, una ejecución con el año
  // calendario (en vez del año del programa) queda huérfana — el detalle y
  // /aprobaciones consultan por `program.year`, así que nunca aparecería.
  if (program.year !== data.year) {
    throw new Error(`La ejecución debe corresponder al año del programa (${program.year}).`)
  }
  // PREV-C05-B (D24): la versión vigente acepta desde su activación; una v1
  // cerrada por una revisión acepta los registros tardíos de su ventana. Se
  // vuelve a comprobar dentro de la transacción, con la fila bloqueada.
  await assertPdtpProgramAcceptsPeriod(activity.programId, data, db, EXECUTION_PERIOD_MESSAGES)
  // Si el programa declara membresía de faenas, una faena fuera de ella no
  // puede registrar ejecuciones (ver lib/services/pdtp/worksites.ts).
  await assertPdtpWorksiteCanOperateProgram(activity.programId, data.worksiteId)
  // La actividad declara qué evidencia exige. El requisito se evalúa más
  // abajo (después de resolver `nextEvidenceUrl`/`dedupedPhotos`), una vez
  // verificado el archivo físico — ver el comentario junto a esa evaluación.
  const requirement = activity.evidenceRequirement?.trim()
  if (!isPdtpActivityEffectiveForPeriod(activity, data.year, data.month, data.week)) {
    throw new Error("La actividad está retirada para el período seleccionado y no admite nuevas ejecuciones.")
  }
  const [exclusion] = await db.select({ id: pdtpActivityWorksiteExclusions.id })
    .from(pdtpActivityWorksiteExclusions)
    .where(and(
      eq(pdtpActivityWorksiteExclusions.activityId, data.activityId),
      eq(pdtpActivityWorksiteExclusions.worksiteId, data.worksiteId),
    ))
    .limit(1)
  if (exclusion) {
    throw new Error("La actividad está excluida para esta faena y no admite ejecuciones.")
  }
  // PRV-03 (auditoría 2026-09-28): el "no aplica" ya rechazaba semanas
  // futuras; la ejecución no, y se demostró que noviembre podía quedar
  // "cumplido" en septiembre.
  assertPdtpCellNotInFuture(data, "No se puede registrar como realizada una semana que aún no ocurre.")

  // PREV-I03 (auditoría 2026-09-26): la asignación nominal era sólo un filtro
  // de /pendientes — cualquiera con `execute` en la faena registraba la
  // actividad de otra persona. Con una asignación vigente, registra la persona
  // asignada; quien administra el programa puede hacerlo por ella.
  if (options.actor) {
    await assertPdtpActorMayRegister({ activityId: data.activityId, worksiteId: data.worksiteId, actor: options.actor })
  } else if (!options.canActForOthers) {
    const today = todayInChile()
    const assignees = await db.select({ userId: pdtpActivityWorksiteAssignees.userId })
      .from(pdtpActivityWorksiteAssignees)
      .where(and(
        eq(pdtpActivityWorksiteAssignees.activityId, data.activityId),
        eq(pdtpActivityWorksiteAssignees.worksiteId, data.worksiteId),
        lte(pdtpActivityWorksiteAssignees.validFrom, today),
        or(isNull(pdtpActivityWorksiteAssignees.validUntil), gte(pdtpActivityWorksiteAssignees.validUntil, today)),
      ))
    if (assignees.length > 0 && !assignees.some((assignee) => assignee.userId === userId)) {
      throw new Error("Esta actividad está asignada a otra persona en esta faena. Solo quien está asignado, o quien administra el programa, puede registrarla.")
    }
  }

  const now = new Date().toISOString()
  const baseId = pdtpExecutionId(data.activityId, data.worksiteId, data.year, data.month, data.week)
  // W5-SHA: el checksum de lo que llega se calcula aquí, en el servidor y
  // fuera de la transacción (lee el archivo completo). Dentro sólo se guardan
  // los de las rutas que de verdad quedaron vinculadas.
  const incomingSha256 = await hashPdtpEvidenceFiles([data.evidenceUrl, ...(data.evidencePhotos ?? [])])

  // H-B8 (intencional): `evidenceText || null` colapsa string vacío a
  // null en DB. Es la convención del módulo: "sin texto de evidencia"
  // ≡ NULL (semánticamente equivalente y simplifica queries).
  return db.transaction(async (tx) => {
    // Exclusión mutua con los desvíos por celda (deviations.ts):
    // `not_applicable`/`reprogrammed` retiraron o movieron el planificado de
    // esta celda — registrar una ejecución sobre ella contradiría al desvío,
    // así que se rechaza. Un `not_performed` activo, en cambio, describía "no
    // se hizo" hasta ahora: si llega una ejecución con cantidad > 0, el hecho
    // ocurrió después de todo y el desvío deja de ser cierto — se retira solo,
    // más abajo, en esta misma transacción.
    //
    // TOCTOU: esta lectura vive DENTRO de la transacción y detrás del mismo
    // advisory lock por celda que toma `recordPdtpDeviation`. Leerla afuera
    // dejaba pasar dos operaciones concurrentes y la celda terminaba con
    // ejecución aprobada Y desvío activo. El `FOR UPDATE` retiene la fila de
    // desvío mientras esta transacción decide; el advisory lock cubre el caso
    // que el `FOR UPDATE` no puede —que el desvío todavía no exista— y es lo
    // que hace de la lectura una condición de escritura, igual que
    // `setWhere: ne(status, 'approved')` más abajo lo es para la aprobación.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${pdtpCellLockKey(data.activityId, data.worksiteId, data.year, data.month, data.week)}))`)
    // PREV-C05-B: la ventana se relee con la fila del programa `FOR SHARE`, en
    // serie con la activación de una sucesora (que cierra esta fila) y con el
    // cierre anual. Leída afuera, una v1 vigente al validar podía quedar
    // reemplazada antes del INSERT y la ejecución caería en semanas de la v2.
    await assertPdtpProgramAcceptsPeriod(activity.programId, data, tx, { ...EXECUTION_PERIOD_MESSAGES, lock: true })
    // Mes cerrado: la foto del cierre ya se congeló y se distribuyó; escribir
    // sobre ese mes la dejaría mintiendo. Va DENTRO de la transacción, con el
    // `tx`, por lo mismo que la lectura del desvío de arriba: comprobarlo
    // afuera es leer un estado que otra transacción puede cambiar antes del
    // INSERT.
    await assertPdtpPeriodOpen(activity.programId, data.worksiteId, data.year, data.month, tx)
    const [activeDeviation] = await tx.select({
      id: pdtpExecutionDeviations.id,
      kind: pdtpExecutionDeviations.kind,
      status: pdtpExecutionDeviations.status,
    }).from(pdtpExecutionDeviations).where(and(
      eq(pdtpExecutionDeviations.activityId, data.activityId),
      eq(pdtpExecutionDeviations.worksiteId, data.worksiteId),
      eq(pdtpExecutionDeviations.year, data.year),
      eq(pdtpExecutionDeviations.month, data.month),
      eq(pdtpExecutionDeviations.week, data.week),
      inArray(pdtpExecutionDeviations.status, ["active", "pending_review"]),
    )).limit(1).for("update")
    // PREV-C07: un "No aplica" en revisión ocupa la celda igual que uno
    // vigente. Aceptar la ejecución dejaría al revisor aprobando una exclusión
    // sobre una semana que ya declara trabajo hecho.
    if (activeDeviation?.status === "pending_review") {
      const what = activeDeviation.kind === "reprogrammed" ? "una reprogramación" : "un 'no aplica'"
      throw new Error(`Esta celda tiene ${what} en revisión. Retírala o espera a que se revise antes de registrar la ejecución.`)
    }
    if (activeDeviation && (activeDeviation.kind === "not_applicable" || activeDeviation.kind === "reprogrammed")) {
      throw new Error("Esta celda tiene un desvío activo (no aplicable o reprogramado) y no admite ejecuciones.")
    }

    // El registro previo de la celda se lee aquí, detrás del lock: la fusión
    // de evidencias y el control de autor deciden sobre él, y leído afuera dos
    // envíos concurrentes se pisaban la foto o el archivo del otro.
    const [latest] = await tx
      .select({
        id: pdtpExecutions.id,
        sequence: pdtpExecutions.sequence,
        status: pdtpExecutions.status,
        executedQuantity: pdtpExecutions.executedQuantity,
        evidenceUrl: pdtpExecutions.evidenceUrl,
        evidencePhotos: pdtpExecutions.evidencePhotos,
        executedByUserId: pdtpExecutions.executedByUserId,
        rejectionReason: pdtpExecutions.rejectionReason,
        evidenceText: pdtpExecutions.evidenceText,
        sourceMetadataJson: pdtpExecutions.sourceMetadataJson,
      })
      .from(pdtpExecutions)
      .where(and(
        eq(pdtpExecutions.activityId, data.activityId),
        eq(pdtpExecutions.worksiteId, data.worksiteId),
        eq(pdtpExecutions.year, data.year),
        eq(pdtpExecutions.month, data.month),
        eq(pdtpExecutions.week, data.week),
        isNull(pdtpExecutions.obligationId),
        // W1-N01: la fila de la carga manual es la única que el upsert de abajo
        // puede escribir (`targetWhere` excluye `integration`). Leer una fila
        // de integración aquí le prestaba su archivo a la carga manual —se
        // saltaba PREV-B02— o la bloqueaba por estar ya aprobada.
        ne(pdtpExecutions.origin, "integration"),
      ))
      .orderBy(desc(pdtpExecutions.sequence))
      .limit(1)
      .for("update")
    // Una ejecución aprobada no se reescribe. PRV-08 (auditoría 2026-09-28):
    // registrar sobre una celda cuya última carga ya está aprobada crea un
    // complemento (secuencia siguiente) que vuelve a pasar por aprobación, en
    // vez de dejar la celda cerrada. El indicador suma las cargas de la celda y
    // las topa en lo planificado, así que un complemento no infla el %.
    const isComplement = latest?.status === "approved"
    const existing = isComplement ? undefined : latest
    const sequence = isComplement ? latest!.sequence + 1 : (latest?.sequence ?? 1)
    const id = existing?.id ?? (sequence === 1 ? baseId : `${baseId}-s${sequence}`)
    // PREV-B03: un envío pendiente es de quien lo registró. Reemplazarlo en
    // silencio cambiaba cantidad, evidencia y autor de lo que el aprobador iba
    // a revisar. Un rechazo sí devuelve la celda a cualquiera con `execute`.
    if (
      existing?.status === "submitted"
      && existing.executedByUserId
      && existing.executedByUserId !== userId
      && !options.canActForOthers
    ) {
      throw new Error("Esta semana ya tiene un registro enviado por otra persona que espera aprobación. No se puede reemplazar: pide a quien lo registró que lo corrija, o que se rechace para volver a enviarlo.")
    }

    // Revisión final 2026-09-27: una ruta que ya es de otra faena no se
    // vincula aquí (la descarga autoriza por la fila que la referencia).
    await assertPdtpEvidenceLinkable(tx, {
      paths: [data.evidenceUrl, ...(data.evidencePhotos ?? [])],
      worksiteId: data.worksiteId,
      scope,
      userId,
    })
    const { evidenceUrl: nextEvidenceUrl, evidencePhotos: dedupedPhotos } = mergePdtpEvidence(existing, data)

    // Ronda de corrección (2026-09-23): gate GENÉRICO para CUALQUIER actividad
    // con `evidenceRequirement` — nunca una ejecución completamente vacía. Se
    // evalúa sobre lo que llegó en ESTE envío y excluye `constancia` a
    // propósito: su falta de archivo la explica mejor el gate de abajo.
    const hasEvidence = Boolean(data.evidenceText?.trim())
      || Boolean(data.evidenceUrl?.trim())
      || (data.evidencePhotos?.length ?? 0) > 0
    if (requirement && !hasEvidence && activity.mechanism !== "constancia") {
      throw new Error(`Esta actividad exige evidencia: ${requirement}`)
    }

    // Task 9 (M2.1): en una `constancia` que declara requisito, la observación
    // no basta. Se evalúa sobre el resultado FINAL (ya verificado contra el
    // disco): un reenvío que sólo corrige el texto no pierde el archivo real
    // que ya tenía guardado.
    const hasRealEvidence = Boolean(nextEvidenceUrl) || dedupedPhotos.length > 0
    if (requirement && activity.mechanism === "constancia" && !hasRealEvidence) {
      throw new Error(`Esta actividad exige evidencia: ${requirement}. La observación no basta — adjunta un archivo (foto o PDF).`)
    }

    // PREV-B02 (auditoría 2026-09-26): declarar una cantidad es declarar que
    // la actividad se hizo, y eso exige evidencia verificable en toda
    // actividad —no sólo en las que traían `evidenceRequirement`—. La única
    // excepción es la declarada en `manualEvidencePolicy`, y aun así exige
    // una observación escrita. Una cantidad cero no declara cumplimiento.
    if (data.executedQuantity > 0 && !hasRealEvidence) {
      if (activity.manualEvidencePolicy !== "declaration_allowed") {
        throw new Error("Para declarar la actividad como realizada adjunta un archivo (foto o PDF) como evidencia verificable.")
      }
      if (!data.evidenceText?.trim()) {
        throw new Error("Esta actividad admite una observación en lugar de un archivo, pero no puede quedar vacía: describe dónde está la evidencia o adjunta un archivo.")
      }
    }

    // PREV-M03: `evidence_status` dice qué respalda esta carga. Antes quedaba
    // en `pending` para siempre y una fila migrada conservaba
    // `migrated_without_attachment` aunque después recibiera evidencia real.
    const evidenceStatus = hasRealEvidence || Boolean(data.evidenceText?.trim())
      ? "provided" as const
      : "not_required" as const

    // PREV-I04 / W5-SHA: número de intento y sha256 por archivo viajan en los
    // metadatos de la fila (sin migración) y se copian al historial.
    const sourceMetadataJson = pdtpNextSubmissionMetadata(existing?.sourceMetadataJson, {
      isResubmission: Boolean(existing),
      linkedPaths: [nextEvidenceUrl, ...dedupedPhotos],
      incomingSha256,
    })

    const [row] = await tx.insert(pdtpExecutions).values({
      id, activityId: data.activityId, worksiteId: data.worksiteId, year: data.year, month: data.month,
      week: data.week, sequence, executedQuantity: data.executedQuantity, status: "submitted",
      evidenceText: data.evidenceText || null, evidenceUrl: nextEvidenceUrl,
      evidencePhotos: dedupedPhotos, evidenceStatus, executedByUserId: userId, executedAt: now, createdAt: now, updatedAt: now,
      sourceMetadataJson,
    }).onConflictDoUpdate({
      target: [pdtpExecutions.activityId, pdtpExecutions.worksiteId, pdtpExecutions.year, pdtpExecutions.month, pdtpExecutions.week, pdtpExecutions.sequence],
      targetWhere: sql`${pdtpExecutions.obligationId} IS NULL AND ${pdtpExecutions.origin} <> 'integration'`,
      set: {
        executedQuantity: data.executedQuantity, status: "submitted",
        evidenceText: data.evidenceText || null, evidenceUrl: nextEvidenceUrl,
        evidencePhotos: dedupedPhotos, evidenceStatus, executedByUserId: userId, executedAt: now,
        sourceMetadataJson,
        // Limpia rechazo previo: cuando el prevencionista reenvía, la
        // ejecución vuelve a 'submitted' con un nuevo intento. El motivo no se
        // pierde: queda en el evento `pdtp.execution_resubmitted` de abajo.
        rejectedByUserId: null, rejectedAt: null, rejectionReason: null,
        updatedAt: now,
      },
      // Esta condición es la garantía de escritura: una aprobación
      // concurrente nunca puede ser degradada de approved a submitted.
      setWhere: ne(pdtpExecutions.status, "approved"),
    }).returning()

    if (!row) throw new Error("La ejecución ya fue aprobada y no se puede modificar.")

    // El hecho ocurrió después de todo: un `not_performed` activo sobre esta
    // celda deja de ser cierto en cuanto llega una ejecución con cantidad
    // real. Se retira automáticamente, con su propio motivo y su propia
    // entrada de changelog — no requiere que el usuario lo haga a mano.
    if (activeDeviation && activeDeviation.kind === "not_performed" && data.executedQuantity > 0) {
      const withdrawn = await tx.update(pdtpExecutionDeviations).set({
        status: "withdrawn",
        withdrawnByUserId: userId,
        withdrawnAt: now,
        withdrawReason: "Ejecución registrada posteriormente",
      }).where(and(
        eq(pdtpExecutionDeviations.id, activeDeviation.id),
        eq(pdtpExecutionDeviations.status, "active"),
      )).returning({ id: pdtpExecutionDeviations.id })
      if (withdrawn.length > 0) {
        await addPdtpChangeLogEntry(
          activity.programId, program.version, userId, `deviation:${activity.n}`,
          { status: "active" },
          { status: "withdrawn", reason: "Ejecución registrada posteriormente" },
          `Desvío "no realizado" retirado automáticamente para actividad ${activity.n}: ejecución registrada posteriormente.`,
          tx,
        )
      }
    }

    // PREV-I04: el intento anterior (estado, motivo de rechazo, archivo y
    // autor) queda en el evento; la fila sólo guarda el intento vigente.
    await recordOperationalActivity({
      eventType: existing ? "pdtp.execution_resubmitted" : "pdtp.execution_submitted",
      module: "pdtp",
      entityType: "pdtp_execution",
      entityId: row.id,
      worksiteId: data.worksiteId,
      actorUserId: userId,
      payload: {
        year: data.year, month: data.month, week: data.week, status: "submitted",
        ...(existing ? {
          previousStatus: existing.status,
          previousQuantity: existing.executedQuantity,
          previousRejectionReason: existing.rejectionReason ?? null,
          previousEvidenceUrl: existing.evidenceUrl ?? null,
          previousExecutedByUserId: existing.executedByUserId ?? null,
        } : {}),
      },
    }, tx)
    // PREV-I04 (D10): la traza completa del intento —el anterior y el nuevo,
    // con sus archivos— queda en la bitácora, en esta misma transacción.
    await recordPdtpExecutionHistory(tx, {
      executionId: row.id,
      worksiteId: data.worksiteId,
      changeType: existing ? "resubmitted" : "submitted",
      actorUserId: userId,
      before: existing ? pdtpExecutionHistorySnapshot(existing) : null,
      after: pdtpExecutionHistorySnapshot(row),
    })
    return row
  })
}

/**
 * FR-06: «Marcar como declarativa». Una actividad cuya evidencia vive fuera de
 * la plataforma admite declararse con una observación en vez de un archivo
 * (`manual_evidence_policy = declaration_allowed`, regla PREV-B02).
 *
 * La política forma parte del compromiso firmado del programa (huella de
 * contenido, versión de esquema 20): cambiarla sobre un programa activo
 * dejaría la huella en deriva. Por eso en un programa activo el cambio se
 * escribe en la revisión en borrador (control de cambios) y rige cuando ésta
 * se apruebe y se active. En un borrador se aplica directo. Siempre queda en
 * el control de cambios con quién, cuándo y por qué.
 */
export async function markPdtpActivityDeclarative(input: { activityId: string; reason: string; userId: string }) {
  const reason = input.reason.trim()
  if (reason.length < PDTP_REASON_MIN_LENGTH) {
    throw new Error(`Indica el motivo (al menos ${PDTP_REASON_MIN_LENGTH} caracteres): por qué la evidencia de esta actividad vive fuera de la plataforma.`)
  }
  const [activity] = await db.select({
    id: pdtpActivities.id,
    programId: pdtpActivities.programId,
    n: pdtpActivities.n,
    mechanism: pdtpActivities.mechanism,
    evidenceRequirement: pdtpActivities.evidenceRequirement,
    manualEvidencePolicy: pdtpActivities.manualEvidencePolicy,
  }).from(pdtpActivities).where(eq(pdtpActivities.id, input.activityId)).limit(1)
  if (!activity) throw new Error("Actividad PDTP no encontrada.")
  if (activity.mechanism === "constancia" && activity.evidenceRequirement?.trim()) {
    throw new Error("Una constancia que declara su requisito de evidencia siempre exige un archivo: no puede marcarse como declarativa.")
  }
  if (activity.manualEvidencePolicy === "declaration_allowed") {
    return { programId: activity.programId, activityId: activity.id, changed: false as const, revisionVersion: null }
  }
  const [source] = await db.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, activity.programId)).limit(1)
  if (!source) throw new Error("Programa PDTP no encontrado.")

  let targetProgram = source
  let targetActivityId = activity.id
  if (source.status === "active") {
    const revision = await createPdtpRevision({ sourceProgramId: source.id, userId: input.userId })
    targetProgram = revision.program
    const [copy] = await db.select({ id: pdtpActivities.id }).from(pdtpActivities)
      .where(and(eq(pdtpActivities.programId, targetProgram.id), eq(pdtpActivities.n, activity.n))).limit(1)
    if (!copy) throw new Error(`La actividad N°${activity.n} no existe en la revisión v${targetProgram.version}.`)
    targetActivityId = copy.id
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM ${pdtpPrograms} WHERE id = ${targetProgram.id} FOR UPDATE`)
    const [locked] = await tx.select().from(pdtpPrograms).where(eq(pdtpPrograms.id, targetProgram.id)).limit(1)
    if (!locked) throw new Error("Programa PDTP no encontrado.")
    assertPdtpProgramEditableState(locked)
    const now = new Date().toISOString()
    const [updated] = await tx.update(pdtpActivities)
      .set({ manualEvidencePolicy: "declaration_allowed", updatedAt: now })
      .where(eq(pdtpActivities.id, targetActivityId))
      .returning({ id: pdtpActivities.id })
    if (!updated) throw new Error("No se pudo actualizar la actividad.")
    await addPdtpChangeLogEntry(
      locked.id, locked.version, input.userId, `activity:${activity.n}:manual_evidence_policy`,
      { manualEvidencePolicy: activity.manualEvidencePolicy },
      { manualEvidencePolicy: "declaration_allowed", reason },
      `Actividad ${activity.n} marcada como declarativa: admite una observación en lugar de un archivo. Motivo: ${reason}`,
      tx,
    )
    await recordOperationalActivity({
      eventType: "pdtp.activity_marked_declarative",
      module: "pdtp",
      entityType: "pdtp_activity",
      entityId: targetActivityId,
      actorUserId: input.userId,
      payload: { programId: locked.id, activityNumber: activity.n, reason },
    }, tx)
    return {
      programId: locked.id,
      activityId: targetActivityId,
      changed: true as const,
      revisionVersion: source.status === "active" ? locked.version : null,
    }
  })
}

function evidenceFileName(url: string): string {
  const idx = url.lastIndexOf("/")
  return idx >= 0 ? url.slice(idx + 1) : url
}

function pdtpEvidenceFileExists(url: string): boolean {
  const absolutePath = resolvePdtpEvidenceFile(url)
  return Boolean(absolutePath && existsSync(absolutePath))
}

/**
 * Evidencia append-only de una celda (H-M3, PREV-B03). Las fotos previas se
 * conservan, y un archivo principal reemplazado pasa a la lista en vez de
 * perderse: así sigue referenciado —descargable y fuera del alcance del GC de
 * huérfanos— aunque el intento vigente traiga otro.
 *
 * H-B7 / revisión final 2026-09-27 (hallazgo 2): una ruta **nueva** sin
 * archivo físico (un upload que falló, o que el GC ya barrió porque el envío
 * llegó tarde) hace fallar el envío con un mensaje claro. Antes se descartaba
 * en silencio y el intento salía sin esa evidencia, o con la del intento
 * anterior, sin que nadie se enterara. Una ruta que la celda **ya** tenía
 * guardada se tolera aunque su archivo haya desaparecido: el escaneo de
 * integridad la reporta, y no es algo que quien reenvía pueda arreglar.
 * La BD nunca apunta a un archivo nuevo inexistente.
 *
 * Exportada porque `reportPdtpObligation` aplica la misma regla: reportar de
 * nuevo una obligación rechazada reemplazaba el archivo y el del intento
 * anterior quedaba sin referencia (PREV-B03 en obligaciones).
 */
export function mergePdtpEvidence(
  existing: { evidenceUrl: string | null; evidencePhotos: unknown } | undefined,
  data: { activityId: string; worksiteId: string; evidenceUrl?: string; evidencePhotos?: string[] },
): { evidenceUrl: string | null; evidencePhotos: string[] } {
  const previousPhotos = Array.isArray(existing?.evidencePhotos) ? existing.evidencePhotos as string[] : []
  const stored = new Set([existing?.evidenceUrl, ...previousPhotos].filter((url): url is string => Boolean(url)))
  const assertLinkable = (url: string) => {
    if (stored.has(url) || pdtpEvidenceFileExists(url)) return
    logger.warn(
      { url, activityId: data.activityId, worksiteId: data.worksiteId },
      "[pdtp] evidencia nueva sin archivo físico: se rechaza el envío",
    )
    throw new Error(
      `El archivo de evidencia "${evidenceFileName(url)}" ya no está en el almacenamiento (la subida falló o expiró antes de enviar). `
      + "Vuelve a subirlo: adjunta un archivo nuevo y envía otra vez.",
    )
  }
  const newPhotos = (data.evidencePhotos ?? []).filter(Boolean)
  newPhotos.forEach(assertLinkable)
  // Lo ya guardado cuyo archivo desapareció no se vuelve a vincular (queda
  // donde estaba), igual que antes.
  const verifiedNewPhotos = newPhotos.filter(pdtpEvidenceFileExists)

  let evidenceUrl = existing?.evidenceUrl ?? null
  let replaced: string | null = null
  if (data.evidenceUrl) {
    assertLinkable(data.evidenceUrl)
    if (pdtpEvidenceFileExists(data.evidenceUrl)) {
      if (evidenceUrl && evidenceUrl !== data.evidenceUrl) replaced = evidenceUrl
      evidenceUrl = data.evidenceUrl
    }
  }

  const evidencePhotos: string[] = []
  const seen = new Set<string>()
  for (const url of [...previousPhotos, ...(replaced ? [replaced] : []), ...verifiedNewPhotos]) {
    const name = evidenceFileName(url)
    if (seen.has(name)) continue
    seen.add(name)
    evidencePhotos.push(url)
  }
  return { evidenceUrl, evidencePhotos }
}

type ApprovalEvidenceRow = {
  origin: string
  executedQuantity: number | string
  evidenceUrl: string | null
  evidencePhotos: unknown
  evidenceText: string | null
  evidenceStatus: string
}

/**
 * Una ejecución manual sin respaldo no se puede aprobar por ningún camino: sólo
 * rechazarla. La usan la aprobación y la bandeja, que así no ofrece un botón
 * que el servidor siempre niega.
 */
function manualExecutionLacksEvidence(execution: ApprovalEvidenceRow, manualEvidencePolicy: string | undefined): boolean {
  if (Number(execution.executedQuantity) <= 0 || execution.origin === "integration") return false
  const photos = Array.isArray(execution.evidencePhotos) ? execution.evidencePhotos as string[] : []
  const hasFile = [execution.evidenceUrl, ...photos].some((url) => typeof url === "string" && pdtpEvidenceFileExists(url))
  if (hasFile) return false
  // PREV-M03: el texto automático de una fila migrada ("Migrado desde…; sin
  // evidencia adjunta") no es una declaración de nadie. Mientras nadie la
  // reenvíe con evidencia propia, no se aprueba ni por la excepción.
  return !(
    manualEvidencePolicy === "declaration_allowed"
    && execution.evidenceText?.trim()
    && execution.evidenceStatus !== "migrated_without_attachment"
  )
}

/**
 * PREV-B02: la aprobación vuelve a exigir evidencia verificable. Una ejecución
 * puede llegar a la cola sin archivo (importada, o con un archivo que después
 * desapareció del disco) y aprobarla la contaba como cumplida. Las de
 * integración se respaldan en su registro de origen, no en un archivo.
 */
function assertExecutionHasEvidenceForApproval(
  execution: ApprovalEvidenceRow,
  manualEvidencePolicy: string | undefined,
  approvalReason: string | undefined,
) {
  if (Number(execution.executedQuantity) <= 0) return
  // PRV-02 (auditoría 2026-09-28): una integración ya no se aprueba "porque
  // viene de otro módulo". Si su evidencia quedó verificada (`provided`, ver
  // `verifyIntegrationEvidence`) basta el registro de origen; si no, quien
  // aprueba tiene que dejar dicho qué revisó.
  if (execution.origin === "integration") {
    if (pdtpExecutionNeedsApprovalReason(execution) && (approvalReason?.trim().length ?? 0) < PDTP_REASON_MIN_LENGTH) {
      throw new Error(`Esta ejecución llegó desde su módulo de origen sin evidencia verificable. Para aprobarla indica qué revisaste (mínimo ${PDTP_REASON_MIN_LENGTH} caracteres).`)
    }
    return
  }
  if (!manualExecutionLacksEvidence(execution, manualEvidencePolicy)) return
  throw new Error("No se puede aprobar: la ejecución está sin evidencia verificable (no se adjuntó un archivo o ya no existe). Recházala para que se corrija.")
}

/**
 * El mes de la celda que esta ejecución ocupa tiene que estar abierto para
 * aprobarla o rechazarla: las dos cambian lo que el indicador del mes dice, y
 * ese número ya está congelado en la foto del cierre.
 *
 * El programa se resuelve desde la actividad porque la fila de ejecución sólo
 * conoce la celda. Se hace con el `tx` de la operación, no con `db`.
 */
export async function assertPdtpPeriodOpenForExecution(
  tx: Tx,
  execution: { activityId: string; worksiteId: string; year: number; month: number; week: number; obligationId?: string | null },
): Promise<void> {
  const [activity] = await tx.select({ programId: pdtpActivities.programId })
    .from(pdtpActivities).where(eq(pdtpActivities.id, execution.activityId)).limit(1)
  if (!activity) return
  // PREV-C05-B (D24): una aprobación o un rechazo no proceden en un año
  // cerrado formalmente ni sobre una semana que ya es de la versión sucesora.
  // Una ejecución de obligación no ocupa una celda del calendario: sólo la
  // frena el año cerrado (la semana nunca es de otra versión).
  await assertPdtpProgramAcceptsReview(
    activity.programId,
    execution.obligationId ? { year: execution.year, month: 1, week: 1 } : execution,
    tx,
  )
  await assertPdtpPeriodOpen(activity.programId, execution.worksiteId, execution.year, execution.month, tx)
}

/**
 * Programa, versión y número de la actividad de una ejecución: lo que
 * necesitan el control de cambios y la política de evidencia al aprobar o
 * rechazar. Se lee con el `tx` de la operación.
 */
async function loadExecutionActivityContext(tx: Tx, activityId: string) {
  const [context] = await tx.select({
    programId: pdtpActivities.programId,
    n: pdtpActivities.n,
    manualEvidencePolicy: pdtpActivities.manualEvidencePolicy,
    programVersion: pdtpPrograms.version,
  })
    .from(pdtpActivities)
    .innerJoin(pdtpPrograms, eq(pdtpPrograms.id, pdtpActivities.programId))
    .where(eq(pdtpActivities.id, activityId))
    .limit(1)
  return context
}

export async function approvePdtpExecution(
  executionId: string,
  userId: string,
  scope: WorksiteScope,
  options: { reason?: string } = {},
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM ${pdtpExecutions} WHERE id = ${executionId} FOR UPDATE`)
    const [execution] = await tx.select().from(pdtpExecutions).where(eq(pdtpExecutions.id, executionId)).limit(1)
    if (!execution) throw new Error("Ejecución PDTP no encontrada.")
    if (execution.status === "approved") throw new Error("La ejecución ya fue aprobada.")
    // #23: una rechazada vuelve al ejecutor para corregirse; sólo su reenvío
    // (`markPdtpExecution`, que la deja en 'submitted') la devuelve a la cola.
    // Aprobarla directo daba por cumplido justo lo que el revisor objetó.
    if (execution.status === "rejected") throw new Error("Ya fue rechazada: hay que corregirla y enviarla de nuevo antes de aprobarla.")
    if (execution.status !== "submitted") throw new Error("Todavía no se envía a aprobación.")
    // Segregación: quien registró el cumplimiento no puede ser quien lo
    // aprueba. En las de `origin: 'integration'`, `executedByUserId` es el
    // autor del hecho de origen (PRV-02), que tampoco lo aprueba aquí: mismo
    // criterio que el resto de Prevención (`prevention-risk-legal.ts`,
    // `prevention-indicadores.ts`). Faltaba acá: un usuario con `execute` y
    // `approve` podía aprobar lo suyo (hallazgo del 2026-09-02).
    if (execution.executedByUserId && execution.executedByUserId === userId) {
      throw new Error("Quien registró el cumplimiento no puede aprobarlo. Debe hacerlo otra persona.")
    }
    assertWorksiteAccess(execution.worksiteId, scope)
    await assertPdtpPeriodOpenForExecution(tx, execution)
    const context = await loadExecutionActivityContext(tx, execution.activityId)
    assertExecutionHasEvidenceForApproval(execution, context?.manualEvidencePolicy, options.reason)
    // PRV-03: no se aprueba el cumplimiento de una semana que todavía no ocurre.
    assertPdtpCellNotInFuture(execution, "No se puede aprobar una ejecución de una semana que aún no ocurre.")

    const now = new Date().toISOString()
    const [updated] = await tx.update(pdtpExecutions)
      .set({
        status: "approved",
        approvedByUserId: userId,
        approvedAt: now,
        rejectedByUserId: null,
        rejectedAt: null,
        rejectionReason: null,
        sourceMetadataJson: {
          ...((execution.sourceMetadataJson ?? {}) as Record<string, unknown>),
          approvalMode: "manual",
          manuallyApprovedByUserId: userId,
          manuallyApprovedAt: now,
          ...(options.reason?.trim() ? { approvalReason: options.reason.trim() } : {}),
        },
        updatedAt: now,
      })
      .where(and(
        eq(pdtpExecutions.id, executionId),
        eq(pdtpExecutions.status, "submitted"),
      )).returning()
    if (!updated) throw new Error("La ejecución cambió de estado antes de poder aprobarse. Actualiza la página e inténtalo nuevamente.")
    if (execution.obligationId) {
      const [closed] = await tx.update(pdtpObligations).set({
        status: "completed",
        completedQuantity: execution.executedQuantity,
        completedAt: now,
        updatedAt: now,
      }).where(and(
        eq(pdtpObligations.id, execution.obligationId),
        eq(pdtpObligations.status, "reported"),
      )).returning({ id: pdtpObligations.id })
      if (!closed) throw new Error("La obligación asociada cambió antes de completar su aprobación.")
    }
    // PREV-I08-e: la ocurrencia programada enlazada se cumple al aprobar su
    // ejecución (D19), en la misma transacción y con la ejecución ya bloqueada
    // (orden ejecución → ocurrencia). Si el mes de la ocurrencia está cerrado,
    // la aprobación falla: cambiaría un indicador ya congelado.
    if (updated.scheduledInstanceId) {
      await syncPdtpScheduledInstanceFromExecution(tx, { executionId: updated.id, trigger: "approval", userId })
    }
    await recordOperationalActivity({
      eventType: "pdtp.execution_approved",
      module: "pdtp",
      entityType: "pdtp_execution",
      entityId: updated.id,
      worksiteId: execution.worksiteId,
      actorUserId: userId,
      payload: { status: "approved", obligationCompleted: Boolean(execution.obligationId) },
    }, tx)
    await recordPdtpExecutionHistory(tx, {
      executionId: updated.id,
      worksiteId: execution.worksiteId,
      changeType: "approved",
      actorUserId: userId,
      before: pdtpExecutionHistorySnapshot(execution),
      after: pdtpExecutionHistorySnapshot(updated),
    })
    // PREV-I04: aprobar cambia lo que el programa declara cumplido; queda en
    // su control de cambios, igual que desvíos y cierres.
    if (context) {
      await addPdtpChangeLogEntry(
        context.programId, context.programVersion, userId, `execution:${updated.id}`,
        { status: execution.status },
        { status: "approved" },
        `Ejecución de la actividad N°${context.n} (mes ${execution.month}, semana ${execution.week}) aprobada.${options.reason?.trim() ? ` Motivo: ${options.reason.trim()}` : ""}`,
        tx,
      )
    }
    return updated
  })
}

type BatchApprovalRow = Pick<ApprovalEvidenceRow, "origin" | "executedQuantity" | "evidenceUrl" | "evidencePhotos" | "evidenceText" | "evidenceStatus">

/**
 * Qué se puede aprobar junto con otras: sólo lo que muestra su evidencia y no
 * pide mirarlo aparte. Queda fuera una cantidad 0 (no suma cumplimiento), lo que
 * llegó de otro módulo sin verificar (exige motivo) y lo que no tiene respaldo.
 */
function allowsBatchApproval(row: BatchApprovalRow, manualEvidencePolicy: string | undefined): boolean {
  const photos = Array.isArray(row.evidencePhotos) ? row.evidencePhotos as string[] : []
  const showsEvidence = Boolean(row.evidenceUrl) || photos.length > 0 || Boolean(row.evidenceText?.trim())
  return Number(row.executedQuantity) > 0
    && showsEvidence
    && !pdtpExecutionNeedsApprovalReason(row)
    && !manualExecutionLacksEvidence(row, manualEvidencePolicy)
}

export type PdtpBatchApprovalResult = {
  approvedIds: string[]
  /** Lo que no se aprobó, con el error de su propia aprobación. */
  failures: Array<{ executionId: string; error: unknown }>
}

/**
 * Aprueba varias semanas de UNA faena. Cada una pasa por `approvePdtpExecution`
 * —mismas reglas, misma traza y su propia transacción—: si una no se puede
 * (alguien la resolvió antes, el mes se cerró), las demás quedan aprobadas y esa
 * vuelve con su motivo.
 */
export async function approvePdtpExecutions(
  executionIds: readonly string[],
  userId: string,
  scope: WorksiteScope,
): Promise<PdtpBatchApprovalResult> {
  const ids = [...new Set(executionIds)]
  if (ids.length === 0) throw new Error("Elige al menos una semana para aprobar.")
  if (ids.length > PDTP_BATCH_APPROVAL_LIMIT) {
    throw new Error(`Se pueden aprobar hasta ${PDTP_BATCH_APPROVAL_LIMIT} semanas a la vez.`)
  }
  const rows = await db.select({
    id: pdtpExecutions.id,
    worksiteId: pdtpExecutions.worksiteId,
    origin: pdtpExecutions.origin,
    executedQuantity: pdtpExecutions.executedQuantity,
    evidenceUrl: pdtpExecutions.evidenceUrl,
    evidencePhotos: pdtpExecutions.evidencePhotos,
    evidenceText: pdtpExecutions.evidenceText,
    evidenceStatus: pdtpExecutions.evidenceStatus,
    manualEvidencePolicy: pdtpActivities.manualEvidencePolicy,
  }).from(pdtpExecutions)
    .innerJoin(pdtpActivities, eq(pdtpActivities.id, pdtpExecutions.activityId))
    .where(inArray(pdtpExecutions.id, ids))
  const worksiteIds = new Set(rows.map((row) => row.worksiteId))
  for (const worksiteId of worksiteIds) assertWorksiteAccess(worksiteId, scope)
  if (worksiteIds.size > 1) throw new Error("Elige semanas de una sola faena.")

  const rowById = new Map(rows.map((row) => [row.id, row]))
  const result: PdtpBatchApprovalResult = { approvedIds: [], failures: [] }
  for (const executionId of ids) {
    try {
      const row = rowById.get(executionId)
      if (!row) throw new Error("Ejecución PDTP no encontrada.")
      if (!allowsBatchApproval(row, row.manualEvidencePolicy)) {
        throw new Error("No muestra evidencia que respalde el trabajo: revísala por separado.")
      }
      await approvePdtpExecution(executionId, userId, scope)
      result.approvedIds.push(executionId)
    } catch (error) {
      result.failures.push({ executionId, error })
    }
  }
  return result
}

export async function rejectPdtpExecution(
  executionId: string,
  userId: string,
  reason: string,
  scope: WorksiteScope,
) {
  if (!reason || reason.trim().length === 0) {
    throw new Error("Debes indicar el motivo del rechazo.")
  }
  // #24: el servicio repite el mínimo del esquema porque también lo llaman
  // conectores y scripts que no pasan por la acción.
  if (reason.trim().length < PDTP_REASON_MIN_LENGTH) {
    throw new Error(`El motivo del rechazo debe tener al menos ${PDTP_REASON_MIN_LENGTH} caracteres.`)
  }
  if (reason.length > 1000) {
    throw new Error("El motivo del rechazo no puede superar 1000 caracteres.")
  }
  const rejected = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM ${pdtpExecutions} WHERE id = ${executionId} FOR UPDATE`)
    const [execution] = await tx.select().from(pdtpExecutions).where(eq(pdtpExecutions.id, executionId)).limit(1)
    if (!execution) throw new Error("Ejecución PDTP no encontrada.")
    if (execution.status === "approved") throw new Error("La ejecución ya fue aprobada, no se puede rechazar.")
    if (execution.status === "rejected") throw new Error("La ejecución ya fue rechazada.")
    if (execution.status !== "submitted") throw new Error("Todavía no se envía a aprobación.")
    assertWorksiteAccess(execution.worksiteId, scope)
    await assertPdtpPeriodOpenForExecution(tx, execution)

    const now = new Date().toISOString()
    const [updated] = await tx.update(pdtpExecutions)
      .set({
        status: "rejected",
        rejectedByUserId: userId,
        rejectedAt: now,
        rejectionReason: reason.trim(),
        updatedAt: now,
      })
      .where(and(
        eq(pdtpExecutions.id, executionId),
        eq(pdtpExecutions.status, "submitted"),
      )).returning()
    if (!updated) throw new Error("La ejecución cambió de estado antes de poder rechazarse. Actualiza la página e inténtalo nuevamente.")
    if (execution.obligationId) {
      await tx.update(pdtpObligations).set({
        status: sql`CASE WHEN ${pdtpObligations.dueAt} < ${now} THEN 'overdue' ELSE 'pending' END`,
        completedQuantity: 0,
        reportedAt: null,
        updatedAt: now,
      }).where(and(eq(pdtpObligations.id, execution.obligationId), eq(pdtpObligations.status, "reported")))
    }
    // PREV-I08-e: la ocurrencia vuelve a trabajo abierto, sin desenlazar: una
    // rechazada puede corregirse y aprobarse después. Si llega otro hecho
    // antes, el enlace desplaza a la rechazada.
    if (updated.scheduledInstanceId) {
      await syncPdtpScheduledInstanceFromExecution(tx, { executionId: updated.id, trigger: "rejection", userId, reason: reason.trim() })
    }
    await recordOperationalActivity({
      eventType: "pdtp.execution_rejected",
      module: "pdtp",
      entityType: "pdtp_execution",
      entityId: updated.id,
      worksiteId: execution.worksiteId,
      actorUserId: userId,
      payload: { status: "rejected", hasObligation: Boolean(execution.obligationId), reason: reason.trim() },
    }, tx)
    await recordPdtpExecutionHistory(tx, {
      executionId: updated.id,
      worksiteId: execution.worksiteId,
      changeType: "rejected",
      actorUserId: userId,
      reason: reason.trim(),
      before: pdtpExecutionHistorySnapshot(execution),
      after: pdtpExecutionHistorySnapshot(updated),
    })
    const context = await loadExecutionActivityContext(tx, execution.activityId)
    if (context) {
      await addPdtpChangeLogEntry(
        context.programId, context.programVersion, userId, `execution:${updated.id}`,
        { status: execution.status },
        { status: "rejected", reason: reason.trim() },
        `Ejecución de la actividad N°${context.n} (mes ${execution.month}, semana ${execution.week}) rechazada. Motivo: ${reason.trim()}`,
        tx,
      )
    }
    return updated
  })
  // Después del commit: quien la registró se entera sin tener que volver a mirar.
  notifyAfterCommit(() => notifyPdtpExecutionRejected(rejected))
  return rejected
}

export type PendingPdtpExecution = {
  id: string
  activityId: string
  activityN: number
  activityName: string
  worksiteId: string
  worksiteName: string
  year: number
  month: number
  week: number
  executedQuantity: number
  evidenceText: string | null
  evidenceUrl: string | null
  evidencePhotos: string[]
  executedByUserId: string | null
  executedByName: string | null
  executedAt: string | null
  /** Manual y sin respaldo: el servidor no la aprueba, sólo se puede rechazar. */
  lacksEvidence: boolean
  /** PRV-02: llegó de otro módulo sin evidencia verificada; aprobarla exige motivo. */
  needsApprovalReason: boolean
  /** Muestra su evidencia y no pide revisarla aparte: se puede aprobar junto con otras. */
  allowsBatchApproval: boolean
  origin: string
}

export function pdtpExecutionNeedsApprovalReason(row: { origin: string; evidenceStatus: string }): boolean {
  return row.origin === "integration" && row.evidenceStatus !== "provided"
}

export async function listPendingPdtpExecutions(
  scope: WorksiteScope,
  filter: { programId?: string; year?: number } = {},
): Promise<PendingPdtpExecution[]> {
  // Bug E: antes exigía un `year` fijo (el caller pasaba
  // currentPdtpPeriod().year) — un programa cuyo año difiere del calendario
  // (o cuyas ejecuciones ya no son del año en curso) nunca aparecía acá.
  // Con `programId` filtramos por las actividades de ESE programa (no por
  // año: un programa tiene un solo año, y así funciona sin importar cuál
  // sea). Sin programId ni year, se listan pendientes de todos los años.
  const rows = await db
    .select({
      id: pdtpExecutions.id,
      activityId: pdtpExecutions.activityId,
      activityN: pdtpActivities.n,
      activityName: pdtpActivities.activity,
      worksiteId: pdtpExecutions.worksiteId,
      worksiteName: worksites.name,
      year: pdtpExecutions.year,
      month: pdtpExecutions.month,
      week: pdtpExecutions.week,
      executedQuantity: pdtpExecutions.executedQuantity,
      evidenceText: pdtpExecutions.evidenceText,
      evidenceUrl: pdtpExecutions.evidenceUrl,
      evidencePhotos: pdtpExecutions.evidencePhotos,
      executedByUserId: pdtpExecutions.executedByUserId,
      executedByName: users.name,
      executedAt: pdtpExecutions.executedAt,
      origin: pdtpExecutions.origin,
      evidenceStatus: pdtpExecutions.evidenceStatus,
      manualEvidencePolicy: pdtpActivities.manualEvidencePolicy,
    })
    .from(pdtpExecutions)
    .innerJoin(pdtpActivities, eq(pdtpExecutions.activityId, pdtpActivities.id))
    .innerJoin(worksites, eq(pdtpExecutions.worksiteId, worksites.id))
    .leftJoin(users, eq(pdtpExecutions.executedByUserId, users.id))
    .where(and(
      eq(pdtpExecutions.status, "submitted"),
      filter.programId ? eq(pdtpActivities.programId, filter.programId) : undefined,
      filter.year ? eq(pdtpExecutions.year, filter.year) : undefined,
      scope === "all" ? undefined : inArray(pdtpExecutions.worksiteId, scope),
    ))
    .orderBy(asc(worksites.name), asc(pdtpExecutions.month), asc(pdtpExecutions.week))

  return rows.map(({ origin, evidenceStatus, manualEvidencePolicy, ...r }) => ({
    ...r,
    origin,
    lacksEvidence: manualExecutionLacksEvidence({ ...r, origin, evidenceStatus }, manualEvidencePolicy),
    allowsBatchApproval: allowsBatchApproval({ ...r, origin, evidenceStatus }, manualEvidencePolicy),
    evidencePhotos: Array.isArray(r.evidencePhotos) ? r.evidencePhotos : [],
    needsApprovalReason: pdtpExecutionNeedsApprovalReason({ origin, evidenceStatus }),
  }))
}

/**
 * PRV-20 (auditoría 2026-09-28): cuántas ejecuciones esperan aprobación. El
 * tile "Ejecutadas" sólo cuenta las aprobadas, así que un trabajo registrado y
 * sin aprobar desaparecía del resumen sin decir que existía.
 */
export async function countPendingPdtpExecutions(scope: WorksiteScope, filter: { programId: string; worksiteId?: string | null }): Promise<number> {
  if (scope !== "all" && scope.length === 0) return 0
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(pdtpExecutions)
    .innerJoin(pdtpActivities, eq(pdtpExecutions.activityId, pdtpActivities.id))
    .where(and(
      eq(pdtpExecutions.status, "submitted"),
      eq(pdtpActivities.programId, filter.programId),
      filter.worksiteId ? eq(pdtpExecutions.worksiteId, filter.worksiteId) : undefined,
      scope === "all" ? undefined : inArray(pdtpExecutions.worksiteId, scope),
    ))
  return Number(row?.total ?? 0)
}

export async function getPendingPdtpApprovalsForView(params: {
  worksiteId: string
  year: number
  activityIds: string[]
}): Promise<Array<{ id: string; activityId: string; month: number; week: number; origin: string; executedByUserId: string | null; needsApprovalReason: boolean }>> {
  if (params.activityIds.length === 0) return []
  const rows = await db
    .select({
      id: pdtpExecutions.id,
      activityId: pdtpExecutions.activityId,
      month: pdtpExecutions.month,
      week: pdtpExecutions.week,
      origin: pdtpExecutions.origin,
      executedByUserId: pdtpExecutions.executedByUserId,
      evidenceStatus: pdtpExecutions.evidenceStatus,
    })
    .from(pdtpExecutions)
    .where(and(
      eq(pdtpExecutions.worksiteId, params.worksiteId),
      eq(pdtpExecutions.status, "submitted"),
      eq(pdtpExecutions.year, params.year),
      inArray(pdtpExecutions.activityId, params.activityIds),
    ))
  return rows.map(({ evidenceStatus, ...row }) => ({
    ...row,
    needsApprovalReason: pdtpExecutionNeedsApprovalReason({ origin: row.origin, evidenceStatus }),
  }))
}

/**
 * M-18 (auditoría 2026-09-28): el control de cambios mostraba sólo las 20
 * entradas más recientes y lo anterior no se podía consultar desde la
 * plataforma. Ahora se pagina.
 */
export async function getPdtpChangeLog(programId: string, options: { offset?: number; limit?: number } = {}) {
  return db
    .select()
    .from(pdtpChangeLog)
    .where(eq(pdtpChangeLog.programId, programId))
    .orderBy(desc(pdtpChangeLog.changedAt), desc(pdtpChangeLog.id))
    .limit(options.limit ?? 20)
    .offset(options.offset ?? 0)
}

export async function countPdtpChangeLog(programId: string): Promise<number> {
  const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(pdtpChangeLog).where(eq(pdtpChangeLog.programId, programId))
  return Number(row?.total ?? 0)
}
