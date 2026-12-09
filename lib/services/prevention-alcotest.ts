/**
 * Alcotest (G14, DS 44 / DO-48).
 *
 * N°30 y N°31 tienen el mismo texto de catálogo ("Realizar alcotest") y sólo
 * difieren en el responsable declarado: PRF para la N°30, supervisor o jefe
 * de terreno para la N°31. El conector no distingue por un campo propio de la
 * fila — elige el número por el rol de quien registra el control, mismo
 * criterio que la N°64/65 de EPP (dos instrumentos, uno por rol).
 *
 * N°32 ("Envío de registros según DO-48") es un acto sobre el *lote* mensual
 * de controles, no sobre cada control: acreditarla por control repetiría el
 * error que ya documentó la N°28 (cerrar inspecciones una por una en vez de
 * por el conjunto). `alcoholTestDispatches` es la entidad de ese lote.
 */
import { and, asc, desc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  alcoholTestDispatches,
  alcoholTests,
  preventionReservedCases,
  serviceEquipment,
  sstDocuments,
  sstDocumentTypes,
  sstDocumentVersions,
  workers,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { chileLocalDateTimeToUtc } from "@/lib/utils"
import type { WorksiteScope as SessionWorksiteScope } from "@/lib/auth/scope"
import {
  ALCOTEST_NO_RIOHS_MESSAGE,
  alcotestControlProblem,
  type AlcotestConsent,
  type AlcotestResultUnit,
  type AlcotestSelectionMethod,
} from "@/lib/prevention/alcotest-control"
import { RIOHS_DOCUMENT_TYPE_CODE } from "@/lib/prevention/riohs"
import type { SignatureCaptureInput } from "@/lib/prevention/signatures"
import { captureSignature } from "@/lib/services/prevention-signatures"
import { createPreventionReservedCase } from "@/lib/services/prevention-reserved-cases"
import { decryptPreventionPayload } from "@/lib/security/prevention-field-encryption"
import type { RequestContext } from "@/lib/services/prevention-documents/utils"
import { assertWorksiteAccess, type WorksiteScope } from "@/lib/services/pdtp/helpers"
import { recordPdtpFulfillmentEvent } from "@/lib/services/pdtp/fulfillment"
import { recordPdtpTriggerEventSafe } from "@/lib/services/pdtp/trigger-events"
import { pdtpCatalogActivityIdForLegacyNumber } from "@/lib/services/pdtp-adapters/catalog-activities-2026"
import { fulfillAlcotestSlotTx, resolveAlcotestSlotEvidenceRef } from "@/lib/services/prevention-alcotest-slots"
import { resolveAlcotestActivityNumber } from "@/lib/prevention/program-slots-2026"

/** Familia de `service_equipment` que corresponde a un alcotómetro. */
export const ALCOTEST_EQUIPMENT_KIND = "alcotest"

const ALCOTEST_DISPATCH_ACTIVITY_NUMBER = 32

/**
 * Qué actividad cierra un control, según el rol de quien lo registra (N°30
 * PRF, N°31 supervisor/jefe de terreno). `null` si el rol no mapea a ninguna
 * de las dos — el permiso de escritura ya debería haberlo impedido, así que el
 * caller lo trata como un error de datos, no como un caso normal sin
 * acreditación. Definida junto a la serie de casillas
 * (`program-slots-2026.ts`); se reexporta acá, donde siempre vivió.
 */
export { resolveAlcotestActivityNumber }

export type RecordAlcoholTestInput = {
  worksiteId: string
  testedWorkerId?: string | null
  testedPersonName?: string | null
  equipmentId?: string | null
  shift: string
  performedAt: string
  result?: "negativo" | "positivo"
  /** PRG-09: cómo se eligió a la persona. Obligatorio en todo control nuevo. */
  selectionMethod: AlcotestSelectionMethod
  /** PRG-09: consentimiento de la persona. «otorgado» exige `signature`. */
  consent: AlcotestConsent
  /** Firma de la persona controlada (consentimiento otorgado). Va dentro de la transacción del control. */
  signature?: SignatureCaptureInput | null
  /** Valor medido; con `resultUnit`. Obligatorio si el resultado es positivo. */
  numericResult?: number | null
  resultUnit?: AlcotestResultUnit | null
  evidenceUrl?: string | null
  /**
   * La casilla del programa que este control cumple, si cumple alguna. Opcional
   * a propósito: un control extraordinario —una fiscalización sorpresa, un
   * ingreso fuera de turno— se registra igual y no ocupa una celda del
   * cronograma ni cuenta en el denominador.
   */
  slotId?: string | null
}

export type CurrentRiohs = { versionId: string; documentId: string; version: number }

type Client = typeof db | Tx

/**
 * La versión vigente del Reglamento Interno que regula el control de alcohol en
 * una faena: la del documento RIOHS de esa faena si lo hay y, si no, la de la
 * empresa (documento sin faena). `null` si no hay ninguna publicada.
 */
export async function resolveCurrentRiohsVersion(client: Client, worksiteId: string): Promise<CurrentRiohs | null> {
  const rows = await client.select({
    versionId: sstDocumentVersions.id,
    documentId: sstDocuments.id,
    version: sstDocumentVersions.version,
    worksiteId: sstDocuments.worksiteId,
  })
    .from(sstDocuments)
    .innerJoin(sstDocumentTypes, eq(sstDocumentTypes.id, sstDocuments.typeId))
    .innerJoin(sstDocumentVersions, eq(sstDocumentVersions.id, sstDocuments.currentVersionId))
    .where(and(
      eq(sstDocumentTypes.code, RIOHS_DOCUMENT_TYPE_CODE),
      eq(sstDocuments.status, "vigente"),
      eq(sstDocumentVersions.status, "vigente"),
    ))
  const specific = rows.find((row) => row.worksiteId === worksiteId)
  const found = specific ?? rows.find((row) => row.worksiteId === null)
  return found ? { versionId: found.versionId, documentId: found.documentId, version: found.version } : null
}

/** El RIOHS vigente de cada faena (para mostrar «Regulado en el RIOHS versión N» en el formulario). */
export async function listCurrentRiohsByWorksite(worksiteIds: readonly string[]): Promise<Record<string, CurrentRiohs | null>> {
  const entries = await Promise.all(worksiteIds.map(async (id) => [id, await resolveCurrentRiohsVersion(db, id)] as const))
  return Object.fromEntries(entries)
}

/** Número de versión del RIOHS con que se hizo cada control, para el detalle. */
export async function listRiohsVersionNumbers(versionIds: readonly string[]): Promise<Map<string, number>> {
  const unique = [...new Set(versionIds)]
  if (unique.length === 0) return new Map()
  const rows = await db.select({ id: sstDocumentVersions.id, version: sstDocumentVersions.version })
    .from(sstDocumentVersions).where(inArray(sstDocumentVersions.id, unique))
  return new Map(rows.map((row) => [row.id, row.version]))
}

/** Personas de la dotación de una faena, candidatas a ser evaluadas. */
export async function listAlcotestWorkers(scope: WorksiteScope, worksiteId?: string) {
  if (worksiteId) assertWorksiteAccess(worksiteId, scope)
  if (scope !== "all" && scope.length === 0) return []
  return db.select({
    id: workers.id, firstName: workers.firstName, lastName: workers.lastName,
    position: workers.position, worksiteId: workers.worksiteId,
  })
    .from(workers)
    .where(and(
      eq(workers.isActive, true),
      worksiteId ? eq(workers.worksiteId, worksiteId) : undefined,
      !worksiteId && scope !== "all" ? inArray(workers.worksiteId, scope) : undefined,
    ))
    .orderBy(asc(workers.lastName), asc(workers.firstName))
}

/**
 * Alcotómetros dados de alta como equipo de servicio. Su calibración se
 * controla en ese registro, que es la razón de enlazarlos: un control hecho
 * con un equipo descalibrado no prueba nada, y sin el enlace el sistema no
 * puede distinguirlo.
 */
export async function listAlcotestEquipment(scope: WorksiteScope, worksiteId?: string) {
  if (worksiteId) assertWorksiteAccess(worksiteId, scope)
  if (scope !== "all" && scope.length === 0) return []
  return db.select({
    id: serviceEquipment.id, code: serviceEquipment.code, name: serviceEquipment.name,
    brand: serviceEquipment.brand, model: serviceEquipment.model, worksiteId: serviceEquipment.worksiteId,
  })
    .from(serviceEquipment)
    .where(and(
      eq(serviceEquipment.kind, ALCOTEST_EQUIPMENT_KIND),
      eq(serviceEquipment.isActive, true),
      worksiteId ? eq(serviceEquipment.worksiteId, worksiteId) : undefined,
      !worksiteId && scope !== "all" ? inArray(serviceEquipment.worksiteId, scope) : undefined,
    ))
    .orderBy(asc(serviceEquipment.code))
}

/**
 * Registra un control y lo envía al motor de acreditación.
 *
 * M0.4: pasa `autoApproveByUserId`, pero el motor (`accreditPdtpFromEvent`,
 * `AUTO_APPROVE_SOURCE_TYPES_WITH_REAL_EVIDENCE`) sólo auto-aprueba el
 * alcotest cuando el `evidenceRef` es real — la ruta de la casilla
 * (`slotEvidenceRef`) o una URL, nunca el rótulo sintético `Control de
 * alcotest <id>` de un control extraordinario sin casilla. Sin evidencia
 * real la ejecución nace `submitted`, igual que antes de este cambio.
 */
export async function recordAlcoholTest(
  input: RecordAlcoholTestInput,
  performedByUserId: string,
  performerRoles: string[],
  scope: WorksiteScope,
) {
  assertWorksiteAccess(input.worksiteId, scope)
  const activityNumber = resolveAlcotestActivityNumber(performerRoles)
  if (activityNumber === null) {
    throw new Error("Tu rol no está habilitado para registrar un alcotest en el programa de trabajo preventivo.")
  }
  if (!input.testedWorkerId && !input.testedPersonName?.trim()) {
    throw new Error("Indica a quién se le tomó el control: una persona de la dotación o el nombre de un tercero.")
  }
  if (input.testedWorkerId && input.testedPersonName?.trim()) {
    throw new Error("Es una persona de la dotación o un tercero, no ambos.")
  }

  // Pertenencia a la faena, en las dos FK: un control atribuido a una persona
  // o a un equipo de otra faena es un registro que no se sostiene.
  if (input.testedWorkerId) {
    const [worker] = await db.select().from(workers).where(eq(workers.id, input.testedWorkerId)).limit(1)
    if (!worker || !worker.isActive) throw new Error("La persona evaluada no existe o está inactiva.")
    if (worker.worksiteId !== input.worksiteId) {
      throw new Error("La persona evaluada pertenece a otra faena.")
    }
  }
  if (input.equipmentId) {
    const [equipment] = await db.select().from(serviceEquipment).where(eq(serviceEquipment.id, input.equipmentId)).limit(1)
    if (!equipment || !equipment.isActive) throw new Error("El alcotómetro no existe o está inactivo.")
    if (equipment.kind !== ALCOTEST_EQUIPMENT_KIND) throw new Error("El equipo indicado no es un alcotómetro.")
    if (equipment.worksiteId !== input.worksiteId) throw new Error("El alcotómetro pertenece a otra faena.")
  }

  // PRG-09: coherencia de consentimiento, firma y valor medido (reglas en `alcotest-control`).
  const result = input.result ?? "negativo"
  const problem = alcotestControlProblem({
    result,
    consent: input.consent,
    numericResult: input.numericResult,
    resultUnit: input.resultUnit,
    signature: input.signature ?? null,
  })
  if (problem) throw new Error(problem)
  // El control sólo es lícito si lo regula un RIOHS publicado (Ord. DT 3032/047): se liga a su versión.
  const riohs = await resolveCurrentRiohsVersion(db, input.worksiteId)
  if (!riohs) throw new Error(ALCOTEST_NO_RIOHS_MESSAGE)

  const now = new Date().toISOString()
  const id = nanoid()
  /* El control y la casilla que cumple se escriben en la misma transacción: si
   * el registro se revierte, la casilla no puede quedar en verde sin hecho. La
   * acreditación va después del commit, para no dejar ejecuciones huérfanas. */
  const { created, slotEvidenceRef, plannedPeriod } = await db.transaction(async (tx) => {
    const [row] = await tx.insert(alcoholTests).values({
      id,
      worksiteId: input.worksiteId,
      performedByUserId,
      testedWorkerId: input.testedWorkerId ?? null,
      testedPersonName: input.testedWorkerId ? null : (input.testedPersonName?.trim() ?? null),
      equipmentId: input.equipmentId ?? null,
      shift: input.shift,
      performedAt: input.performedAt,
      result,
      evidenceUrl: input.evidenceUrl ?? null,
      selectionMethod: input.selectionMethod,
      consent: input.consent,
      numericResult: input.numericResult ?? null,
      resultUnit: input.numericResult === null || input.numericResult === undefined ? null : (input.resultUnit ?? null),
      riohsVersionId: riohs.versionId,
      createdAt: now,
      updatedAt: now,
    }).returning()

    // El consentimiento otorgado queda firmado en la misma transacción: sin la firma no hay control.
    if (input.consent === "otorgado" && input.signature) {
      await captureSignature(tx, {
        subjectType: "alcohol_consent",
        subjectId: id,
        role: "trabajador",
        signature: input.signature,
        signerWorkerId: input.testedWorkerId ?? null,
        worksiteId: input.worksiteId,
        capturedByUserId: performedByUserId,
      })
    }

    if (!input.slotId) {
      return {
        created: row!,
        slotEvidenceRef: null as string | null,
        plannedPeriod: undefined as { year: number; month: number; week: number } | undefined,
      }
    }
    const slot = await fulfillAlcotestSlotTx(tx, {
      slotId: input.slotId,
      worksiteId: input.worksiteId,
      userId: performedByUserId,
      testId: id,
    })
    return {
      created: row!,
      slotEvidenceRef: await resolveAlcotestSlotEvidenceRef(tx, input.slotId),
      /* La celda que el control acredita es la que la casilla ya tenía
       * planificada, no la del mes en que el control llegó registrado: uno
       * tomado tarde no debe pagar un mes que no le corresponde. */
      plannedPeriod: { year: slot.year, month: slot.scheduledMonth, week: slot.scheduledWeek },
    }
  })

  await recordPdtpTriggerEventSafe({
    connectorKey: "alcotest",
    eventKey: "test_registered",
    sourceType: "alcotest",
    sourceId: `alcotest:${id}`,
    worksiteId: input.worksiteId,
    occurredAt: input.performedAt,
    payload: { alcoholTestId: id, testedWorkerId: input.testedWorkerId ?? null, result: input.result ?? "negativo" },
  })

  await recordPdtpFulfillmentEvent({
    sourceType: "alcotest",
    // Sin año/mes: la clave idempotente del motor no los incluye
    // (accreditation.ts:144-151), así que cada control es su propio id.
    sourceId: `alcotest:${id}`,
    worksiteId: input.worksiteId,
    catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(activityNumber)],
    occurredAt: input.performedAt,
    ...(plannedPeriod ? { plannedPeriod } : {}),
    /* La ruta del archivo de la casilla, no un rótulo inventado: un
     * `evidenceRef` sintético pasa el motor de acreditación pero no sirve ante
     * un fiscalizador, que es el único lector que importa. Un control
     * extraordinario no tiene casilla y conserva el rótulo, porque tampoco
     * acredita una celda del cronograma. */
    evidenceRef: slotEvidenceRef ?? input.evidenceUrl ?? `Control de alcotest ${id}`,
    // M0.4: el motor exige además evidencia real para auto-aprobar esta
    // fuente — un control extraordinario sin casilla ni URL queda `submitted`.
    autoApproveByUserId: performedByUserId,
    actorUserId: performedByUserId,
    metadata: {
      alcoholTestId: id,
      result: input.result ?? "negativo",
      testedWorkerId: input.testedWorkerId ?? null,
      equipmentId: input.equipmentId ?? null,
    },
  })

  return created
}

/**
 * Abre una investigación reservada (categoría `investigacion_interna`) a partir
 * de un control con resultado positivo. La referencia al control va DENTRO del
 * contenido cifrado: ni el código del caso ni su lista dicen de qué control
 * viene. Sólo quien tiene `prevention:reserved_case:investigate` y alcance sobre
 * la faena. No notifica a nadie: el resultado no sale de quien lo registra.
 */
export async function openAlcoholInvestigation(args: {
  testId: string
  ctx: RequestContext
  scope: SessionWorksiteScope
  permissions: readonly string[]
}) {
  const [test] = await db.select().from(alcoholTests).where(eq(alcoholTests.id, args.testId)).limit(1)
  const inScope = args.scope.mode === "all" || (args.scope.mode === "some" && test !== undefined && args.scope.ids.includes(test.worksiteId))
  if (!test || !inScope) throw new Error("Control no encontrado o fuera de alcance.")
  if (test.result !== "positivo") throw new Error("Sólo un control con resultado positivo abre una investigación.")
  const reference = `Control de alcohol ${test.id}`
  return createPreventionReservedCase({
    // B5: un clic repetido (o dos personas a la vez) no abre otro caso del mismo
    // control. La referencia vive dentro del contenido cifrado, así que se
    // compara descifrando los casos abiertos de la faena; la fila del control se
    // bloquea para que dos envíos simultáneos se serialicen.
    guard: async (tx) => {
      await tx.select({ id: alcoholTests.id }).from(alcoholTests).where(eq(alcoholTests.id, test.id)).for("update")
      const open = await tx.select({
        id: preventionReservedCases.id,
        encryptedPayload: preventionReservedCases.encryptedPayload,
        iv: preventionReservedCases.iv,
        authTag: preventionReservedCases.authTag,
        keyVersion: preventionReservedCases.keyVersion,
      }).from(preventionReservedCases).where(and(
        eq(preventionReservedCases.worksiteId, test.worksiteId),
        eq(preventionReservedCases.category, "investigacion_interna"),
        ne(preventionReservedCases.status, "cerrado"),
      ))
      for (const row of open) {
        try {
          const payload = decryptPreventionPayload<Record<string, unknown>>(row, `reserved:${row.id}`)
          if (payload.origen === "control_alcohol" && payload.referencia === reference) {
            throw new Error("Este control ya tiene una investigación abierta.")
          }
        } catch (error) {
          if (error instanceof Error && error.message.startsWith("Este control")) throw error
          // Un caso que no se puede descifrar no es de este control: se ignora.
        }
      }
    },
    input: {
      worksiteId: test.worksiteId,
      category: "investigacion_interna",
      payload: {
        origen: "control_alcohol",
        referencia: reference,
        detalle: "Investigación abierta desde un control de alcohol con resultado positivo.",
      },
    },
    ctx: args.ctx,
    scope: args.scope,
    permissions: args.permissions,
  })
}

export async function listAlcoholTests(scope: WorksiteScope, worksiteId?: string, options: { limit?: number } = {}) {
  if (worksiteId) assertWorksiteAccess(worksiteId, scope)
  if (scope !== "all" && scope.length === 0) return []
  // El alcance y el orden viajan al SQL. Antes la función hacía `select()` de la
  // tabla ENTERA y filtraba y ordenaba en JavaScript: crecía con cada control de
  // todas las faenas aunque la pantalla sólo muestre los 30 últimos de las suyas.
  const query = db.select().from(alcoholTests)
    .where(and(
      worksiteId ? eq(alcoholTests.worksiteId, worksiteId) : undefined,
      scope === "all" ? undefined : inArray(alcoholTests.worksiteId, scope),
    ))
    .orderBy(desc(alcoholTests.performedAt), desc(alcoholTests.id))
  return options.limit === undefined ? await query : await query.limit(options.limit)
}

/**
 * Los controles de alcotest por mes, agregados en SQL (CHART-010): cuántos hubo y
 * cuántos dieron positivo. NO trae filas de controles —ni nombres— para contarlas
 * después; devuelve una fila por mes.
 *
 * - **Alcance**: `scope` es el de la sesión. Con `worksiteId` se acota a una
 *   faena, y pedir una fuera del alcance lanza, igual que `listAlcoholTests`. Un
 *   alcance vacío no tiene serie.
 * - **Mes civil chileno** (`AT TIME ZONE 'America/Santiago'`): un control del 31
 *   de agosto a las 22:00 es de agosto aunque en UTC ya sea septiembre.
 * - `since` (`YYYY-MM-DD`) acota la ventana en SQL.
 * - Los controles rechazados (`consent = 'rechazado'`) quedan fuera.
 */
export async function summarizeAlcoholTestsByMonth(
  scope: WorksiteScope,
  options: { since: string; worksiteId?: string },
): Promise<Array<{ month: string; total: number; positives: number }>> {
  if (options.worksiteId) assertWorksiteAccess(options.worksiteId, scope)
  if (scope !== "all" && scope.length === 0) return []
  const month = sql`to_char(${alcoholTests.performedAt} AT TIME ZONE 'America/Santiago', 'YYYY-MM')`
  return db.select({
    month: sql<string>`${month}`,
    total: sql<number>`COUNT(*)::int`,
    positives: sql<number>`COUNT(*) FILTER (WHERE ${alcoholTests.result} = 'positivo')::int`,
  })
    .from(alcoholTests)
    .where(and(
      options.worksiteId ? eq(alcoholTests.worksiteId, options.worksiteId) : undefined,
      scope === "all" ? undefined : inArray(alcoholTests.worksiteId, scope),
      sql`(${alcoholTests.performedAt} AT TIME ZONE 'America/Santiago')::date >= ${options.since}`,
      // PRG-09: un control rechazado se guarda con resultado `negativo` (el CHECK no
      // admite otro valor) pero no midió nada: no cuenta como control ni como negativo.
      sql`${alcoholTests.consent} IS DISTINCT FROM 'rechazado'`,
    ))
    .groupBy(month)
    .orderBy(month)
}

export type RecordAlcoholTestDispatchInput = {
  worksiteId: string
  year: number
  month: number
  recipient: string
  evidenceUrl?: string | null
  sentAt?: string
  /** La casilla de envío que este registro cumple, si cumple alguna. */
  slotId?: string | null
}

/**
 * Cierra el envío mensual de un período ya transcurrido: cuenta los controles
 * de esa faena en ese (año, mes) y acredita la N°32 una sola vez por período
 * (índice único worksite+year+month evita reenviar el mismo mes dos veces).
 */
export async function recordAlcoholTestDispatch(
  input: RecordAlcoholTestDispatchInput,
  sentByUserId: string,
  scope: WorksiteScope,
) {
  assertWorksiteAccess(input.worksiteId, scope)
  const [existing] = await db.select({ id: alcoholTestDispatches.id }).from(alcoholTestDispatches).where(and(
    eq(alcoholTestDispatches.worksiteId, input.worksiteId),
    eq(alcoholTestDispatches.year, input.year),
    eq(alcoholTestDispatches.month, input.month),
  )).limit(1)
  if (existing) {
    throw new Error(`Ya se registró el envío de ${input.year}-${String(input.month).padStart(2, "0")} para esta faena.`)
  }
  const sentAt = input.sentAt ?? new Date().toISOString()

  // #22: el período es el mes CIVIL chileno. Con `Date.UTC` el corte caía 3–4 h
  // antes de la medianoche local: el control del último día de noche se iba al
  // mes siguiente. `chileLocalDateTimeToUtc` resuelve el desfase de cada borde
  // (-03 o -04), que cambia con el horario de verano.
  const monthStart = (year: number, month: number) =>
    chileLocalDateTimeToUtc(`${year}-${String(month).padStart(2, "0")}-01T00:00`)
  const periodStart = monthStart(input.year, input.month)
  const periodEnd = input.month === 12 ? monthStart(input.year + 1, 1) : monthStart(input.year, input.month + 1)
  // El índice único (faena, año, mes) congela `testCount`: registrar el envío
  // de un mes en curso dejaría fuera para siempre los controles que faltan.
  if (Date.parse(periodEnd) > Date.now()) {
    throw new Error(`El período ${input.year}-${String(input.month).padStart(2, "0")} todavía no ha terminado: el envío se registra cuando cierra el mes.`)
  }
  const testsInPeriod = await db.select().from(alcoholTests).where(and(
    eq(alcoholTests.worksiteId, input.worksiteId),
    gte(alcoholTests.performedAt, periodStart),
    lt(alcoholTests.performedAt, periodEnd),
  ))

  const now = new Date().toISOString()
  const id = nanoid()
  const { created, slotEvidenceRef, plannedPeriod } = await db.transaction(async (tx) => {
    const [row] = await tx.insert(alcoholTestDispatches).values({
      id,
      worksiteId: input.worksiteId,
      year: input.year,
      month: input.month,
      sentByUserId,
      sentAt,
      recipient: input.recipient,
      evidenceUrl: input.evidenceUrl ?? null,
      testCount: testsInPeriod.length,
      createdAt: now,
      updatedAt: now,
    }).returning()

    if (!input.slotId) {
      return {
        created: row!,
        slotEvidenceRef: null as string | null,
        plannedPeriod: undefined as { year: number; month: number; week: number } | undefined,
      }
    }
    const slot = await fulfillAlcotestSlotTx(tx, {
      slotId: input.slotId,
      worksiteId: input.worksiteId,
      userId: sentByUserId,
      dispatchId: id,
    })
    return {
      created: row!,
      slotEvidenceRef: await resolveAlcotestSlotEvidenceRef(tx, input.slotId),
      /* La celda que el envío acredita es la que la casilla ya tenía
       * planificada, no la del mes en que el envío se registró: uno hecho
       * tarde no debe pagar un mes que no le corresponde. */
      plannedPeriod: { year: slot.year, month: slot.scheduledMonth, week: slot.scheduledWeek },
    }
  })

  await recordPdtpFulfillmentEvent({
    sourceType: "alcotest",
    sourceId: `alcotest-dispatch:${id}`,
    worksiteId: input.worksiteId,
    catalogActivityIds: [pdtpCatalogActivityIdForLegacyNumber(ALCOTEST_DISPATCH_ACTIVITY_NUMBER)],
    occurredAt: sentAt,
    ...(plannedPeriod ? { plannedPeriod } : {}),
    evidenceRef: slotEvidenceRef
      ?? input.evidenceUrl
      ?? `Envío de registros ${input.year}-${String(input.month).padStart(2, "0")} a ${input.recipient}`,
    // M0.4: igual que en el control — sólo auto-aprueba con evidencia real.
    autoApproveByUserId: sentByUserId,
    actorUserId: sentByUserId,
    metadata: { alcoholTestDispatchId: id, year: input.year, month: input.month, testCount: testsInPeriod.length },
  })

  return created
}

export async function listAlcoholTestDispatches(scope: WorksiteScope, worksiteId?: string) {
  if (worksiteId) assertWorksiteAccess(worksiteId, scope)
  if (scope !== "all" && scope.length === 0) return []
  const rows = await db.select().from(alcoholTestDispatches)
  const scoped = worksiteId
    ? rows.filter((row) => row.worksiteId === worksiteId)
    : scope === "all" ? rows : rows.filter((row) => scope.includes(row.worksiteId))
  return scoped.sort((a, b) => (b.year - a.year) || (b.month - a.month))
}
