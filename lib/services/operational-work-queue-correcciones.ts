/**
 * Fuente «corrección pedida» de la cola (MEC-COR-1, A5): el mecánico pide corregir lo que ya envió y no puede editar —un registro
 * firmado, el ingreso a taller de su OT o una nota de pedido— y le llega a quien puede hacerlo. Antes la corrección era de palabra:
 * llamar al supervisor, que anulaba el registro entero y reabría la OT. Ahora el pedido deja su motivo (`mant_mechanic_requests`) y
 * cada destino tiene su fila en «Mis pendientes», con el permiso de SU acto (patrón «permiso por fila», `work-queue-eligibility.ts`):
 *
 * | Destino  | `source_type`     | `action_key` | Le toca a (`QUEUE_OWNER_RULES`)                          | Abre            |
 * |----------|-------------------|--------------|----------------------------------------------------------|-----------------|
 * | registro | `mant_correction` | `correct`    | quien anula registros en la faena (`void`, local primero) | el registro     |
 * | ingreso  | `mant_correction` | `correct`    | quien asigna OT en la faena (`assign`, local primero)     | la OT           |
 * | nota     | `mant_correction` | `correct`    | quien resuelve notas (`notes`, global primero)            | la nota         |
 *
 * Una fila por pedido (`source_id` es el id del pedido). Sigue en la cola mientras el pedido está abierto: el registro vigente y sin
 * revisar, el ingreso sin corregir, la nota con líneas por resolver (`openCorrectionRequestSql`, una sola definición con el catálogo
 * de la app). No es trabajo de ejecución con dueño nominal: nunca pasa a «Del equipo» (`native_assignee_user_id` es nulo).
 */
import { inArray, sql, type SQL } from "drizzle-orm"
import type { Session } from "next-auth"
import { mantMechanicRequests, mantPartsNotes, mantRecords, mantWorkOrders, users, worksites } from "@/db/schema"
import {
  coverageSql, noticeOf, NORMAL, NO_DATE, NOT_BLOCKED, ownedResolution, projection, subtitleSql, label, type MantencionQueueBranch,
  type MantencionQueueOwnership, type OwnerKey,
} from "./mantencion/work-queue-sources"
import { openCorrectionRequestSql } from "./mantencion/requests/open"
import type { OwnedResolution } from "@/lib/mantencion/queue-owners"
import { canActOnQueueSource, type WorkQueueSource } from "./work-queue-eligibility"

const request = mantMechanicRequests

/** Quién pide y qué dice: «Javier Roa: «Puse 12.000 y era 120.000»». El motivo va recortado: la fila es un resumen, el aviso lo trae entero. */
const SUBTITLE_TEXT_MAX = 140
const askedSql = sql`CONCAT(${users.name}, ': «', LEFT(${request.text}, ${SUBTITLE_TEXT_MAX}), CASE WHEN LENGTH(${request.text}) > ${SUBTITLE_TEXT_MAX} THEN '…' ELSE '' END, '»')`

const equipmentCodeOf = (snapshot: typeof mantWorkOrders.equipmentSnapshot) =>
  sql`COALESCE(NULLIF(${snapshot}->>'code', ''), NULLIF(${snapshot}->>'plate', ''), 'equipo')`

/** Lo que comparten las tres ramas: la proyección de la cola y la cláusula de «abierto» y de faena. */
function branch(key: OwnerKey, resolution: OwnedResolution, spec: {
  targetType: "record" | "entry" | "note"
  code: SQL
  title: SQL
  href: SQL
  ctaLabel: string
  priority?: SQL
  from: SQL
}): MantencionQueueBranch {
  const owned = coverageSql(resolution.worksites, (ids) => inArray(request.worksiteId, ids))
  const query = sql`${projection({
    sourceType: "mant_correction", sourceId: sql`${request.id}`, actionKey: "correct", code: spec.code, title: spec.title,
    subtitle: subtitleSql(askedSql, noticeOf(key, resolution)),
    worksiteId: sql`${request.worksiteId}`, worksiteName: sql`${worksites.name}`,
    status: sql`'correccion_pedida'::text`, statusLabel: label("Corrección pedida"),
    priority: spec.priority ?? NORMAL, blocked: NOT_BLOCKED, createdAt: sql`${request.createdAt}::text`, sourceDueAt: NO_DATE,
    href: spec.href, ctaLabel: spec.ctaLabel,
  })}
    FROM ${request}
    ${spec.from}
    INNER JOIN ${worksites} ON ${worksites.id} = ${request.worksiteId}
    INNER JOIN ${users} ON ${users.id} = ${request.requestedByUserId}
    WHERE ${request.targetType} = ${spec.targetType} AND ${openCorrectionRequestSql()} AND ${owned}`
  return { module: "mantencion", query }
}

function recordBranch(resolution: OwnedResolution): MantencionQueueBranch {
  return branch("void", resolution, {
    targetType: "record",
    code: sql`${mantRecords.folio}`,
    title: sql`CONCAT('Corregir el registro ', COALESCE(${mantRecords.folio}, 'sin folio'))`,
    href: sql`CONCAT('/mantencion/registros/', ${mantRecords.id})`,
    ctaLabel: "Abrir registro",
    from: sql`INNER JOIN ${mantRecords} ON ${mantRecords.id} = ${request.targetId}`,
  })
}

function entryBranch(resolution: OwnedResolution): MantencionQueueBranch {
  return branch("assign", resolution, {
    targetType: "entry",
    code: sql`${mantWorkOrders.folio}`,
    title: sql`CONCAT('Corregir el ingreso de ', ${equipmentCodeOf(mantWorkOrders.equipmentSnapshot)})`,
    href: sql`CONCAT('/mantencion/ot/', ${mantWorkOrders.id})`,
    ctaLabel: "Abrir orden",
    from: sql`INNER JOIN ${mantWorkOrders} ON ${mantWorkOrders.id} = ${request.workOrderId}`,
  })
}

function noteBranch(resolution: OwnedResolution): MantencionQueueBranch {
  return branch("notes", resolution, {
    targetType: "note",
    code: sql`${mantPartsNotes.code}`,
    title: sql`CONCAT('Corregir la nota ', ${mantPartsNotes.code})`,
    href: sql`CONCAT('/mantencion/notas-pedido/', ${mantPartsNotes.id})`,
    ctaLabel: "Abrir nota",
    // Un equipo detenido espera esa nota: sube la prioridad, como la fila de «Resolver nota».
    priority: sql`CASE WHEN ${mantPartsNotes.equipmentStopped} THEN 'high'::text ELSE 'normal'::text END`,
    from: sql`INNER JOIN ${mantPartsNotes} ON ${mantPartsNotes.id} = ${request.targetId}`,
  })
}

/**
 * Las ramas de «corrección pedida» de esta sesión: sólo las de los destinos que puede resolver, y sólo en las faenas que le tocan
 * por la misma regla de dueño que sus avisos. Una sesión sin ninguno de los tres permisos no consulta nada.
 */
export function correctionSourceBranches(session: Session, ownership: MantencionQueueOwnership): MantencionQueueBranch[] {
  const permissions = session.user.permissions ?? []
  const branches: MantencionQueueBranch[] = []
  const owned = (key: OwnerKey, source: WorkQueueSource) => (canActOnQueueSource(permissions, source) ? ownedResolution(ownership, permissions, key) : null)
  const record = owned("void", "mant_correction_record")
  if (record) branches.push(recordBranch(record))
  // Corregir un ingreso es de quien gestiona OT; corregir una nota, de quien las resuelve: el permiso de esas ramas.
  const entry = owned("assign", "mant_ot_assign")
  if (entry) branches.push(entryBranch(entry))
  const note = owned("notes", "mant_np")
  if (note) branches.push(noteBranch(note))
  return branches
}
