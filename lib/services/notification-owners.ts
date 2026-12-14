import { ownersOfWorksite, QUEUE_OWNER_RULES, type QueueDirection } from "@/lib/mantencion/queue-owners"
import { loadQueueHolders } from "@/lib/services/mantencion/queue-holders"

/**
 * Quién es el dueño de un aviso: el permiso que resuelve la tarea y desde qué nivel se
 * ofrece. Mismo reparto que la cola de «Mis pendientes» (`QUEUE_OWNER_RULES`): quien
 * recibe el aviso es quien ve la fila. Todo aviso nuevo resuelve a sus destinatarios
 * por aquí, después del commit y con `dedupeKey`.
 */
const local = (permission: string) => ({ permission, direction: "local_first" }) as const

export const NOTICE_OWNER_RULES = {
  ppa_review: local("ppa:review"),
  ppa_verify: local("ppa:verify"),
  ppa_close: local("ppa:close"),
  permit_approve: local("prevention:permits:approve"),
  permit_activate: local("prevention:permits:activate"),
  incidents_triage: local("prevention:incidents:triage"),
  incidents_notify: local("prevention:incidents:notify"),
  incidents_investigate: local("prevention:incidents:investigate"),
  incidents_review_quality: local("prevention:incidents:review_quality"),
  incidents_diffuse: local("prevention:incidents:diffuse"),
  incidents_close: local("prevention:incidents:close"),
  capa_verify: local("prevention:capa:verify"),
  capa_close: local("prevention:capa:close"),
  capa_manage: local("prevention:capa:manage"),
  cphs_manage: local("prevention:cphs:manage"),
  // Quien puede abrir el comité en la plataforma: a quien se le avisa que lo convocaron (PV-9b, D9). Con `mode: "all"`.
  cphs_view: local("prevention:cphs:view"),
  inspections_review: local("prevention:inspections:review"),
  purchasing_create_order: local("purchasing:create_order"),
  receive_faena: local("receiving:register_faena"),
  // Confirmar la llegada de una guía de despacho exige `warehouse:receive_guide` (es el permiso de la acción y de la fila
  // de la cola), no el de la recepción en faena.
  receive_guide: local("warehouse:receive_guide"),
  deliveries_create: local("deliveries:create"),
  mant_records_void: QUEUE_OWNER_RULES.void,
  ot_manage: QUEUE_OWNER_RULES.assign,
  np_manage: QUEUE_OWNER_RULES.notes,
  np_approve: QUEUE_OWNER_RULES.approval,
} as const satisfies Record<string, { permission: string; direction: QueueDirection }>

export type NoticeOwnerRule = keyof typeof NOTICE_OWNER_RULES

/**
 * - `nominal`: si hay responsable nombrado, va solo a él; sin él, cae a la dirección de la regla.
 * - `local_first` / `global_first`: dueños de la faena en ese orden. Por defecto, el de la regla.
 * - `all`: locales y globales a la vez (lo decide D5).
 */
export type OwnerMode = "nominal" | QueueDirection | "all"

/**
 * Los dueños de `worksiteId` para `rule`.
 *
 * - `exclude`: quien ya lo sabe (el actor). Se saca DESPUÉS de resolver: si era el único dueño, el
 *   aviso no sube al siguiente nivel.
 * - `excludeBeforeLevel`: quien NO puede resolver la tarea aunque tenga el permiso (la segregación:
 *   quien solicitó un permiso no lo aprueba). Se saca ANTES de elegir nivel: si era el único titular
 *   local, el aviso sube al global en vez de quedarse sin destinatario.
 */
export async function resolveWorksiteOwners(
  rule: NoticeOwnerRule,
  worksiteId: string,
  opts: {
    exclude?: readonly string[]
    excludeBeforeLevel?: readonly (string | null | undefined)[]
    nominalUserIds?: readonly (string | null | undefined)[]
    mode?: OwnerMode
  } = {},
): Promise<string[]> {
  const { permission, direction } = NOTICE_OWNER_RULES[rule]
  const excluded = new Set(opts.exclude ?? [])
  const blocked = new Set((opts.excludeBeforeLevel ?? []).filter((id): id is string => Boolean(id)))
  const nominal = (opts.nominalUserIds ?? []).filter((id): id is string => Boolean(id) && !blocked.has(id as string))
  const mode = opts.mode ?? direction
  let ids: string[]
  if (mode === "nominal" && nominal.length > 0) {
    ids = nominal
  } else {
    const holders = ((await loadQueueHolders([permission])).get(permission) ?? []).filter((holder) => !blocked.has(holder.userId))
    ids = ownersOfWorksite({ holders, worksiteId, direction: mode === "nominal" ? direction : mode })
  }
  return [...new Set(ids)].filter((id) => !excluded.has(id))
}
