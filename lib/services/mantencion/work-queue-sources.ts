import { inArray, or, sql, type SQL } from "drizzle-orm"
import type { Session } from "next-auth"
import { mantPartsNoteItems, mantPartsNotes, mantRecords, mantWorkOrders, fuelVehicles, worksites } from "@/db/schema"
import { isGlobalRole, withDepots } from "@/lib/auth/scope"
import {
  ADMIN_ROLE, QUEUE_OWNER_RULES, ownsAnyWorksite, resolveOwnedWorksites,
  type OwnedResolution, type OwnedWorksites, type QueueDirection, type QueueHolder,
} from "@/lib/mantencion/queue-owners"
import { NOTE_STATUS_TEXT } from "@/lib/mantencion/parts-note-status"
import { NOTE_FOLLOW_UP_DAYS } from "@/lib/mantencion/parts-notes-age"
import { OT_STATUS_LABELS } from "@/lib/mantencion/work-order-states"
import { todayInChile } from "@/lib/utils"
import { canActOnQueueSource, type WorkQueueSource } from "@/lib/services/work-queue-eligibility"
import { equipmentCurrentlyInWorksites } from "./access"
import { loadQueueHolders } from "./queue-holders"
import { statusSinceSql } from "./parts-notes/history"
import { noteAgeDaysSql } from "./parts-notes/list-filters"
import { vehicleNowInWorksitesSql } from "./work-orders/access"
import { partsPendingExistsSql } from "./work-orders/parts-requests"
import { lastObservationAnsweredSql } from "./records-query"

/**
 * Mantención en «Mis pendientes» y en los avisos del menú (brief
 * `docs/mantencion/brief-mis-pendientes.md` §3.2). Nueve tipos de fila en siete
 * fuentes, dentro de la misma unión de la cola (`operational-work-queue.ts`):
 *
 * | # | Fuente (`source_type` / `action_key`)   | Le toca a                                   |
 * |---|-----------------------------------------|---------------------------------------------|
 * | 1 | `mant_work_order` / `assign`            | quien gestiona OT (`mant:ot:manage`)        |
 * | 2 | `mant_work_order` / `receive`           | quien recibe el equipo (`mant:ot:receive`)  |
 * | 3 | `mant_work_order` / `conform`           | quien da la conformidad (`mant:ot:conform`) |
 * | 4 | `mant_work_order` / `start`             | el mecánico asignado                        |
 * | 5 | `mant_work_order` / `work`              | el mecánico asignado                        |
 * | 6 | `mant_parts_note` / `resolve`           | quien resuelve notas (`mant:np:manage`)     |
 * | 7 | `mant_records`    / `review` (por faena)| quien revisa registros (`mant:records:review`) |
 * | 8 | `mant_parts_note` / `approve`           | quien aprueba notas (`mant:np:approve`), sólo `enviada` |
 * | 9 | `mant_parts_note` / `follow_up`         | quien resuelve notas, con el equipo detenido (D29, MEC-NP-2) |
 *
 * Cada fuente nace con el permiso de su ACCIÓN y sólo con ése (`canActOnQueueSource`).
 * Además las de reparto compartido (1, 2, 3, 6 y 7) se le ofrecen al nivel más cercano a
 * la faena (`lib/mantencion/queue-owners.ts`): así la misma nota no llega a tres personas
 * ni el jefe ve los 93 registros de las faenas que ya tienen supervisor.
 *
 * Regla de la propiedad que prueba la suite PGlite: toda fila entregada a una sesión es
 * una acción que el servicio acepta (`canActOnWorkOrder`, `canManageNote`,
 * `canActOnRecord`). Por eso cada predicado repite el alcance del servicio.
 */

export type MantencionQueueBranch = { module: "mantencion"; query: SQL }

export type OwnerKey = "assign" | "receive" | "conform" | "review" | "notes" | "approval" | "void"

interface OwnerSource {
  source: WorkQueueSource
  permission: string
  direction: QueueDirection
  /**
   * Por qué le llegó a quien mira cuando es el respaldo del nivel más cercano. Es lo que lee
   * el jefe para entender que ve registros de Cholguán. `null`: la fila no lo explica
   * (asignar y dar la conformidad).
   */
  fallbackNotice: string | null
}

/** Lo que se muestra cuando el administrador recibe una fila: nadie más puede resolverla. */
export const LAST_RESORT_NOTICE = "Nadie más puede resolverlo en esta faena"

const OWNER_SOURCES: Record<OwnerKey, OwnerSource> = {
  assign: { ...QUEUE_OWNER_RULES.assign, source: "mant_ot_assign", fallbackNotice: null },
  receive: { ...QUEUE_OWNER_RULES.receive, source: "mant_ot_receive", fallbackNotice: "Sin administrador de contrato en la faena" },
  conform: { ...QUEUE_OWNER_RULES.conform, source: "mant_ot_conform", fallbackNotice: null },
  review: { ...QUEUE_OWNER_RULES.review, source: "mant_review", fallbackNotice: "Sin supervisor en la faena" },
  notes: { ...QUEUE_OWNER_RULES.notes, source: "mant_np", fallbackNotice: "Sin administrador de contrato en la faena" },
  approval: { ...QUEUE_OWNER_RULES.approval, source: "mant_np_approve", fallbackNotice: "Sin administrador de contrato en la faena" },
  // «Corrección pedida» de un registro (`operational-work-queue-correcciones.ts`): le toca a quien anula en la faena.
  void: { ...QUEUE_OWNER_RULES.void, source: "mant_correction_record", fallbackNotice: "Sin quien anule registros en la faena" },
}
const OWNER_KEYS = Object.keys(OWNER_SOURCES) as OwnerKey[]

/** De cada reparto compartido: qué faenas son de quien mira. `null`: la sesión no tiene esa fuente. */
export type MantencionQueueOwnership = Record<OwnerKey, OwnedResolution | null>

export const EMPTY_OWNERSHIP: MantencionQueueOwnership = { assign: null, receive: null, conform: null, review: null, notes: null, approval: null, void: null }

const has = (permissions: readonly string[], permission: string) => permissions.includes(permission)

/** ¿La sesión puede ofrecerse la fuente? Su permiso de acción y, para registros, ver los de la faena. */
function mayOwn(permissions: readonly string[], key: OwnerKey): boolean {
  if (!canActOnQueueSource(permissions, OWNER_SOURCES[key].source)) return false
  // `markRecordsReviewed` y `voidRecord` actúan sobre `canActOnRecord(recordVisibility(viewer))`: sin ver los registros de
  // la faena, el servicio responde «no encontrado». Ofrecer la fila sería prometer lo que se rechaza.
  if (key === "review" || key === "void") return has(permissions, "mant:records:view_all") || has(permissions, "mant:records:view_worksite")
  return true
}

/** ¿La sesión tiene «sus OT» (4 y 5)? No dependen de ninguna faena. */
export function hasMyWorkOrderSources(session: Session): boolean {
  return canActOnQueueSource(session.user.permissions ?? [], "mant_ot_execute")
}

/**
 * Resuelve, con UNA lectura de titulares, de quién es cada faena para esta sesión. Sin ninguno de los
 * cinco permisos de reparto no toca la base de datos.
 */
export async function loadMantencionQueueOwnership(session: Session): Promise<MantencionQueueOwnership> {
  const permissions = session.user.permissions ?? []
  const keys = OWNER_KEYS.filter((key) => mayOwn(permissions, key))
  if (keys.length === 0) return EMPTY_OWNERSHIP

  const holders = await loadQueueHolders(keys.map((key) => OWNER_SOURCES[key].permission))
  return resolveOwnership(session, keys, holders)
}

/** Parte pura de `loadMantencionQueueOwnership`: sin base de datos, para probarla sola. */
export function resolveOwnership(
  session: Session,
  keys: readonly OwnerKey[],
  holders: ReadonlyMap<string, readonly QueueHolder[]>,
): MantencionQueueOwnership {
  const result: MantencionQueueOwnership = { ...EMPTY_OWNERSHIP }
  const userId = session.user.id
  for (const key of keys) {
    const { permission, direction } = OWNER_SOURCES[key]
    const list = holders.get(permission) ?? []
    const self = list.find((holder) => holder.userId === userId)
    // Si la lectura no lo trae (sesión desfasada), manda el nombre del rol: sólo el administrador es «sin responsable».
    const adminOnly = self ? !self.responsible : (session.user.roles ?? []).includes(ADMIN_ROLE)
    result[key] = resolveOwnedWorksites({
      viewer: { userId, isGlobal: isGlobalRole(session), worksiteIds: withDepots(session).user.worksiteIds ?? [], adminOnly },
      holders: list,
      direction,
    })
  }
  return result
}

// ── Predicados de faena ────────────────────────────────────────────────────

/** `inIds` arma «la faena está entre éstas» para cada fuente; aquí se resuelven `all`, `only` y `except`. */
export function coverageSql(worksiteScope: OwnedWorksites, inIds: (ids: string[]) => SQL): SQL {
  switch (worksiteScope.kind) {
    case "none": return sql`false`
    case "all": return sql`true`
    case "only": return worksiteScope.worksiteIds.length > 0 ? inIds(worksiteScope.worksiteIds) : sql`false`
    case "except": return worksiteScope.worksiteIds.length > 0 ? sql`NOT (${inIds(worksiteScope.worksiteIds)})` : sql`true`
  }
}

/** Lo que dice la fila cuando llegó por escalamiento; `null` si le toca por ser el nivel más cercano. */
export function noticeOf(key: OwnerKey, resolution: OwnedResolution): string | null {
  if (resolution.tier === "last_resort") return LAST_RESORT_NOTICE
  if (resolution.tier === "fallback") return OWNER_SOURCES[key].fallbackNotice
  return null
}

/** Subtítulo: lo propio de la fila y, si hay, por qué le llegó a esta persona. */
export function subtitleSql(base: SQL | null, notice: string | null): SQL {
  if (base && notice) return sql`CONCAT_WS(' · ', ${base}, ${notice}::text)`
  if (base) return base
  return notice ? sql`${notice}::text` : sql`''::text`
}

/** «Reparación», «Mantención» o «Reparación y mantención» (las casillas del talonario). */
const kindLabelSql = sql`CASE
  WHEN ${mantWorkOrders.repair} AND ${mantWorkOrders.maintenance} THEN 'Reparación y mantención'
  WHEN ${mantWorkOrders.repair} THEN 'Reparación'
  ELSE 'Mantención' END`

/** Código del equipo tal como se firmó la OT: el texto de las filas y lo que busca la cola. */
const equipmentCodeSql = sql`COALESCE(NULLIF(${mantWorkOrders.equipmentSnapshot}->>'code', ''), NULLIF(${mantWorkOrders.equipmentSnapshot}->>'plate', ''), 'equipo')`

export const label = (value: string): SQL => sql`${value}::text`
const otHref = sql`CONCAT('/mantencion/ot/', ${mantWorkOrders.id})`

// ── Las fuentes ────────────────────────────────────────────────────────────

/** Las 19 columnas de la proyección de la cola, en su orden. Cada fuente sólo pone lo que cambia. */
export function projection(columns: {
  sourceType: string
  sourceId: SQL
  actionKey: string
  code: SQL
  title: SQL
  subtitle: SQL
  worksiteId: SQL
  worksiteName: SQL
  status: SQL
  statusLabel: SQL
  priority: SQL
  blocked: SQL
  createdAt: SQL
  sourceDueAt: SQL
  href: SQL
  ctaLabel: string
}): SQL {
  return sql`
    SELECT ${label(columns.sourceType)} AS source_type, ${columns.sourceId} AS source_id, ${label(columns.actionKey)} AS action_key,
      'mantencion'::text AS module, ${columns.code} AS code, ${columns.title} AS title, ${columns.subtitle} AS subtitle,
      ${columns.worksiteId} AS worksite_id, ${columns.worksiteName} AS worksite_name,
      ${columns.status} AS status, ${columns.statusLabel} AS status_label, ${columns.priority} AS priority, ${columns.blocked} AS blocked,
      ${columns.createdAt} AS created_at, ${columns.sourceDueAt} AS source_due_at,
      NULL::text AS native_assignee_user_id, NULL::text AS native_assignee_name,
      ${columns.href} AS href, ${label(columns.ctaLabel)} AS cta_label`
}

export const NORMAL = sql`'normal'::text`
/** La falla deja el equipo detenido: la OT va antes que las demás (2026-12-31). */
const stoppedSql = sql`${mantWorkOrders.canKeepWorking} IS FALSE`
const HIGH_IF_STOPPED = sql`CASE WHEN ${stoppedSql} THEN 'high'::text ELSE 'normal'::text END`
/** Subtítulo de la OT cuando la falla deja el equipo detenido: lo antepone al tipo. */
const stoppedKindSql = sql`CASE WHEN ${stoppedSql} THEN CONCAT('Equipo detenido · ', ${kindLabelSql}) ELSE ${kindLabelSql} END`
export const NO_DATE = sql`NULL::text`
export const NOT_BLOCKED = sql`false`

/** 1. OT por asignar: `solicitada`. La faena es la de imputación o aquella donde hoy está el equipo; si la falla detiene el equipo, sube a `high`. */
function assignBranch(resolution: OwnedResolution): SQL {
  const owned = coverageSql(resolution.worksites, (ids) => or(inArray(mantWorkOrders.worksiteId, ids), vehicleNowInWorksitesSql(ids))!)
  return sql`${projection({
    sourceType: "mant_work_order", sourceId: sql`${mantWorkOrders.id}`, actionKey: "assign", code: sql`${mantWorkOrders.folio}`,
    title: sql`CONCAT('Asignar mecánico a ', ${equipmentCodeSql})`,
    subtitle: subtitleSql(stoppedKindSql, noticeOf("assign", resolution)),
    worksiteId: sql`${mantWorkOrders.worksiteId}`, worksiteName: sql`${worksites.name}`,
    status: sql`${mantWorkOrders.status}`, statusLabel: label(OT_STATUS_LABELS.solicitada),
    priority: HIGH_IF_STOPPED, blocked: NOT_BLOCKED, createdAt: sql`${mantWorkOrders.createdAt}::text`, sourceDueAt: NO_DATE,
    href: otHref, ctaLabel: "Asignar mecánico",
  })}
    FROM ${mantWorkOrders}
    INNER JOIN ${worksites} ON ${worksites.id} = ${mantWorkOrders.worksiteId}
    WHERE ${mantWorkOrders.status} = 'solicitada' AND ${owned}`
}

/**
 * 2 y 3. Recepción y conformidad: la OT sigue al equipo, así que la faena es la ACTUAL del equipo
 * (`fuel_vehicles.worksite_id`), como `WORKSITE_SCOPED` en `canActOnWorkOrder`. Una OT imputada a
 * una faena con el equipo ya trasladado a otra va al destino.
 */
function atEquipmentBranch(
  key: "receive" | "conform",
  resolution: OwnedResolution,
  spec: { status: "trabajo_terminado" | "recepcionada"; actionKey: string; title: SQL; ctaLabel: string; since: SQL },
): SQL {
  const owned = coverageSql(resolution.worksites, (ids) => inArray(fuelVehicles.worksiteId, ids))
  return sql`${projection({
    sourceType: "mant_work_order", sourceId: sql`${mantWorkOrders.id}`, actionKey: spec.actionKey, code: sql`${mantWorkOrders.folio}`,
    title: spec.title,
    subtitle: subtitleSql(kindLabelSql, noticeOf(key, resolution)),
    worksiteId: sql`${fuelVehicles.worksiteId}`, worksiteName: sql`${worksites.name}`,
    status: sql`${mantWorkOrders.status}`, statusLabel: label(OT_STATUS_LABELS[spec.status]),
    priority: NORMAL, blocked: NOT_BLOCKED, createdAt: sql`COALESCE(${spec.since}, ${mantWorkOrders.createdAt})::text`, sourceDueAt: NO_DATE,
    href: otHref, ctaLabel: spec.ctaLabel,
  })}
    FROM ${mantWorkOrders}
    INNER JOIN ${fuelVehicles} ON ${fuelVehicles.id} = ${mantWorkOrders.vehicleId}
    INNER JOIN ${worksites} ON ${worksites.id} = ${fuelVehicles.worksiteId}
    WHERE ${mantWorkOrders.status} = ${spec.status} AND ${owned}`
}

/** 4. Mi OT por ingresar: `asignada` a mí. Sin faena: el mecánico ejecuta OT de cualquier faena; si la falla detiene el equipo, sube a `high`. */
function myStartBranch(userId: string): SQL {
  return sql`${projection({
    sourceType: "mant_work_order", sourceId: sql`${mantWorkOrders.id}`, actionKey: "start", code: sql`${mantWorkOrders.folio}`,
    title: sql`CONCAT('Ingresar ', ${equipmentCodeSql}, ' a taller')`,
    subtitle: subtitleSql(stoppedKindSql, null),
    worksiteId: sql`${mantWorkOrders.worksiteId}`, worksiteName: sql`${worksites.name}`,
    status: sql`${mantWorkOrders.status}`, statusLabel: label(OT_STATUS_LABELS.asignada),
    priority: HIGH_IF_STOPPED, blocked: NOT_BLOCKED, createdAt: sql`COALESCE(${mantWorkOrders.assignedAt}, ${mantWorkOrders.createdAt})::text`, sourceDueAt: NO_DATE,
    href: otHref, ctaLabel: "Ingresar a taller",
  })}
    FROM ${mantWorkOrders}
    INNER JOIN ${worksites} ON ${worksites.id} = ${mantWorkOrders.worksiteId}
    WHERE ${mantWorkOrders.status} = 'asignada' AND ${mantWorkOrders.assignedToUserId} = ${userId}`
}

/**
 * 5. Mi OT en taller: `en_ejecucion` a mí. Vence en la entrega estimada (obligatoria desde que entra a taller).
 * Devuelta por la recepción o por la conformidad sube a `high`, y también cuando la falla deja el equipo detenido;
 * con repuestos pedidos que no llegan está bloqueada.
 * El estado cambia de valor y de rótulo juntos, para que el filtro de estados no repita un mismo valor con dos textos.
 */
function myWorkBranch(userId: string, canRegisterWork: boolean): SQL {
  const rejected = sql`${mantWorkOrders.rejectionCount} > 0`
  const waiting = partsPendingExistsSql(mantWorkOrders.id)
  return sql`${projection({
    sourceType: "mant_work_order", sourceId: sql`${mantWorkOrders.id}`, actionKey: "work", code: sql`${mantWorkOrders.folio}`,
    title: sql`CONCAT('Trabajar en ', ${equipmentCodeSql})`,
    subtitle: subtitleSql(stoppedKindSql, null),
    worksiteId: sql`${mantWorkOrders.worksiteId}`, worksiteName: sql`${worksites.name}`,
    status: sql`CASE WHEN ${rejected} THEN 'devuelta_a_taller' WHEN ${waiting} THEN 'esperando_repuestos' ELSE ${mantWorkOrders.status} END`,
    statusLabel: sql`CASE WHEN ${rejected} THEN 'Devuelta a taller' WHEN ${waiting} THEN 'Esperando repuestos' ELSE ${label(OT_STATUS_LABELS.en_ejecucion)} END`,
    priority: sql`CASE WHEN ${rejected} OR ${stoppedSql} THEN 'high'::text ELSE 'normal'::text END`,
    blocked: waiting,
    createdAt: sql`COALESCE(${mantWorkOrders.startedAt}, ${mantWorkOrders.createdAt})::text`,
    sourceDueAt: sql`LEFT(${mantWorkOrders.estimatedDeliveryDate}, 10)`,
    // «Registrar trabajo» firma la correctiva desde la ficha y pide `mant:app:use` (`canRegisterWorkOrderRecord`): quien no la
    // tiene aún puede terminar la OT, pero la fila no le promete el registro.
    href: otHref, ctaLabel: canRegisterWork ? "Registrar trabajo" : "Abrir orden",
  })}
    FROM ${mantWorkOrders}
    INNER JOIN ${worksites} ON ${worksites.id} = ${mantWorkOrders.worksiteId}
    WHERE ${mantWorkOrders.status} = 'en_ejecucion' AND ${mantWorkOrders.assignedToUserId} = ${userId}`
}

/** Cómo nombra la cola a la OT de una nota: el folio ya trae «OT-» (`otLabel` en TypeScript), y sin OT, «sin OT». */
function workOrderLabelSql(): SQL {
  return sql`CASE WHEN ${mantWorkOrders.folio} IS NULL THEN 'sin OT' WHEN ${mantWorkOrders.folio} ILIKE 'OT-%' THEN ${mantWorkOrders.folio} ELSE CONCAT('OT ', ${mantWorkOrders.folio}) END`
}

/**
 * 6. Nota de pedido por resolver: no anulada y con al menos una línea `pendiente`: la misma regla que la pestaña «Por resolver» de la bandeja (`TAB_CONDITIONS`). La faena
 * es la de la nota o aquella donde hoy está el equipo (`noteVisibilitySql`).
 */
function notesBranch(resolution: OwnedResolution): SQL {
  const owned = coverageSql(resolution.worksites, (ids) => or(inArray(mantPartsNotes.worksiteId, ids), equipmentCurrentlyInWorksites(mantPartsNotes.vehicleId, ids))!)
  const notice = noticeOf("notes", resolution)
  return sql`${projection({
    sourceType: "mant_parts_note", sourceId: sql`${mantPartsNotes.id}`, actionKey: "resolve", code: sql`${mantPartsNotes.code}`,
    // Sin OT no hay equipo de OT: la nota se nombra por su faena (ADR 0001, 2026-11-27).
    title: sql`CASE WHEN ${mantPartsNotes.workOrderId} IS NULL THEN CONCAT('Resolver repuestos · ', ${worksites.name}) ELSE CONCAT('Resolver repuestos de ', ${equipmentCodeSql}) END`,
    subtitle: sql`CONCAT_WS(' · ', ${workOrderLabelSql()}, CONCAT(note_lines.pending_count, ' por resolver'),
      CASE WHEN ${mantPartsNotes.equipmentStopped} THEN 'equipo detenido' END${notice ? sql`, ${notice}::text` : sql``})`,
    worksiteId: sql`${mantPartsNotes.worksiteId}`, worksiteName: sql`${worksites.name}`,
    status: sql`${mantPartsNotes.status}`,
    // Toda nota con una línea pendiente está en la pestaña «Por resolver» de la bandeja (NP4-2), aunque su estado sea `en_gestion`.
    statusLabel: sql`'Por resolver'`,
    priority: sql`CASE WHEN ${mantPartsNotes.equipmentStopped} THEN 'high'::text ELSE 'normal'::text END`,
    blocked: NOT_BLOCKED, createdAt: sql`${mantPartsNotes.createdAt}::text`, sourceDueAt: NO_DATE,
    href: sql`CONCAT('/mantencion/notas-pedido/', ${mantPartsNotes.id})`, ctaLabel: "Resolver nota",
  })}
    FROM ${mantPartsNotes}
    LEFT JOIN ${mantWorkOrders} ON ${mantWorkOrders.id} = ${mantPartsNotes.workOrderId}
    INNER JOIN ${worksites} ON ${worksites.id} = ${mantPartsNotes.worksiteId}
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS pending_count FROM ${mantPartsNoteItems}
      WHERE ${mantPartsNoteItems.noteId} = ${mantPartsNotes.id} AND ${mantPartsNoteItems.resolution} = 'pendiente'
    ) AS note_lines
    WHERE ${mantPartsNotes.status} NOT IN ('cerrada', 'rechazada', 'anulada') AND note_lines.pending_count > 0 AND ${owned}`
}

/**
 * 9. Seguimiento de una nota con el equipo detenido (D29, M13): al pasar a compra la nota sale de la fuente 6 (ya no tiene líneas
 * por resolver) y, si se atrasa, nadie volvía a verla. Vuelve como SEGUIMIENTO —no como acción pendiente de resolver— cuando el
 * equipo sigue detenido y la nota lleva `NOTE_FOLLOW_UP_DAYS` días civiles (Chile) en «En compra» o «Llegó una parte»: lo que
 * Compras o el proveedor no entregó. Le toca a quien resuelve notas (mismo reparto y alcance que la fuente 6): lo que puede hacer
 * es abrir la nota, ver la compra y llamar a Compras. Sale sola cuando la nota cambia de estado (llega todo, se anula…).
 * El subtítulo termina con cuándo llega («Llega el 18-12-2026» o «Sin fecha de llegada todavía», M13): esa fecha sale de las OC vivas y
 * no cabe en la unión SQL, así que se agrega a las filas de la página (`withNoteDelivery`, `work-queue-delivery.ts`).
 */
function notesFollowUpBranch(resolution: OwnedResolution): SQL {
  const owned = coverageSql(resolution.worksites, (ids) => or(inArray(mantPartsNotes.worksiteId, ids), equipmentCurrentlyInWorksites(mantPartsNotes.vehicleId, ids))!)
  const notice = noticeOf("notes", resolution)
  const age = noteAgeDaysSql(todayInChile())
  const statusLabel = sql`CASE ${mantPartsNotes.status} WHEN 'recibida_parcial' THEN ${NOTE_STATUS_TEXT.recibida_parcial}::text ELSE ${NOTE_STATUS_TEXT.en_compra}::text END`
  return sql`${projection({
    sourceType: "mant_parts_note", sourceId: sql`${mantPartsNotes.id}`, actionKey: "follow_up", code: sql`${mantPartsNotes.code}`,
    title: sql`CASE WHEN ${mantPartsNotes.workOrderId} IS NULL THEN CONCAT('Seguimiento de repuestos · ', ${worksites.name}) ELSE CONCAT('Seguimiento de repuestos de ', ${equipmentCodeSql}) END`,
    subtitle: sql`CONCAT_WS(' · ', ${workOrderLabelSql()},
      'equipo detenido', CONCAT(${statusLabel}, ' desde hace ', ${age}, ' días')${notice ? sql`, ${notice}::text` : sql``})`,
    worksiteId: sql`${mantPartsNotes.worksiteId}`, worksiteName: sql`${worksites.name}`,
    status: sql`${mantPartsNotes.status}`, statusLabel,
    // El equipo está detenido por definición: la fila va arriba, como las notas por resolver con equipo detenido.
    priority: sql`'high'::text`,
    blocked: NOT_BLOCKED, createdAt: sql`${statusSinceSql}::text`, sourceDueAt: NO_DATE,
    href: sql`CONCAT('/mantencion/notas-pedido/', ${mantPartsNotes.id})`, ctaLabel: "Dar seguimiento",
  })}
    FROM ${mantPartsNotes}
    LEFT JOIN ${mantWorkOrders} ON ${mantWorkOrders.id} = ${mantPartsNotes.workOrderId}
    INNER JOIN ${worksites} ON ${worksites.id} = ${mantPartsNotes.worksiteId}
    WHERE ${mantPartsNotes.equipmentStopped} AND ${mantPartsNotes.status} IN ('en_compra', 'recibida_parcial')
      AND ${age} >= ${NOTE_FOLLOW_UP_DAYS} AND ${owned}`
}

/**
 * 8. Nota de pedido por aprobar (NP-1, F11): sólo `enviada`, que nadie aceptó todavía. Aceptar es aprobar la compra
 * (`mant:np:approve`), un paso distinto de resolver las líneas, así que le toca al aprobador y no a quien resuelve.
 * Si la misma persona ya recibe la nota por la fuente 6 (el administrador tiene los dos permisos), no se repite.
 */
function approveBranch(resolution: OwnedResolution, notesResolution: OwnedResolution | null): SQL {
  const faena = (ids: string[]) => or(inArray(mantPartsNotes.worksiteId, ids), equipmentCurrentlyInWorksites(mantPartsNotes.vehicleId, ids))!
  const owned = coverageSql(resolution.worksites, faena)
  const alreadyResolver = notesResolution ? coverageSql(notesResolution.worksites, faena) : sql`false`
  const notice = noticeOf("approval", resolution)
  return sql`${projection({
    sourceType: "mant_parts_note", sourceId: sql`${mantPartsNotes.id}`, actionKey: "approve", code: sql`${mantPartsNotes.code}`,
    title: sql`CASE WHEN ${mantPartsNotes.workOrderId} IS NULL THEN CONCAT('Aprobar nota de pedido · ', ${worksites.name}) ELSE CONCAT('Aprobar nota de pedido de ', ${equipmentCodeSql}) END`,
    subtitle: sql`CONCAT_WS(' · ', ${workOrderLabelSql()}, CONCAT(note_lines.line_count, CASE WHEN note_lines.line_count = 1 THEN ' línea' ELSE ' líneas' END),
      CASE WHEN ${mantPartsNotes.equipmentStopped} THEN 'equipo detenido' END${notice ? sql`, ${notice}::text` : sql``})`,
    worksiteId: sql`${mantPartsNotes.worksiteId}`, worksiteName: sql`${worksites.name}`,
    status: sql`${mantPartsNotes.status}`, statusLabel: sql`'Por aprobar'`,
    priority: sql`CASE WHEN ${mantPartsNotes.equipmentStopped} THEN 'high'::text ELSE 'normal'::text END`,
    blocked: NOT_BLOCKED, createdAt: sql`${mantPartsNotes.createdAt}::text`, sourceDueAt: NO_DATE,
    href: sql`CONCAT('/mantencion/notas-pedido/', ${mantPartsNotes.id})`, ctaLabel: "Aprobar nota",
  })}
    FROM ${mantPartsNotes}
    LEFT JOIN ${mantWorkOrders} ON ${mantWorkOrders.id} = ${mantPartsNotes.workOrderId}
    INNER JOIN ${worksites} ON ${worksites.id} = ${mantPartsNotes.worksiteId}
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS line_count FROM ${mantPartsNoteItems} WHERE ${mantPartsNoteItems.noteId} = ${mantPartsNotes.id}
    ) AS note_lines
    WHERE ${mantPartsNotes.status} = 'enviada' AND note_lines.line_count > 0 AND ${owned} AND NOT (${alreadyResolver})`
}

/** Registro «observado» cuyo mecánico ya contestó: vuelve a quien revisa (MEC-AV-2). */
const answeredObservation = (): SQL => sql`${mantRecords.review} = 'observado' AND ${lastObservationAnsweredSql()}`

/**
 * Los registros que esta sesión debe revisar, POR REGISTRO: vigentes, de una faena suya y no firmados ni ejecutados por
 * ella (la regla de `markRecordReviewed`: nadie revisa lo propio), que están pendientes O son observados con la respuesta
 * del mecánico (un observado sin respuesta espera al mecánico, no a quien revisa). Es la única definición: la fila
 * agregada de la cola y el aviso del menú (que cuenta registros, no filas) salen de aquí.
 */
export function reviewableRecordsWhere(userId: string, resolution: OwnedResolution): SQL {
  const owned = coverageSql(resolution.worksites, (ids) => inArray(mantRecords.worksiteId, ids))
  return sql`${mantRecords.status} = 'vigente' AND (${mantRecords.review} = 'pendiente' OR (${answeredObservation()})) AND ${owned}
    AND ${mantRecords.registeredBy} <> ${userId}
    AND (${mantRecords.executorUserId} IS NULL OR ${mantRecords.executorUserId} <> ${userId})`
}

/**
 * Antigüedad del registro pendiente más viejo de la faena que pasa a «alta» y a «crítica». Son los mismos tramos
 * del atraso de «Mis pendientes» (`overdueTone` en `work-queue-workbench.tsx`: más de 7 y más de 30 días).
 */
export const RECORD_REVIEW_HIGH_AFTER_DAYS = 7
export const RECORD_REVIEW_CRITICAL_AFTER_DAYS = 30

/** 7. Registros por revisar: UNA fila por faena (la revisión real es en lote) con el conteo en el título. */
function recordsBranch(userId: string, resolution: OwnedResolution): SQL {
  const oldest = sql`MIN(${mantRecords.receivedAt})`
  return sql`${projection({
    sourceType: "mant_records", sourceId: sql`${mantRecords.worksiteId}`, actionKey: "review", code: sql`NULL::text`,
    title: sql`CONCAT('Revisar ', COUNT(*), CASE WHEN COUNT(*) = 1 THEN ' registro' ELSE ' registros' END, ' de mantención')`,
    // Los observados que el mecánico ya contestó cuentan en el título; el subtítulo los distingue de los pendientes.
    subtitle: sql`COALESCE(${subtitleSql(sql`CASE WHEN COUNT(*) FILTER (WHERE ${mantRecords.review} = 'observado') > 0
      THEN CONCAT(COUNT(*) FILTER (WHERE ${mantRecords.review} = 'observado'), CASE WHEN COUNT(*) FILTER (WHERE ${mantRecords.review} = 'observado') = 1 THEN ' observado con respuesta' ELSE ' observados con respuesta' END) END`, noticeOf("review", resolution))}, ''::text)`,
    worksiteId: sql`${mantRecords.worksiteId}`, worksiteName: sql`${worksites.name}`,
    status: sql`'por_revisar'::text`, statusLabel: label("Por revisar"),
    // La prioridad la marca el pendiente más viejo: una faena con un registro de hace un mes no puede verse «normal».
    priority: sql`CASE
      WHEN ${oldest} < now() - make_interval(days => ${RECORD_REVIEW_CRITICAL_AFTER_DAYS}::int) THEN 'critical'::text
      WHEN ${oldest} < now() - make_interval(days => ${RECORD_REVIEW_HIGH_AFTER_DAYS}::int) THEN 'high'::text
      ELSE 'normal'::text END`,
    blocked: NOT_BLOCKED, createdAt: sql`${oldest}::text`, sourceDueAt: NO_DATE,
    // Una sola lista no junta pendientes y observados: si sólo quedan observados con respuesta, la fila lleva a «Observados».
    href: sql`CONCAT('/mantencion/registros?revision=', CASE WHEN COUNT(*) FILTER (WHERE ${mantRecords.review} = 'pendiente') = 0 THEN 'observado' ELSE 'pendiente' END, '&estado=vigente&faena=', ${mantRecords.worksiteId})`, ctaLabel: "Revisar registros",
  })}
    FROM ${mantRecords}
    INNER JOIN ${worksites} ON ${worksites.id} = ${mantRecords.worksiteId}
    WHERE ${reviewableRecordsWhere(userId, resolution)}
    GROUP BY ${mantRecords.worksiteId}, ${worksites.name}`
}

/** Las faenas de esta sesión para un reparto, o `null` si no tiene la fuente o la regla de dueño no le deja ninguna. */
export function ownedResolution(ownership: MantencionQueueOwnership, permissions: readonly string[], key: OwnerKey): OwnedResolution | null {
  const resolution = ownership[key]
  return resolution && mayOwn(permissions, key) && ownsAnyWorksite(resolution) ? resolution : null
}

/**
 * Las ramas de Mantención de esta sesión. Una fuente que la sesión no tiene, o cuya regla de dueño le deja
 * «ninguna faena», no se agrega: ni sale en la cola ni cuesta una consulta.
 */
export function mantencionSourceBranches(session: Session, ownership: MantencionQueueOwnership): MantencionQueueBranch[] {
  const permissions = session.user.permissions ?? []
  const userId = session.user.id
  const branches: MantencionQueueBranch[] = []
  const add = (query: SQL) => branches.push({ module: "mantencion", query })

  const owned = (key: OwnerKey): OwnedResolution | null => ownedResolution(ownership, permissions, key)

  const assign = owned("assign")
  if (assign) add(assignBranch(assign))
  const receive = owned("receive")
  if (receive) {
    add(atEquipmentBranch("receive", receive, {
      status: "trabajo_terminado", actionKey: "receive", title: sql`CONCAT('Recibir ', ${equipmentCodeSql}, ' del taller')`,
      ctaLabel: "Registrar recepción", since: sql`${mantWorkOrders.finishedAt}`,
    }))
  }
  const conform = owned("conform")
  if (conform) {
    add(atEquipmentBranch("conform", conform, {
      status: "recepcionada", actionKey: "conform", title: sql`CONCAT('Dar conformidad por ', ${equipmentCodeSql})`,
      ctaLabel: "Dar conformidad", since: sql`${mantWorkOrders.receivedRecordedAt}`,
    }))
  }
  if (hasMyWorkOrderSources(session)) {
    add(myStartBranch(userId))
    add(myWorkBranch(userId, has(permissions, "mant:app:use")))
  }
  const notes = owned("notes")
  if (notes) {
    add(notesBranch(notes))
    add(notesFollowUpBranch(notes))
  }
  const approval = owned("approval")
  if (approval) add(approveBranch(approval, notes))
  const review = owned("review")
  if (review) add(recordsBranch(userId, review))
  return branches
}

/** Lo que el aviso de «Registros firmados» cuenta: los registros de `reviewableRecordsWhere`, o `null` si la sesión no revisa. */
export function mantencionRecordsToReviewWhere(session: Session, ownership: MantencionQueueOwnership): SQL | null {
  const resolution = ownership.review
  if (!resolution || !mayOwn(session.user.permissions ?? [], "review") || !ownsAnyWorksite(resolution)) return null
  return reviewableRecordsWhere(session.user.id, resolution)
}
