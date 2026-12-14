import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, like, lte, or, sql, type SQL, type SQLWrapper } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { db } from "@/db"
import {
  fuelVehicles, mantRecordCorrectives, mantRecordItems, mantRecordMilestones, mantRecordObservations, mantRecords, mantWorkOrders, mantWorkshopUpdates, users, worksites,
  type MantEquipmentSnapshot,
} from "@/db/schema"
import { escapeLikePattern } from "@/lib/utils"
import { isOwnRecord } from "@/lib/mantencion/record-review-batch"
import type { MantExecutorKind, MantRecordKind, MantRecordStatus, MantReview, MantUnit } from "@/lib/mantencion/types"
import { canActOnRecord, recordVisibility, recordVisibilitySql, type MantViewer, type RecordVisibility } from "./access"
import { returnToWorkshopTransition } from "@/lib/mantencion/work-order-states"
import { canActOnWorkOrder, canSeeWorkOrder, workOrderVisibility } from "./work-orders/access"
import { loadWorkshopCases } from "./records-workshop"
import type { RecordFilters, RecordListQuery, RecordSortKey } from "./records-filters"
import { RECORDS_PAGE_SIZE, SIN_OT_ALERT_SINCE_ISO, compactSearchKey, isWithoutWorkOrderAlert } from "./records-filters"

/**
 * Lista e indicadores de «Registros» (§10). El filtrado es SIEMPRE en el
 * servidor y SIEMPRE parte del alcance del usuario (`recordVisibilitySql`):
 * un supervisor sólo ve su faena y lo propio, un mecánico sólo lo propio. Los
 * filtros que llegan de la URL sólo pueden ACHICAR ese conjunto, nunca
 * agrandarlo.
 */

/** El texto de una columna sin mayúsculas ni signos: lo que `compactSearchKey` deja del texto que se escribe. */
const compactSql = (value: SQLWrapper) => sql`regexp_replace(lower(coalesce(${value}, '')), '[^[:alnum:]]+', '', 'g')`

/**
 * El buscador de la lista: el folio, el código o la patente del equipo, sin que importen las mayúsculas, los guiones ni
 * los espacios («ka91» encuentra KA-91; «mpstf0147», MP-STF-0147). Se compara tal cual se escribió Y compactado: lo
 * escrito literalmente sigue encontrando lo mismo que antes (también el texto con «%» o «_», que se busca literal), y
 * lo compactado agrega las coincidencias que un guion o un espacio impedían. Una búsqueda de sólo signos no tiene
 * versión compactada: queda la literal.
 */
function searchCondition(text: string): SQL {
  const typed = `%${escapeLikePattern(text)}%`
  const code = sql`${mantRecords.equipmentSnapshot}->>'code'`
  const plate = sql`${mantRecords.equipmentSnapshot}->>'plate'`
  const compact = compactSearchKey(text)
  const compactPattern = `%${compact}%`
  return or(
    ilike(mantRecords.folio, typed),
    ilike(code, typed),
    ilike(plate, typed),
    ...(compact ? [
      like(compactSql(mantRecords.folio), compactPattern),
      like(compactSql(code), compactPattern),
      like(compactSql(plate), compactPattern),
    ] : []),
  )!
}

/**
 * Lo que quien mira puede ACTUAR (observar, revisar, anular): la faena del registro o lo propio. Es `canActOnRecord`
 * escrito como SQL. Un equipo trasladado se ve en la hoja de vida, pero se actúa desde la faena que lo firmó.
 */
function recordActSql(visibility: RecordVisibility): SQL {
  if (visibility.kind === "all") return sql`true`
  const parts: SQL[] = []
  if (visibility.worksiteIds.length) parts.push(inArray(mantRecords.worksiteId, visibility.worksiteIds))
  if (visibility.ownUserId) {
    parts.push(eq(mantRecords.registeredBy, visibility.ownUserId), eq(mantRecords.executorUserId, visibility.ownUserId))
  }
  return parts.length ? or(...parts)! : sql`false`
}

/**
 * Preventiva o correctiva sin OT recibida desde la fecha de corte («Registro sin OT»). Es el espejo SQL de
 * `isWithoutWorkOrderAlert` (records-filters.ts): la misma regla en la lista, el filtro y el orden «Por revisar».
 */
function withoutWorkOrderSql(): SQL {
  return sql`(${mantRecords.kind} in ('P', 'C') and ${mantRecords.workOrderId} is null and ${mantRecords.receivedAt} >= ${SIN_OT_ALERT_SINCE_ISO}::timestamptz)`
}

/** El registro tiene fila de hito con alguna de estas bases (subconsulta correlacionada). */
function hasBasis(...bases: string[]): SQL {
  return sql`exists (select 1 from ${mantRecordMilestones} m where m.record_id = ${mantRecords.id} and m.basis in (${sql.join(bases.map((basis) => sql`${basis}`), sql`, `)}))`
}

/**
 * El registro vigente tiene alguna de las alertas que la lista muestra en su columna «Alerta» (las mismas de
 * `RecordListRow.alerts` y del filtro «Alerta»). Es lo que ordena «Por revisar»: primero lo que hay que mirar.
 */
function alertedSql(): SQL {
  return sql`(${mantRecords.status} = 'vigente' and (
    ${mantRecords.readingJumpAlert}
    or ${mantRecords.outOfWorksite}
    or ${mantRecords.duplicateOfRecordId} is not null
    or ${withoutWorkOrderSql()}
    or (${mantRecords.kind} = 'P' and (
      ${hasBasis("salto", "por_confirmar")}
      or (${mantRecords.intervalValue} is distinct from ${mantRecords.suggestedIntervalValue} and not ${hasBasis("pendiente", "migrada", "por_confirmar")})
    ))
  ))`
}

/**
 * La última observación del registro ya tiene la respuesta del mecánico (`responded_at`): la definición de «respondida»
 * de la lista (`RecordListRow.lastObservationAnswered`) y de «Mis pendientes» (`reviewableRecordsWhere`, MEC-AV-2). Sólo
 * la última (por el índice record_id, created_at): no se recorren todas. Sin observaciones, `false`.
 */
export function lastObservationAnsweredSql(): SQL<boolean> {
  return sql<boolean>`coalesce((select o.responded_at is not null from ${mantRecordObservations} o where o.record_id = ${mantRecords.id} order by o.created_at desc, o.id desc limit 1), false)`
}

/** Predicado común de la lista, los indicadores y la exportación. */
export function recordsWhere(viewer: MantViewer, filters: RecordFilters): SQL {
  const visibility = recordVisibility(viewer)
  const conditions: Array<SQL | undefined> = [recordVisibilitySql(visibility)]
  if (filters.worksiteId) conditions.push(eq(mantRecords.worksiteId, filters.worksiteId))
  if (filters.kind) conditions.push(eq(mantRecords.kind, filters.kind))
  if (filters.equipment) conditions.push(searchCondition(filters.equipment))
  if (filters.executor) {
    const [prefix, id] = filters.executor.split(":") as ["u" | "w", string]
    conditions.push(prefix === "u" ? eq(mantRecords.executorUserId, id) : eq(mantRecords.executorWorkshopId, id))
  }
  if (filters.registeredBy) conditions.push(eq(mantRecords.registeredBy, filters.registeredBy))
  if (filters.from) conditions.push(gte(mantRecords.workDate, filters.from))
  if (filters.to) conditions.push(lte(mantRecords.workDate, filters.to))
  if (filters.status) conditions.push(eq(mantRecords.status, filters.status))
  if (filters.review) {
    // Las pestañas de revisión hablan de trabajo por hacer: un registro anulado ya no lo es.
    conditions.push(eq(mantRecords.review, filters.review), eq(mantRecords.status, "vigente"))
    // «Por revisar» es trabajo de quien mira: un registro de otra faena (equipo trasladado) no entra (UI-REG-7).
    if (filters.review === "pendiente") conditions.push(recordActSql(visibility))
  }
  if (filters.alert === "salto") conditions.push(eq(mantRecords.readingJumpAlert, true))
  if (filters.alert === "fuera") conditions.push(eq(mantRecords.outOfWorksite, true))
  if (filters.alert === "pauta") {
    // Un salto de jefatura (UI-PAN-6) o, sin hito que lo explique (ancla, repetida, por confirmar o anterior a los hitos), un intervalo distinto del sugerido.
    conditions.push(and(eq(mantRecords.kind, "P"), sql`(${hasBasis("salto")} or (${mantRecords.intervalValue} is distinct from ${mantRecords.suggestedIntervalValue} and not ${hasBasis("pendiente", "migrada", "por_confirmar")}))`))
  }
  if (filters.alert === "hito") conditions.push(and(eq(mantRecords.kind, "P"), eq(mantRecords.status, "vigente"), hasBasis("por_confirmar")))
  if (filters.alert === "duplicado") conditions.push(isNotNull(mantRecords.duplicateOfRecordId))
  if (filters.alert === "sin_ot") conditions.push(and(eq(mantRecords.status, "vigente"), withoutWorkOrderSql()))
  if (filters.situation === "en_taller") {
    conditions.push(and(
      eq(mantRecords.kind, "C"),
      eq(mantRecords.status, "vigente"),
      sql`exists (select 1 from ${mantRecordCorrectives} c where c.record_id = ${mantRecords.id} and c.in_workshop = true)`,
      sql`not exists (select 1 from ${mantWorkshopUpdates} u where u.record_id = ${mantRecords.id} and u.kind = 'salio')`,
    ))
  }
  if (filters.situation === "paso_taller") {
    conditions.push(and(
      eq(mantRecords.kind, "C"),
      sql`exists (select 1 from ${mantRecordCorrectives} c where c.record_id = ${mantRecords.id} and c.in_workshop = true)`,
    ))
  }
  if (filters.situation === "no_realizados") {
    conditions.push(and(
      eq(mantRecords.kind, "P"),
      sql`exists (select 1 from ${mantRecordItems} i where i.record_id = ${mantRecords.id} and i.value = 'NR')`,
    ))
  }
  return and(...conditions)!
}

export interface RecordListRow {
  id: string
  folio: string | null
  kind: MantRecordKind
  vehicleId: string
  equipment: MantEquipmentSnapshot
  worksiteName: string
  reading: number
  unit: MantUnit
  workDate: string
  signedAt: string
  receivedAt: string
  status: MantRecordStatus
  review: MantReview
  intervalValue: number | null
  executorKind: MantExecutorKind
  executorName: string
  registeredById: string
  registeredByName: string
  /** Preventiva: ítems «No realizado». */
  notDoneCount: number
  alerts: { jump: boolean; outOfWorksite: boolean; manualSchedule: boolean; milestoneToConfirm: boolean; duplicate: boolean; withoutWorkOrder: boolean }
  /** Correctiva que dejó el equipo en taller y sigue ahí. */
  workshop: { daysStopped: number | null; stale: boolean } | null
  /**
   * La OT a la que daba el trabajo una correctiva (F63, D30). El taller de un equipo que va con OT lo retiene la ORDEN, no el
   * registro: el registro dice «no dejó el equipo en taller» y la lista leía «Fuera de taller» con la OT todavía «En taller».
   * `inWorkshop`: la OT sigue «En taller» (`en_ejecucion`). `null` o ausente: sin OT.
   */
  workOrder?: { folio: string; inWorkshop: boolean } | null
  /**
   * La última observación del registro ya tiene la respuesta del mecánico (`responded_at`, la misma definición de
   * «respondida» que el detalle). Sólo dice algo con la revisión «observado»: distingue lo que espera al mecánico de
   * lo que ya espera a jefatura. Sin observaciones, es `false`.
   */
  lastObservationAnswered?: boolean
  /**
   * Quien mira puede observar, revisar o anular este registro (`canActOnRecord`): es de una de sus faenas o es lo
   * propio. Lo que es de otra faena se lee, sin acciones (UI-REG-7).
   */
  canAct: boolean
  /** Lo firmó o lo ejecutó quien mira: nadie revisa lo que firmó o ejecutó (`isOwnRecord`, UI-REG-4). */
  ownRecord: boolean
  /**
   * Por qué es propio, para decirlo en la fila sin casilla: lo firmó quien mira (`registro`) o sólo lo ejecutó
   * (`ejecucion`). Ausente o `null` cuando no es propio.
   */
  ownedAs?: "registro" | "ejecucion" | null
}

/** Columnas de orden. Siempre hay un desempate estable para que la paginación no repita ni pierda filas. */
function orderBy(sort: RecordSortKey, dir: "asc" | "desc"): SQL[] {
  const direction = dir === "asc" ? asc : desc
  const tie = [desc(mantRecords.receivedAt), asc(mantRecords.id)]
  switch (sort) {
    case "folio": return [direction(mantRecords.folio), ...tie]
    case "equipo": return [direction(sql`${mantRecords.equipmentSnapshot}->>'code'`), ...tie]
    case "faena": return [direction(worksites.name), ...tie]
    // Km y horas no se comparan entre sí: primero la unidad (siempre igual), después la lectura (UI-REG-22).
    case "lectura": return [asc(mantRecords.unit), direction(mantRecords.reading), ...tie]
    // La cola de «Por revisar»: lo que tiene alguna alerta primero (`desc`) y, dentro de cada grupo, lo más reciente.
    case "alerta": return [direction(alertedSql()), desc(mantRecords.workDate), desc(mantRecords.receivedAt), asc(mantRecords.id)]
    default: return [direction(mantRecords.workDate), direction(mantRecords.receivedAt), asc(mantRecords.id)]
  }
}

export async function listRecords(
  viewer: MantViewer,
  query: RecordListQuery,
  pageSize: number = RECORDS_PAGE_SIZE,
): Promise<{ rows: RecordListRow[]; total: number; page: number }> {
  const where = recordsWhere(viewer, query.filters)
  const [counted] = await db.select({ total: sql<number>`count(*)::int` }).from(mantRecords).where(where)
  const total = counted?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(query.page, totalPages)
  const registrar = alias(users, "registrar")
  const visibility = recordVisibility(viewer)

  const rows = await db
    .select({
      id: mantRecords.id,
      folio: mantRecords.folio,
      kind: mantRecords.kind,
      vehicleId: mantRecords.vehicleId,
      equipment: mantRecords.equipmentSnapshot,
      worksiteId: mantRecords.worksiteId,
      executorUserId: mantRecords.executorUserId,
      worksiteName: worksites.name,
      reading: mantRecords.reading,
      unit: mantRecords.unit,
      workDate: mantRecords.workDate,
      signedAt: mantRecords.signedAt,
      receivedAt: mantRecords.receivedAt,
      status: mantRecords.status,
      review: mantRecords.review,
      intervalValue: mantRecords.intervalValue,
      suggestedIntervalValue: mantRecords.suggestedIntervalValue,
      executorKind: mantRecords.executorKind,
      executorName: mantRecords.executorName,
      workOrderId: mantRecords.workOrderId,
      registeredById: mantRecords.registeredBy,
      registeredByName: registrar.name,
      jump: mantRecords.readingJumpAlert,
      outOfWorksite: mantRecords.outOfWorksite,
      duplicateOf: mantRecords.duplicateOfRecordId,
      milestoneBasis: sql<string | null>`(select m.basis from ${mantRecordMilestones} m where m.record_id = ${mantRecords.id})`,
      notDoneCount: sql<number>`(select count(*)::int from ${mantRecordItems} i where i.record_id = ${mantRecords.id} and i.value = 'NR')`,
      lastObservationAnswered: lastObservationAnsweredSql(),
    })
    .from(mantRecords)
    .innerJoin(worksites, eq(worksites.id, mantRecords.worksiteId))
    .innerJoin(registrar, eq(registrar.id, mantRecords.registeredBy))
    .where(where)
    .orderBy(...orderBy(query.sort, query.dir))
    .limit(pageSize)
    .offset((page - 1) * pageSize)

  const correctiveIds = rows.filter((row) => row.kind === "C" && row.status === "vigente").map((row) => row.id)
  const cases = correctiveIds.length
    ? await loadWorkshopCases(and(inArray(mantRecords.id, correctiveIds), eq(mantRecords.status, "vigente")))
    : []
  const open = new Map(cases.filter((item) => item.state.inWorkshop).map((item) => [item.recordId, item.state]))
  // La OT de las correctivas con OT: una consulta por página, sólo de las filas que la necesitan.
  const orderIds = [...new Set(rows.filter((row) => row.kind === "C" && row.status === "vigente" && row.workOrderId).map((row) => row.workOrderId!))]
  const orders = orderIds.length
    ? new Map((await db.select({ id: mantWorkOrders.id, folio: mantWorkOrders.folio, status: mantWorkOrders.status }).from(mantWorkOrders).where(inArray(mantWorkOrders.id, orderIds))).map((order) => [order.id, order]))
    : new Map<string, { id: string; folio: string; status: string }>()

  return {
    total,
    page,
    rows: rows.map((row): RecordListRow => {
      const order = row.kind === "C" && row.status === "vigente" && row.workOrderId ? orders.get(row.workOrderId) : undefined
      const actor = { registeredBy: row.registeredById, executorUserId: row.executorUserId }
      return {
        id: row.id,
        folio: row.folio,
        kind: row.kind as MantRecordKind,
        vehicleId: row.vehicleId,
        equipment: row.equipment,
        worksiteName: row.worksiteName,
        reading: row.reading,
        unit: row.unit as MantUnit,
        workDate: row.workDate,
        signedAt: row.signedAt,
        receivedAt: row.receivedAt,
        status: row.status as MantRecordStatus,
        review: row.review as MantReview,
        intervalValue: row.intervalValue,
        executorKind: row.executorKind as MantExecutorKind,
        executorName: row.executorName,
        registeredById: row.registeredById,
        registeredByName: row.registeredByName,
        notDoneCount: row.notDoneCount,
        alerts: {
          jump: row.jump,
          outOfWorksite: row.outOfWorksite,
          manualSchedule: row.kind === "P" && (row.milestoneBasis === "salto" || (row.milestoneBasis !== "pendiente" && row.milestoneBasis !== "migrada" && row.milestoneBasis !== "por_confirmar" && row.intervalValue !== row.suggestedIntervalValue)),
          milestoneToConfirm: row.kind === "P" && row.milestoneBasis === "por_confirmar",
          duplicate: row.duplicateOf !== null,
          withoutWorkOrder: isWithoutWorkOrderAlert({ kind: row.kind, status: row.status, workOrderId: row.workOrderId, receivedAt: row.receivedAt }),
        },
        workshop: open.has(row.id) ? { daysStopped: open.get(row.id)!.daysStopped, stale: open.get(row.id)!.stale } : null,
        workOrder: order ? { folio: order.folio, inWorkshop: order.status === "en_ejecucion" } : null,
        lastObservationAnswered: row.lastObservationAnswered,
        canAct: canActOnRecord(visibility, { worksiteId: row.worksiteId, ...actor }),
        ownRecord: isOwnRecord(actor, viewer.userId),
        ownedAs: row.registeredById === viewer.userId ? "registro" : row.executorUserId === viewer.userId ? "ejecucion" : null,
      }
    }),
  }
}

export interface RecordNeighbors {
  /** Lugar del registro dentro de la lista (desde 1) y cuántos hay en ella. */
  position: number
  total: number
  previous: { id: string; folio: string | null } | null
  next: { id: string; folio: string | null } | null
}

/**
 * Anterior y siguiente de un registro dentro de una lista: la MISMA consulta
 * (`recordsWhere`, con el alcance del usuario) y el MISMO orden que `listRecords`,
 * así «Siguiente» es la fila que el usuario tenía debajo. `null` cuando el
 * registro no está en esa lista (otro filtro, otra faena, ya no coincide).
 */
export async function loadRecordNeighbors(viewer: MantViewer, query: RecordListQuery, recordId: string): Promise<RecordNeighbors | null> {
  const where = recordsWhere(viewer, query.filters)
  const order = sql.join(orderBy(query.sort, query.dir), sql`, `)
  const ranked = db
    .select({
      id: mantRecords.id,
      position: sql<number>`(row_number() over (order by ${order}))::int`.as("position"),
      total: sql<number>`(count(*) over ())::int`.as("total"),
      previousId: sql<string | null>`lag(${mantRecords.id}) over (order by ${order})`.as("previous_id"),
      previousFolio: sql<string | null>`lag(${mantRecords.folio}) over (order by ${order})`.as("previous_folio"),
      nextId: sql<string | null>`lead(${mantRecords.id}) over (order by ${order})`.as("next_id"),
      nextFolio: sql<string | null>`lead(${mantRecords.folio}) over (order by ${order})`.as("next_folio"),
    })
    .from(mantRecords)
    .innerJoin(worksites, eq(worksites.id, mantRecords.worksiteId))
    .where(where)
    .as("ranked")
  const [row] = await db.select().from(ranked).where(eq(ranked.id, recordId)).limit(1)
  if (!row) return null
  return {
    position: row.position,
    total: row.total,
    previous: row.previousId ? { id: row.previousId, folio: row.previousFolio } : null,
    next: row.nextId ? { id: row.nextId, folio: row.nextFolio } : null,
  }
}

export interface RecordWorkOrderLink {
  id: string
  folio: string
  /** Quien mira puede abrir la OT (su alcance de órdenes, el mismo de la ficha). Si no, sólo se muestra el folio. */
  canOpen: boolean
  /**
   * Cuándo entró la OT a taller. El registro de la correctiva no la copia (la OT ya lleva el estado de taller), así que la
   * ficha la toma de aquí cuando el registro no trae taller propio. `null`: la OT nunca entró a taller.
   */
  workshopEntryAt: string | null
  /** Cuándo salió la OT de taller (`null`: sigue en taller o nunca entró). */
  workshopExitAt: string | null
  /** Estado de la OT (`OtStatus`). Lo trae siempre `loadRecordWorkOrderLink`; opcional para quien arma un enlace a mano (pruebas, vistas). */
  status?: string
  /**
   * Con qué transición vuelve a taller la OT si ya salió de él (`reopen`, `reject_receipt` o `reject_conformity`); `null` si está en
   * taller o antes. Con ella, «Anular» pasa a «Anular y reabrir la OT» (MEC-COR-2): anular un registro cuya OT ya salió se rechaza.
   */
  returnTransition?: ReturnType<typeof returnToWorkshopTransition>
  /** Quien mira puede hacer esa devolución (el permiso y el alcance de SU acto). Sin devolución, `false`. */
  canReturn?: boolean
}

/**
 * La OT a la que el registro da el trabajo, para enlazarla desde el detalle y para llevarla a la corrección.
 * Con el alcance del registro (`recordVisibilitySql`): `null` si el registro no es de quien mira o no tiene OT.
 */
export async function loadRecordWorkOrderLink(viewer: MantViewer, recordId: string): Promise<RecordWorkOrderLink | null> {
  const [row] = await db
    .select({
      id: mantWorkOrders.id,
      folio: mantWorkOrders.folio,
      worksiteId: mantWorkOrders.worksiteId,
      vehicleWorksiteId: fuelVehicles.worksiteId,
      requestedByUserId: mantWorkOrders.requestedByUserId,
      assignedToUserId: mantWorkOrders.assignedToUserId,
      status: mantWorkOrders.status,
      workshopEntryAt: mantWorkOrders.workshopEntryAt,
      workshopExitAt: mantWorkOrders.workshopExitAt,
    })
    .from(mantRecords)
    .innerJoin(mantWorkOrders, eq(mantWorkOrders.id, mantRecords.workOrderId))
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantWorkOrders.vehicleId))
    .where(and(eq(mantRecords.id, recordId), recordVisibilitySql(recordVisibility(viewer))))
    .limit(1)
  if (!row) return null
  const canOpen = canSeeWorkOrder(workOrderVisibility(viewer), row)
  const returnTransition = returnToWorkshopTransition(row.status)
  const canReturn = returnTransition !== null && canActOnWorkOrder(viewer, row, returnTransition).ok
  return {
    id: row.id, folio: row.folio, canOpen, workshopEntryAt: row.workshopEntryAt ?? null, workshopExitAt: row.workshopExitAt ?? null,
    status: row.status, returnTransition, canReturn,
  }
}

/**
 * Cuántos registros hay en cada pestaña de revisión, con los demás filtros de la
 * lista aplicados (el de revisión no, porque cada conteo es el suyo). Sólo cuentan
 * los vigentes: la pestaña «Por revisar» es trabajo por hacer.
 */
export async function loadRecordReviewCounts(viewer: MantViewer, filters: RecordFilters): Promise<Record<MantReview, number>> {
  const where = and(recordsWhere(viewer, { ...filters, review: undefined }), eq(mantRecords.status, "vigente"))
  const act = recordActSql(recordVisibility(viewer))
  const rows = await db
    .select({
      review: mantRecords.review,
      // «Por revisar» cuenta lo mismo que lista su pestaña: sólo lo que quien mira puede revisar (UI-REG-7).
      total: sql<number>`(count(*) filter (where ${mantRecords.review} <> 'pendiente' or ${act}))::int`,
    })
    .from(mantRecords)
    .where(where)
    .groupBy(mantRecords.review)
  const counts: Record<MantReview, number> = { pendiente: 0, observado: 0, revisado: 0 }
  for (const row of rows) counts[row.review as MantReview] = row.total
  return counts
}

/**
 * Cuántos de «Por revisar» (con los demás filtros de la lista) los firmó o ejecutó quien mira. Están en la pestaña
 * —son trabajo pendiente de su faena— pero no los puede revisar él (UI-REG-4): la lista lo dice junto al contador,
 * para que la pestaña y el contador del menú (que no los cuenta) no parezcan no cuadrar.
 */
export async function loadOwnPendingCount(viewer: MantViewer, filters: RecordFilters): Promise<number> {
  const own = or(eq(mantRecords.registeredBy, viewer.userId), eq(mantRecords.executorUserId, viewer.userId))
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(mantRecords)
    .where(and(recordsWhere(viewer, { ...filters, review: "pendiente" }), own))
  return row?.total ?? 0
}

export interface RecordIndicators {
  total: number
  preventive: number
  corrective: number
  /** Equipos distintos con una correctiva aún en taller. */
  workshopEquipment: number
  workshopStale: number
  notDoneItems: number
  notDoneRecords: number
  /** Personas distintas que registraron. */
  registrars: number
  /** Rango de fechas de trabajo de lo contado; `null` sin registros. */
  range: { from: string; to: string } | null
}

/**
 * Indicadores de lo que muestra la lista. Excluyen los anulados (regla 13) aunque
 * la lista los muestre marcados: una cifra de gestión no cuenta lo que se anuló.
 */
export async function loadRecordIndicators(viewer: MantViewer, filters: RecordFilters): Promise<RecordIndicators> {
  const where = and(recordsWhere(viewer, filters), eq(mantRecords.status, "vigente"))
  const [[summary], [notDone], cases] = await Promise.all([
    db.select({
      total: sql<number>`count(*)::int`,
      preventive: sql<number>`(count(*) filter (where ${mantRecords.kind} = 'P'))::int`,
      corrective: sql<number>`(count(*) filter (where ${mantRecords.kind} = 'C'))::int`,
      registrars: sql<number>`count(distinct ${mantRecords.registeredBy})::int`,
      from: sql<string | null>`min(${mantRecords.workDate})`,
      to: sql<string | null>`max(${mantRecords.workDate})`,
    }).from(mantRecords).where(where),
    db.select({
      items: sql<number>`count(*)::int`,
      records: sql<number>`count(distinct ${mantRecordItems.recordId})::int`,
    }).from(mantRecordItems).innerJoin(mantRecords, eq(mantRecords.id, mantRecordItems.recordId))
      .where(and(eq(mantRecordItems.value, "NR"), where)),
    loadWorkshopCases(and(where, eq(mantRecords.kind, "C"))),
  ])
  const open = cases.filter((item) => item.state.inWorkshop)
  return {
    total: summary?.total ?? 0,
    preventive: summary?.preventive ?? 0,
    corrective: summary?.corrective ?? 0,
    workshopEquipment: new Set(open.map((item) => item.vehicleId)).size,
    workshopStale: new Set(open.filter((item) => item.state.stale).map((item) => item.vehicleId)).size,
    notDoneItems: notDone?.items ?? 0,
    notDoneRecords: notDone?.records ?? 0,
    registrars: summary?.registrars ?? 0,
    range: summary?.from && summary.to ? { from: summary.from, to: summary.to } : null,
  }
}

export interface RecordFilterOptions {
  worksites: Array<{ id: string; name: string }>
  executors: Array<{ value: string; label: string }>
  registrars: Array<{ value: string; label: string }>
}

/**
 * Opciones de los selectores, sacadas de lo que el usuario puede ver: un
 * supervisor no se entera por el desplegable de qué otras faenas ni qué otros
 * mecánicos existen.
 */
export async function loadRecordFilterOptions(viewer: MantViewer): Promise<RecordFilterOptions> {
  const visibility = recordVisibility(viewer)
  const visible = recordVisibilitySql(visibility)
  const worksiteIds = visibility.kind === "all" ? [] : visibility.worksiteIds
  const hasVisibleRecords = sql`${worksites.id} in (select ${mantRecords.worksiteId} from ${mantRecords} where ${visible})`
  const [worksiteRows, executorRows, registrarRows] = await Promise.all([
    // Faenas activas, como el filtro de OT y el selector del Panel. Una desactivada (unificada) se ofrece sólo
    // si tiene registros que el usuario ve, rotulada «(inactiva)»: esos registros siguen en la lista y hay que
    // poder filtrarlos, sin confundirla con la faena vigente de nombre parecido.
    db.select({
      id: worksites.id,
      name: sql<string>`case when ${worksites.isActive} then ${worksites.name} else ${worksites.name} || ' (inactiva)' end`,
    })
      .from(worksites)
      .where(and(
        or(eq(worksites.isActive, true), hasVisibleRecords),
        visibility.kind === "all"
          ? undefined
          : or(worksiteIds.length ? inArray(worksites.id, worksiteIds) : sql`false`, hasVisibleRecords),
      ))
      .orderBy(desc(worksites.isActive), asc(worksites.name)),
    db.selectDistinct({
      userId: mantRecords.executorUserId,
      workshopId: mantRecords.executorWorkshopId,
      name: mantRecords.executorName,
    }).from(mantRecords).where(visible),
    db.selectDistinct({ id: users.id, name: users.name })
      .from(mantRecords).innerJoin(users, eq(users.id, mantRecords.registeredBy)).where(visible),
  ])

  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "es")
  const executors = new Map<string, string>()
  for (const row of executorRows) {
    if (row.userId) executors.set(`u:${row.userId}`, row.name)
    else if (row.workshopId) executors.set(`w:${row.workshopId}`, `${row.name} (taller externo)`)
  }
  return {
    worksites: worksiteRows,
    executors: [...executors].map(([value, label]) => ({ value, label })).sort(byLabel),
    registrars: registrarRows.map((row) => ({ value: row.id, label: row.name })).sort(byLabel),
  }
}
