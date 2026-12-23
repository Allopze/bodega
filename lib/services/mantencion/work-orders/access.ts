import { eq, inArray, or, sql, type SQL } from "drizzle-orm"
import { fuelVehicles, mantWorkOrders } from "@/db/schema"
import {
  canTransitionFrom, isOtStatus, OT_EXECUTION_EDITABLE, OT_PERMISSIONS, OT_REQUEST_EDITABLE, OT_STATUS_LABELS, OT_TRANSITIONS,
  type OtPermission, type OtTransition,
} from "@/lib/mantencion/work-order-states"
import type { MantViewer } from "../access"

/** Lo que estas reglas leen del usuario: el `MantViewer` sin el correo (el actor de una acción no lo trae). */
export type AccessViewer = Pick<MantViewer, "userId" | "permissions" | "worksiteIds" | "isGlobal">

const hasMantPermission = (viewer: AccessViewer, permission: string) => viewer.permissions.includes(permission)

/**
 * Alcance de las órdenes de trabajo, resuelto SIEMPRE en el servidor.
 *
 * Quién ve qué (se suman):
 * - `mant:ot:view_all` → todas;
 * - `mant:ot:view_worksite` (o `manage`) con rol global → todas; sin rol global,
 *   las de sus faenas asignadas;
 * - lo propio: las que creó y las que tiene asignadas. El mecánico no toma
 *   OT: se las asigna el administrador de contrato al crearla o la jefatura,
 *   así que no ve las «por asignar».
 *
 * La OT sigue al equipo (decisión 2026-11-22): `mant_work_orders.worksite_id` es la faena de
 * IMPUTACIÓN (horas, Panel, métricas) y no cambia con un traslado; la faena ACTUAL del equipo
 * es `fuel_vehicles.worksite_id`. Se ve la OT si cualquiera de las dos está en el alcance, y la
 * recepción y la conformidad (`WORKSITE_SCOPED`) las da la faena ACTUAL.
 *
 * Quién actúa: `canActOnWorkOrder` aplica `OT_TRANSITIONS` (permiso + regla de
 * actor) más el alcance de faena que corresponde. Ejecutar y ser el asignado
 * NO se acotan por faena: la jefatura puede asignar a un mecánico de otra
 * faena. Ocultar un botón no es control de acceso: las acciones y los servicios
 * llaman a esto.
 */

export type WorkOrderVisibility =
  | { kind: "all" }
  | { kind: "scoped"; worksiteIds: string[]; userId: string | null }

const hasAnyOtPermission = (viewer: AccessViewer) => Object.values(OT_PERMISSIONS).some((permission) => hasMantPermission(viewer, permission))

export function workOrderVisibility(viewer: AccessViewer): WorkOrderVisibility {
  if (hasMantPermission(viewer, OT_PERMISSIONS.viewAll)) return { kind: "all" }
  const wideRead = hasMantPermission(viewer, OT_PERMISSIONS.viewWorksite) || hasMantPermission(viewer, OT_PERMISSIONS.manage)
  if (wideRead && viewer.isGlobal) return { kind: "all" }
  return {
    kind: "scoped",
    worksiteIds: wideRead ? [...viewer.worksiteIds] : [],
    userId: hasAnyOtPermission(viewer) ? viewer.userId : null,
  }
}

/**
 * La OT de un equipo que hoy está en alguna de estas faenas (subconsulta sobre `fuel_vehicles` por
 * `mant_work_orders.vehicle_id`). Alias propio: la consulta de afuera puede unir `fuel_vehicles`.
 */
export function vehicleNowInWorksitesSql(worksiteIds: readonly string[]): SQL {
  if (worksiteIds.length === 0) return sql`false`
  return sql`exists (
    select 1 from ${fuelVehicles} as fv_now
    where fv_now.id = ${mantWorkOrders.vehicleId}
      and fv_now.worksite_id in (${sql.join(worksiteIds.map((id) => sql`${id}`), sql`, `)})
  )`
}

/** Predicado SQL sobre `mant_work_orders`. Sin ningún permiso de OT: `false`. */
export function workOrderVisibilitySql(visibility: WorkOrderVisibility): SQL {
  if (visibility.kind === "all") return sql`true`
  const parts: SQL[] = []
  if (visibility.worksiteIds.length) {
    parts.push(inArray(mantWorkOrders.worksiteId, visibility.worksiteIds))
    parts.push(vehicleNowInWorksitesSql(visibility.worksiteIds))
  }
  if (visibility.userId) {
    parts.push(eq(mantWorkOrders.requestedByUserId, visibility.userId))
    parts.push(eq(mantWorkOrders.assignedToUserId, visibility.userId))
  }
  return parts.length ? or(...parts)! : sql`false`
}

/**
 * Lo mismo que `workOrderVisibilitySql`, pero SIN seguir al equipo: sólo la faena de IMPUTACIÓN (y lo propio).
 * Es la base de las CIFRAS del Panel: las horas y las OT cuentan donde se imputaron, aunque el equipo se haya
 * trasladado (decisión 2026-11-22). Listas, fichas y acciones usan `workOrderVisibilitySql`.
 */
export function workOrderImputationVisibilitySql(visibility: WorkOrderVisibility): SQL {
  if (visibility.kind === "all") return sql`true`
  const parts: SQL[] = []
  if (visibility.worksiteIds.length) parts.push(inArray(mantWorkOrders.worksiteId, visibility.worksiteIds))
  if (visibility.userId) {
    parts.push(eq(mantWorkOrders.requestedByUserId, visibility.userId))
    parts.push(eq(mantWorkOrders.assignedToUserId, visibility.userId))
  }
  return parts.length ? or(...parts)! : sql`false`
}

/** Forma mínima de una OT para decidir acceso y acciones. */
export interface WorkOrderAccessFacts {
  /** Un `OtStatus`; llega como `string` desde las filas de la base. */
  status: string
  /** Faena de imputación de la OT. */
  worksiteId: string
  requestedByUserId: string
  assignedToUserId: string | null
  /**
   * Faena ACTUAL del equipo (`fuel_vehicles.worksite_id`), distinta de la de imputación tras un
   * traslado. `null`/ausente: se toma `worksiteId` (sin traslado son la misma).
   */
  vehicleWorksiteId?: string | null
}

/** Faena que da la recepción y la conformidad: la actual del equipo. */
export const currentWorksiteOf = (ot: Pick<WorkOrderAccessFacts, "worksiteId" | "vehicleWorksiteId">): string => ot.vehicleWorksiteId ?? ot.worksiteId

export function canSeeWorkOrder(visibility: WorkOrderVisibility, ot: WorkOrderAccessFacts): boolean {
  if (visibility.kind === "all") return true
  if (visibility.worksiteIds.includes(ot.worksiteId)) return true
  if (ot.vehicleWorksiteId && visibility.worksiteIds.includes(ot.vehicleWorksiteId)) return true
  return !!visibility.userId && (ot.requestedByUserId === visibility.userId || ot.assignedToUserId === visibility.userId)
}

/** La faena de la OT está en el alcance del usuario (un rol global las tiene todas). */
export function inWorksiteScope(viewer: AccessViewer, worksiteId: string): boolean {
  return viewer.isGlobal || viewer.worksiteIds.includes(worksiteId)
}

export type AccessCheck = { ok: true } | { ok: false; code: "forbidden" | "conflict"; message: string }

const statusLabel = (status: string) => (isOtStatus(status) ? OT_STATUS_LABELS[status] : status)

const allow: AccessCheck = { ok: true }
const forbidden = (message: string): AccessCheck => ({ ok: false, code: "forbidden", message })
const OTHER_WORKSITE = "El equipo de esta OT es de otra faena: no es de tu alcance."

/** Permisos cuya acción exige además que la faena de la OT sea del usuario. */
const WORKSITE_SCOPED: ReadonlySet<OtPermission> = new Set([OT_PERMISSIONS.receive, OT_PERMISSIONS.conform])

/**
 * La jefatura (`mant:ot:manage`) gobierna sólo las OT de SU alcance: la faena ACTUAL del equipo (la que da
 * la recepción y la conformidad). Fuera de ella, `manage` no asigna, no anula, no reabre, no reclasifica ni
 * edita (OT-3). Un rol global siempre pasa. El ejecutor asignado y quien creó la OT no se acotan por faena,
 * como dice el comentario de arriba: esa regla no cambia.
 */
export function managesWorkOrder(viewer: AccessViewer, ot: WorkOrderAccessFacts): boolean {
  return hasMantPermission(viewer, OT_PERMISSIONS.manage) && inWorksiteScope(viewer, currentWorksiteOf(ot))
}

/**
 * ¿Puede este usuario ejecutar la transición sobre esta OT, ahora?
 * Aplica el estado de origen, el permiso, la regla de actor y el alcance de faena.
 */
export function canActOnWorkOrder(viewer: AccessViewer, ot: WorkOrderAccessFacts, transition: OtTransition): AccessCheck {
  const rule = OT_TRANSITIONS[transition]
  if (!isOtStatus(ot.status) || !canTransitionFrom(transition, ot.status)) {
    return { ok: false, code: "conflict", message: `La OT está «${statusLabel(ot.status)}»: ya no admite esta acción.` }
  }
  const manage = managesWorkOrder(viewer, ot)
  // Jefatura de OTRA faena: su permiso no alcanza esta OT (OT-3). Se dice así sólo si nada más le da la acción.
  const outOfScope = !manage && hasMantPermission(viewer, OT_PERMISSIONS.manage)
  const holds = hasMantPermission(viewer, rule.permission) && (rule.permission !== OT_PERMISSIONS.manage || manage)

  if (rule.actor === "creator_or_manage") {
    // La OT del administrador de contrato nace «asignada» al mecánico de su faena
    // (`create.ts`): exigir «solicitada» le quitaba la anulación a quien la creó
    // desde el primer instante. «Asignada» aún no tiene ingreso, ítems marcados ni
    // registros (se firman sólo «en taller», y `unassign`/`assign` no pasan por
    // ahí): ninguna ejecución ha empezado.
    const creator = (ot.status === "solicitada" || ot.status === "asignada") && ot.requestedByUserId === viewer.userId && hasMantPermission(viewer, OT_PERMISSIONS.create)
    if (!manage && !creator) return outOfScope ? forbidden(OTHER_WORKSITE) : forbidden("Sólo el administrador de contrato puede anular una OT (quien la creó, mientras no haya entrado a taller).")
    return allow
  }
  if (rule.actor === "assignee_or_manage") {
    const assignee = ot.assignedToUserId === viewer.userId && hasMantPermission(viewer, OT_PERMISSIONS.execute)
    if (!manage && !assignee) return outOfScope ? forbidden(OTHER_WORKSITE) : forbidden("Sólo el mecánico asignado o el administrador de contrato pueden hacer esto.")
    return allow
  }
  if (!holds) return outOfScope && rule.permission === OT_PERMISSIONS.manage ? forbidden(OTHER_WORKSITE) : forbidden("No tienes permiso para esta acción.")
  // La faena que da la recepción y la conformidad es la ACTUAL del equipo: tras un traslado, el
  // destino las gana y el origen (que ya no tiene el equipo) las pierde.
  if (WORKSITE_SCOPED.has(rule.permission) && !inWorksiteScope(viewer, currentWorksiteOf(ot))) {
    return forbidden("El equipo de esta OT es de otra faena: no es de tu alcance.")
  }
  return allow
}

/**
 * ¿Ofrece la lista «Asignar» (y la casilla del lote) en esta fila? La misma regla que la ficha y el servicio
 * (`canActOnWorkOrder(…, "assign")`): `assign` es de actor «any», así que quién creó la OT no cuenta. Es sólo para
 * dibujar: la acción la vuelve a exigir bajo bloqueo.
 */
export function canAssignFromList(
  viewer: AccessViewer,
  row: { status: string; worksiteId: string; equipmentWorksiteId: string; assignedToUserId: string | null },
): boolean {
  return canActOnWorkOrder(viewer, {
    status: row.status, worksiteId: row.worksiteId, vehicleWorksiteId: row.equipmentWorksiteId, requestedByUserId: "", assignedToUserId: row.assignedToUserId,
  }, "assign").ok
}

/** Editar el ingreso, la fecha estimada y los ítems mientras está en taller: el asignado o la jefatura. */
export function canEditExecution(viewer: AccessViewer, ot: WorkOrderAccessFacts): AccessCheck {
  if (!isOtStatus(ot.status) || !OT_EXECUTION_EDITABLE.includes(ot.status)) {
    return { ok: false, code: "conflict", message: `La OT está «${statusLabel(ot.status)}»: el ingreso y los ítems sólo se editan mientras está en taller.` }
  }
  const assignee = ot.assignedToUserId === viewer.userId && hasMantPermission(viewer, OT_PERMISSIONS.execute)
  if (!assignee && !managesWorkOrder(viewer, ot)) return forbidden("Sólo el mecánico asignado o el administrador de contrato pueden hacer esto.")
  return allow
}

/** Firmar registros (correctivas y preventivas) es de quien tiene la app del mecánico, también desde el PC. */
const APP_PERMISSION = "mant:app:use"

/**
 * Registrar desde la ficha (PC) la correctiva o preventiva enlazada a la OT:
 * mientras está en taller, el mecánico asignado o la jefatura, y en los dos
 * casos con la app del mecánico (es el mismo registro que firma el teléfono).
 * `createRecord` vuelve a aplicar la regla de enlace bajo bloqueo.
 */
export function canRegisterWorkOrderRecord(viewer: AccessViewer, ot: WorkOrderAccessFacts): AccessCheck {
  if (ot.status !== "en_ejecucion") {
    return { ok: false, code: "conflict", message: `La OT está «${statusLabel(ot.status)}»: sólo se registra trabajo mientras está «En taller».` }
  }
  if (!hasMantPermission(viewer, APP_PERMISSION)) return forbidden("Tu cuenta no puede firmar registros de mantención.")
  const assignee = ot.assignedToUserId === viewer.userId && hasMantPermission(viewer, OT_PERMISSIONS.execute)
  if (!assignee && !managesWorkOrder(viewer, ot)) return forbidden("Sólo el mecánico asignado o el administrador de contrato pueden registrar trabajo en esta OT.")
  return allow
}

/** Editar la solicitud: la jefatura, o quien la creó (con permiso de crear y su faena en alcance), mientras no está en taller. */
export function canEditRequest(viewer: AccessViewer, ot: WorkOrderAccessFacts): AccessCheck {
  if (!isOtStatus(ot.status) || !OT_REQUEST_EDITABLE.includes(ot.status)) {
    return { ok: false, code: "conflict", message: `La OT está «${statusLabel(ot.status)}»: la solicitud ya no se puede editar.` }
  }
  if (managesWorkOrder(viewer, ot)) return allow
  const creator = ot.requestedByUserId === viewer.userId
    && hasMantPermission(viewer, OT_PERMISSIONS.create)
    && inWorksiteScope(viewer, ot.worksiteId)
  return creator ? allow : forbidden("Sólo el administrador de contrato o quien creó la OT pueden editar la solicitud.")
}

/**
 * Corregir la clasificación (tipo de acción, especialidades, faena de ejecución y, tras la salida,
 * horas hombre) de una OT que ya no admite «Editar orden»: sólo la jefatura, con motivo, en
 * cualquier estado salvo anulada. Alimenta el Panel Trinorma, el PDF y el Excel.
 */
export function canReclassifyWorkOrder(viewer: AccessViewer, ot: WorkOrderAccessFacts): AccessCheck {
  if (!isOtStatus(ot.status) || ot.status === "anulada") {
    return { ok: false, code: "conflict", message: `La OT está «${statusLabel(ot.status)}»: ya no se puede corregir su clasificación.` }
  }
  if (!managesWorkOrder(viewer, ot)) return forbidden("Sólo el administrador de contrato puede corregir la clasificación de una OT.")
  return allow
}

/** Todas las transiciones que el usuario podría ejecutar ahora (lo que la UI refleja). */
export function allowedTransitions(viewer: AccessViewer, ot: WorkOrderAccessFacts): OtTransition[] {
  return (Object.keys(OT_TRANSITIONS) as OtTransition[]).filter((transition) => canActOnWorkOrder(viewer, ot, transition).ok)
}
