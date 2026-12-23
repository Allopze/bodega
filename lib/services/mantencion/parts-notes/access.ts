import { eq, inArray, or, sql, type SQL } from "drizzle-orm"
import { mantPartsNotes } from "@/db/schema"
import { equipmentCurrentlyInWorksites, type MantViewer } from "../access"

/**
 * Alcance de las notas de pedido (NP), resuelto SIEMPRE en el servidor. La
 * navegación sólo lo refleja: ocultar un botón no es control de acceso.
 *
 * - Crear (`mant:np:create`): el mecánico asignado a la OT, o quien tiene
 *   `mant:ot:manage` con la faena en su alcance (ver `create.ts`). Una NP nace
 *   de una OT (ADR 0001, D35, 2026-12-02): no hay alta sin OT.
 * - Ver (`mant:np:view_worksite` o `mant:np:manage`): las NP de sus faenas; un rol
 *   global las ve todas. `mant:np:view_own` suma las que pidió él mismo.
 * - Resolver (`mant:np:manage`): lo mismo que ver, más el permiso. Reabrir
 *   (`mant:np:reopen`) y comprar (`mant:np:purchase`) siguen el mismo alcance.
 * - Aprobar (`mant:np:approve`, 2026-12-02): aceptar la nota y enviarla a compra. Lo tienen el
 *   administrador de contrato, en sus faenas, y el rol global `aprobador_np`, con el mismo alcance que resolver. La
 *   nota que pide quien puede aprobarla nace aceptada (`own-note.ts`). Ver ADR 0001, D38 y D41.
 *
 * «Sus faenas» = la de la NP (la de la OT, que no se mueve) o la ACTUAL del
 * equipo (`fuel_vehicles.worksite_id`): la OT sigue al equipo trasladado, así que
 * quien recibe el equipo también revisa lo que se pidió para él.
 */

export const NP_PERMISSIONS = {
  create: "mant:np:create",
  viewWorksite: "mant:np:view_worksite",
  viewOwn: "mant:np:view_own",
  manage: "mant:np:manage",
  purchase: "mant:np:purchase",
  reopen: "mant:np:reopen",
  export: "mant:np:export",
  approve: "mant:np:approve",
} as const

/**
 * La faena que abastece una NP con OT (ADR 0001, 2026-12-02): la de EJECUCIÓN de la OT si la tiene (ahí se hace el trabajo y
 * se consume el repuesto), si no la ACTUAL del equipo (la OT sigue al equipo trasladado) y, sin equipo, la de la propia NP.
 * Es el único lugar que decide esa faena: la solicitud de compra, la recepción, la reserva y el consumo salen de aquí.
 */
export function stockWorksiteOf(input: {
  executionWorksiteId?: string | null
  vehicleWorksiteId: string | null
  worksiteId: string
}): string {
  return input.executionWorksiteId || input.vehicleWorksiteId || input.worksiteId
}

export type NoteVisibility =
  | { kind: "none" }
  | { kind: "all" }
  | { kind: "scoped"; worksiteIds: string[]; ownUserId: string | null }

const has = (viewer: Pick<MantViewer, "permissions">, permission: string) => viewer.permissions.includes(permission)

export function noteVisibility(viewer: MantViewer): NoteVisibility {
  const ownUserId = has(viewer, NP_PERMISSIONS.viewOwn) ? viewer.userId : null
  // Comprar (`mant:np:purchase`) y aprobar (`mant:np:approve`) también abren la bandeja de sus faenas: lo que compra o aprueba quien no resuelve.
  const seesWorksites = has(viewer, NP_PERMISSIONS.viewWorksite) || has(viewer, NP_PERMISSIONS.manage) || has(viewer, NP_PERMISSIONS.purchase) || has(viewer, NP_PERMISSIONS.approve)
  if (!seesWorksites) {
    return ownUserId ? { kind: "scoped", worksiteIds: [], ownUserId } : { kind: "none" }
  }
  if (viewer.isGlobal) return { kind: "all" }
  return { kind: "scoped", worksiteIds: [...viewer.worksiteIds], ownUserId }
}

/** Predicado SQL sobre `mant_parts_notes`. Sin permiso de NP: `false`. */
export function noteVisibilitySql(visibility: NoteVisibility): SQL {
  if (visibility.kind === "none") return sql`false`
  if (visibility.kind === "all") return sql`true`
  const parts: SQL[] = []
  if (visibility.worksiteIds.length) {
    parts.push(inArray(mantPartsNotes.worksiteId, visibility.worksiteIds))
    parts.push(equipmentCurrentlyInWorksites(mantPartsNotes.vehicleId, visibility.worksiteIds))
  }
  if (visibility.ownUserId) parts.push(eq(mantPartsNotes.requestedByUserId, visibility.ownUserId))
  return parts.length ? or(...parts)! : sql`false`
}

/** Lo que estas reglas leen de una NP: su faena, la faena actual de su equipo y quién la pidió. */
export interface NoteAccessFacts {
  worksiteId: string
  vehicleWorksiteId: string | null
  requestedByUserId?: string | null
}

export function canSeeNote(visibility: NoteVisibility, note: NoteAccessFacts): boolean {
  if (visibility.kind === "none") return false
  if (visibility.kind === "all") return true
  if (visibility.worksiteIds.includes(note.worksiteId)) return true
  if (note.vehicleWorksiteId && visibility.worksiteIds.includes(note.vehicleWorksiteId)) return true
  return !!visibility.ownUserId && note.requestedByUserId === visibility.ownUserId
}

export type NoteAccessCheck = { ok: true } | { ok: false; message: string }

/** Resolver, rechazar o anular: `mant:np:manage` y la faena de la NP en el alcance. */
export function canManageNote(viewer: MantViewer, note: { worksiteId: string; vehicleWorksiteId: string | null }): NoteAccessCheck {
  if (!has(viewer, NP_PERMISSIONS.manage)) return { ok: false, message: "No tienes permiso para resolver notas de pedido." }
  return inNoteScope(viewer, note)
}

/** Aceptar o enviar a compra: `mant:np:approve` y la faena de la NP en el alcance (el mismo que resolver). */
export function canApproveNote(viewer: MantViewer, note: { worksiteId: string; vehicleWorksiteId: string | null }): NoteAccessCheck {
  if (!has(viewer, NP_PERMISSIONS.approve)) return { ok: false, message: "No tienes permiso para aprobar notas de pedido." }
  return inNoteScope(viewer, note)
}

function inNoteScope(viewer: MantViewer, note: { worksiteId: string; vehicleWorksiteId: string | null }): NoteAccessCheck {
  const scope = { kind: "scoped" as const, worksiteIds: viewer.isGlobal ? [] : [...viewer.worksiteIds], ownUserId: null }
  if (!viewer.isGlobal && !canSeeNote(scope, note)) return { ok: false, message: "Esta nota de pedido es de una faena que no es de tu alcance." }
  return { ok: true }
}

/** La faena está en el alcance del usuario (un rol global las tiene todas). */
export function inWorksiteScope(viewer: Pick<MantViewer, "isGlobal" | "worksiteIds">, worksiteId: string): boolean {
  return viewer.isGlobal || viewer.worksiteIds.includes(worksiteId)
}
