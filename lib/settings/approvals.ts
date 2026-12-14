/**
 * Matriz de aprobación por monto (`approval_tiers`).
 *
 * Hasta hoy «quién aprueba» se decidía sólo por permiso: quien tuviera
 * `approvals:approve` aprobaba cualquier monto de su faena. La regla que pide la
 * jefatura es la de cualquier empresa: sobre cierto monto aprueba alguien más
 * arriba. Cada fila de la tabla es un tramo `[desde, hasta]` —`hasta` nulo es
 * «sin tope»— que exige un permiso; `request_type` acota el tramo a un tipo de
 * solicitud y `*` lo aplica a todos.
 *
 * Tres decisiones que el código no puede dejar implícitas:
 *
 *  - **Tabla vacía = conducta actual.** El seed no siembra tramos: encender la
 *    matriz es una decisión, no un default de la plataforma.
 *  - **Un tramo no reemplaza al permiso del flujo, se suma.** La acción sigue
 *    exigiendo su permiso de siempre (`approvals:approve`, `repuestos:approve`,
 *    …); el tramo agrega uno más sobre el monto. Sin tramo no se exige nada
 *    extra, y por eso la función pública devuelve un veredicto que el llamador
 *    traduce a mensaje: nunca «reconfigura» la autorización por su cuenta.
 *  - **Sin monto no hay tramo.** Si el monto no es estimable (un ítem EPP sin
 *    precio, una cotización partida) se conserva el permiso actual y se audita
 *    `tier: "unknown"`, en vez de inventar un rechazo que nadie puede resolver.
 *
 * Los tramos activos de un mismo tipo (o de un tipo y del comodín `*`) no pueden
 * solaparse: dos tramos que calzan el mismo monto dejarían la decisión al orden
 * en que la base devolvió las filas. El solapamiento se valida en cada alta,
 * edición y reactivación, mirando sólo tramos activos; desactivar siempre se
 * permite.
 */
import { and, asc, eq, or } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { approvalTiers } from "@/db/schema"
import type { Permission } from "@/modules/permissions"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { formatCLP } from "@/lib/utils"
import type { SettingsActor, SettingsClient } from "./core"

/** Tipos de solicitud que la matriz entiende, más el comodín. */
export const APPROVAL_TIER_REQUEST_TYPES = ["repuestos", "servicios", "*"] as const
export type ApprovalTierRequestType = (typeof APPROVAL_TIER_REQUEST_TYPES)[number]

/**
 * Permisos que la matriz puede exigir, con el rótulo con que se muestran en
 * `/admin/parametros/compras`. Son permisos que ya existen en el RBAC (no se
 * crea ninguno): el tramo sólo decide cuál de ellos hace falta sobre el monto.
 */
export const APPROVAL_TIER_PERMISSION_OPTIONS: ReadonlyArray<{ value: string; label: string; description: string }> = [
  {
    value: "approvals:approve",
    label: "Aprobar ítems (approvals:approve)",
    description: "El permiso de la cola de aprobaciones: ítems EPP y «otro».",
  },
  {
    value: "repuestos:approve",
    label: "Aprobar cotizaciones de repuestos (repuestos:approve)",
    description: "Quien adjudica una cotización de repuestos, incluido aprobar sin cotización.",
  },
  {
    value: "servicios:approve",
    label: "Aprobar cotizaciones de servicios (servicios:approve)",
    description: "Quien adjudica una cotización de servicios.",
  },
]

const ALLOWED_TIER_PERMISSIONS = new Set(APPROVAL_TIER_PERMISSION_OPTIONS.map((option) => option.value))

export interface ApprovalTier {
  id: string
  requestType: string
  minAmountClp: number
  /** Null = sin tope. */
  maxAmountClp: number | null
  requiredPermission: string
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface ApprovalTierInput {
  requestType: string
  minAmountClp: number
  maxAmountClp: number | null
  requiredPermission: string
  active?: boolean
}

type TierRow = typeof approvalTiers.$inferSelect

function rowToTier(row: TierRow): ApprovalTier {
  return {
    id: row.id,
    requestType: row.requestType,
    minAmountClp: Number(row.minAmountClp),
    maxAmountClp: row.maxAmountClp === null ? null : Number(row.maxAmountClp),
    requiredPermission: row.requiredPermission,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/** Etiqueta del tipo de solicitud para mensajes y tablas. */
export function approvalTierRequestTypeLabel(requestType: string): string {
  if (requestType === "*") return "Todos los tipos"
  if (requestType === "repuestos") return "Repuestos"
  if (requestType === "servicios") return "Servicios"
  return requestType
}

/** Rango legible de un tramo: «$0 – $500.000» o «$5.000.000 en adelante». */
export function approvalTierRangeLabel(tier: Pick<ApprovalTier, "minAmountClp" | "maxAmountClp">): string {
  const from = formatCLP(tier.minAmountClp)
  return tier.maxAmountClp === null ? `${from} en adelante` : `${from} – ${formatCLP(tier.maxAmountClp)}`
}

export async function listApprovalTiers(client: SettingsClient = db): Promise<ApprovalTier[]> {
  const rows = await client
    .select()
    .from(approvalTiers)
    .orderBy(asc(approvalTiers.requestType), asc(approvalTiers.minAmountClp))
  return rows.map(rowToTier)
}

/** Tramos activos que pueden calzar con `requestType`: los propios y el comodín. */
export async function listActiveTiersFor(
  requestType: string,
  client: SettingsClient = db,
): Promise<ApprovalTier[]> {
  const rows = await client
    .select()
    .from(approvalTiers)
    .where(and(eq(approvalTiers.active, true), or(eq(approvalTiers.requestType, requestType), eq(approvalTiers.requestType, "*"))))
    .orderBy(asc(approvalTiers.minAmountClp))
  return rows.map(rowToTier)
}

/**
 * Tramo que gobierna `amount` para `requestType`. Gana el tramo del tipo propio
 * sobre el comodín (`*` es una política general; el tramo del tipo es el más
 * específico) y, entre iguales, el de menor `min` —los activos no se solapan, así
 * que a lo sumo uno calza por grupo—.
 */
export function tierForAmount(
  tiers: readonly ApprovalTier[],
  requestType: string,
  amountClp: number,
): ApprovalTier | null {
  if (!Number.isFinite(amountClp)) return null
  const candidates = tiers.filter((tier) =>
    tier.active
    && (tier.requestType === requestType || tier.requestType === "*")
    && amountClp >= tier.minAmountClp
    && (tier.maxAmountClp === null || amountClp <= tier.maxAmountClp),
  )
  candidates.sort((a, b) => {
    if (a.requestType !== b.requestType) return a.requestType === "*" ? 1 : -1
    return a.minAmountClp - b.minAmountClp
  })
  return candidates[0] ?? null
}

/**
 * Monto de un ítem: cantidad (la aprobada, si se modificó) × precio estimado, en CLP enteros.
 * Nulo si no hay precio estimado: sin monto no hay tramo (ver el encabezado). Lo usan la
 * aprobación (individual y en lote) y la cola de aprobaciones, para que el monto que se muestra
 * sea exactamente el que gobierna el tramo.
 */
export function itemAmountClp(
  item: { quantity: number; estimatedUnitPrice: number | null },
  modifiedQty?: number,
): number | null {
  const price = item.estimatedUnitPrice
  const quantity = modifiedQty ?? item.quantity
  if (price === null || !Number.isFinite(price) || !Number.isFinite(quantity)) return null
  return Math.round(quantity * price)
}

/** Permiso que el flujo ya exige por sí solo para aprobar un tipo de solicitud (sin tramos). */
export function approvalFlowPermission(requestType: string): string {
  if (requestType === "repuestos") return "repuestos:approve"
  if (requestType === "servicios") return "servicios:approve"
  return "approvals:approve"
}

/** Por qué un monto es «alto» y si quien mira puede aprobarlo. Son datos planos, aptos para el cliente. */
export interface HighAmountMark {
  /** Rango del tramo configurado, p. ej. «$500.000 – $5.000.000». */
  rangeLabel: string
  /** ¿La sesión tiene el permiso que exige el tramo? */
  allowed: boolean
}

/**
 * «Monto alto» (D36 del plan de mitigación): el monto cae en un tramo configurado en
 * `/admin/parametros/compras` que exige un permiso MÁS ALLÁ del que el flujo ya pide. Un tramo
 * que exige lo mismo que el flujo no escala nada —no distingue una compra de otra—, así que no
 * marca. No hay un umbral nuevo: lo que gerencia ya configuró es lo que se marca, y es la misma
 * regla (`tierForAmount`) que después aplica la aprobación.
 */
export function highAmountMark(
  tiers: readonly ApprovalTier[],
  requestType: string,
  amountClp: number | null,
  permissions: readonly string[],
): HighAmountMark | null {
  if (amountClp === null) return null
  const tier = tierForAmount(tiers, requestType, amountClp)
  if (!tier || tier.requiredPermission === approvalFlowPermission(requestType)) return null
  return { rangeLabel: approvalTierRangeLabel(tier), allowed: permissions.includes(tier.requiredPermission) }
}

/**
 * La marca que gobierna una solicitud con varias cotizaciones: la que quien mira NO puede aprobar (`allowed: false`), si
 * la hay; si no, la primera. Así «necesitas otro permiso» no se esconde detrás de una cotización más barata.
 */
export function mostRestrictiveHighAmountMark(marks: readonly (HighAmountMark | null)[]): HighAmountMark | null {
  return marks.find((mark) => mark && !mark.allowed) ?? marks.find(Boolean) ?? null
}

/** ¿Hay algún tramo activo que pueda gobernar este tipo? Distingue «sin matriz» de «no sé el monto». */
export async function hasActiveTiersFor(requestType: string, client: SettingsClient = db): Promise<boolean> {
  const [row] = await client
    .select({ id: approvalTiers.id })
    .from(approvalTiers)
    .where(and(eq(approvalTiers.active, true), or(eq(approvalTiers.requestType, requestType), eq(approvalTiers.requestType, "*"))))
    .limit(1)
  return !!row
}

/** Veredicto de la matriz. `auditTier` es lo que queda en la bitácora. */
export interface ApprovalDecision {
  allowed: boolean
  /** Tramo que gobierna el monto, o null si la matriz no aplica. */
  tier: ApprovalTier | null
  /**
   * Etiqueta para la auditoría: el id del tramo, `"none"` (no hay matriz para
   * este tipo) o `"unknown"` (hay matriz pero el monto no es estimable).
   */
  auditTier: string
  /** Mensaje para el usuario cuando `allowed` es false. */
  message?: string
}

/**
 * Resuelve el tramo vigente para `(requestType, amount)`.
 *
 * `amount` nulo, no numérico o negativo = monto desconocido: no se resuelve tramo
 * y la decisión es la de siempre (el permiso del flujo).
 */
export async function resolveApprovalTier(
  requestType: string,
  amountClp: number | null | undefined,
  client: SettingsClient = db,
): Promise<ApprovalDecision> {
  if (amountClp === null || amountClp === undefined || !Number.isFinite(amountClp) || amountClp < 0) {
    return {
      allowed: true,
      tier: null,
      auditTier: await hasActiveTiersFor(requestType, client) ? "unknown" : "none",
    }
  }
  const tier = tierForAmount(await listActiveTiersFor(requestType, client), requestType, amountClp)
  return tier ? { allowed: true, tier, auditTier: tier.id } : { allowed: true, tier: null, auditTier: "none" }
}

/**
 * Mensaje de rechazo de un tramo. Vive aquí y no en la acción para que la
 * aprobación individual y la masiva digan exactamente lo mismo.
 */
export function approvalTierDeniedMessage(requestType: string, amountClp: number, tier: ApprovalTier): string {
  const label = APPROVAL_TIER_PERMISSION_OPTIONS.find((option) => option.value === tier.requiredPermission)?.label
    ?? tier.requiredPermission
  return `Aprobar ${formatCLP(amountClp)} en ${approvalTierRequestTypeLabel(requestType).toLowerCase()} exige el permiso «${label}» (tramo ${approvalTierRangeLabel(tier)}). Pídeselo a un administrador.`
}

/**
 * ¿Puede esta sesión aprobar `amountClp` en `requestType`?
 *
 * El permiso del flujo ya lo exigió la acción; esto suma el del tramo. Un tramo
 * sin permiso requerido no existe (la columna es obligatoria), así que aquí sólo
 * hay dos salidas: calza un tramo y la persona tiene su permiso, o no calza
 * ninguno y la matriz no opina.
 */
export async function assertApprovalAllowed(
  session: Pick<Session, "user"> | null | undefined,
  requestType: string,
  amountClp: number | null | undefined,
  client: SettingsClient = db,
): Promise<ApprovalDecision> {
  const decision = await resolveApprovalTier(requestType, amountClp, client)
  if (!decision.tier) return decision

  const permissions = (session?.user?.permissions ?? []) as readonly string[]
  if (permissions.includes(decision.tier.requiredPermission)) return decision

  return {
    ...decision,
    allowed: false,
    message: approvalTierDeniedMessage(
      requestType,
      amountClp ?? 0,
      decision.tier,
    ),
  }
}

/**
 * Constancia en la bitácora de qué tramo gobernó —o no pudo gobernar— una
 * aprobación.
 *
 * Se escribe sólo en los dos casos que después no se podrían explicar: un
 * rechazo por tramo (alguien lo intentó sin el permiso) y un monto no estimable
 * con matriz configurada (`approvalTier: "unknown"`: la aprobación siguió con el
 * permiso de siempre). Una aprobación sin matriz no agrega ruido — el servicio
 * de ítems ya audita el cambio.
 */
export async function recordApprovalTierAudit(
  actor: SettingsActor,
  context: {
    entityId: string
    entityCode?: string | null
    requestId: string
    worksiteId: string
    requestType: string
    amountClp: number | null
    blocked?: boolean
  },
  decision: ApprovalDecision,
  client?: SettingsClient,
): Promise<void> {
  if (!context.blocked && decision.auditTier === "none") return
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "update",
    entityType: "purchase_request_item",
    entityId: context.entityId,
    entityCode: context.entityCode ?? undefined,
    worksiteId: context.worksiteId,
    newState: {
      // Cualquier valor distinto de "none"/"unknown" es el id del tramo.
      approvalTier: decision.auditTier,
      requestType: context.requestType,
      requestId: context.requestId,
      amountClp: context.amountClp,
      requiredPermission: decision.tier?.requiredPermission ?? null,
      ...(context.blocked ? { blocked: true, reason: decision.message } : {}),
    },
  }, client)
}

// ── CRUD ─────────────────────────────────────────────────────────────────────
const ISO_AMOUNT_MAX = 999_999_999_999

function assertRequestType(value: string): string {
  const requestType = value.trim()
  if (!(APPROVAL_TIER_REQUEST_TYPES as readonly string[]).includes(requestType)) {
    throw new Error("El tipo del tramo debe ser Repuestos, Servicios o Todos (*)")
  }
  return requestType
}

function assertPermission(value: string): string {
  const permission = value.trim()
  if (!permission) throw new Error("El tramo debe indicar el permiso requerido")
  if (!ALLOWED_TIER_PERMISSIONS.has(permission)) {
    throw new Error("El permiso requerido debe ser uno de los permisos de aprobación disponibles")
  }
  return permission
}

function assertAmount(label: string, value: number): number {
  if (!Number.isFinite(value) || !Number.isInteger(value)) throw new Error(`${label} debe ser un monto entero en pesos`)
  if (value < 0) throw new Error(`${label} no puede ser negativo`)
  if (value > ISO_AMOUNT_MAX) throw new Error(`${label} supera el máximo admitido`)
  return value
}

/**
 * Rechaza un tramo activo que se solape con otro activo del mismo tipo, o con
 * uno del comodín `*` (y viceversa). `ignoreId` deja validar una edición sin que
 * el tramo choque consigo mismo.
 */
async function assertNoOverlap(
  candidate: { requestType: string; minAmountClp: number; maxAmountClp: number | null },
  ignoreId: string | null,
  client: SettingsClient,
): Promise<void> {
  // Un tramo del comodín `*` choca con los de cualquier tipo; uno específico
  // choca con los suyos y con el comodín.
  const typeCondition = candidate.requestType === "*"
    ? undefined
    : or(eq(approvalTiers.requestType, candidate.requestType), eq(approvalTiers.requestType, "*"))
  const others = await client
    .select()
    .from(approvalTiers)
    .where(typeCondition ? and(eq(approvalTiers.active, true), typeCondition) : eq(approvalTiers.active, true))
  const candidateMax = candidate.maxAmountClp ?? Number.POSITIVE_INFINITY
  for (const row of others) {
    if (ignoreId && row.id === ignoreId) continue
    const otherMax = row.maxAmountClp === null ? Number.POSITIVE_INFINITY : Number(row.maxAmountClp)
    if (candidate.minAmountClp <= otherMax && Number(row.minAmountClp) <= candidateMax) {
      throw new Error(
        `El tramo se solapa con otro activo (${approvalTierRequestTypeLabel(row.requestType)} · ${approvalTierRangeLabel({
          minAmountClp: Number(row.minAmountClp),
          maxAmountClp: row.maxAmountClp === null ? null : Number(row.maxAmountClp),
        })}). Ajusta los montos o desactiva el otro tramo.`,
      )
    }
  }
}

export async function createApprovalTier(
  input: ApprovalTierInput,
  actor: SettingsActor,
  client: SettingsClient = db,
): Promise<ApprovalTier> {
  const requestType = assertRequestType(input.requestType)
  const requiredPermission = assertPermission(input.requiredPermission)
  const minAmountClp = assertAmount("El monto desde", input.minAmountClp)
  const maxAmountClp = input.maxAmountClp === null ? null : assertAmount("El monto hasta", input.maxAmountClp)
  if (maxAmountClp !== null && maxAmountClp < minAmountClp) {
    throw new Error("El monto hasta no puede ser menor que el monto desde")
  }
  const active = input.active ?? true
  if (active) await assertNoOverlap({ requestType, minAmountClp, maxAmountClp }, null, client)

  const id = `tier-${nanoid()}`
  const now = new Date().toISOString()
  await client.insert(approvalTiers).values({
    id,
    requestType,
    minAmountClp,
    maxAmountClp,
    requiredPermission,
    active,
    createdAt: now,
    updatedAt: now,
  })
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "create",
    entityType: "approval_tier",
    entityId: id,
    newState: { requestType, minAmountClp, maxAmountClp, requiredPermission, active },
  }, client)

  return { id, requestType, minAmountClp, maxAmountClp, requiredPermission, active, createdAt: now, updatedAt: now }
}

export async function updateApprovalTier(
  id: string,
  input: ApprovalTierInput,
  actor: SettingsActor,
  client: SettingsClient = db,
): Promise<ApprovalTier> {
  const [before] = await client.select().from(approvalTiers).where(eq(approvalTiers.id, id)).limit(1)
  if (!before) throw new Error("El tramo no existe")

  const requestType = assertRequestType(input.requestType)
  const requiredPermission = assertPermission(input.requiredPermission)
  const minAmountClp = assertAmount("El monto desde", input.minAmountClp)
  const maxAmountClp = input.maxAmountClp === null ? null : assertAmount("El monto hasta", input.maxAmountClp)
  if (maxAmountClp !== null && maxAmountClp < minAmountClp) {
    throw new Error("El monto hasta no puede ser menor que el monto desde")
  }
  const active = input.active ?? before.active
  if (active) await assertNoOverlap({ requestType, minAmountClp, maxAmountClp }, id, client)

  const now = new Date().toISOString()
  await client
    .update(approvalTiers)
    .set({ requestType, minAmountClp, maxAmountClp, requiredPermission, active, updatedAt: now })
    .where(eq(approvalTiers.id, id))
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "update",
    entityType: "approval_tier",
    entityId: id,
    oldState: {
      requestType: before.requestType,
      minAmountClp: Number(before.minAmountClp),
      maxAmountClp: before.maxAmountClp === null ? null : Number(before.maxAmountClp),
      requiredPermission: before.requiredPermission,
      active: before.active,
    },
    newState: { requestType, minAmountClp, maxAmountClp, requiredPermission, active },
  }, client)

  return { id, requestType, minAmountClp, maxAmountClp, requiredPermission, active, createdAt: before.createdAt, updatedAt: now }
}

/** Apagar un tramo no lo borra: la auditoría lo conserva y se puede reactivar. */
export async function setApprovalTierActive(
  id: string,
  active: boolean,
  actor: SettingsActor,
  client: SettingsClient = db,
): Promise<ApprovalTier> {
  const [before] = await client.select().from(approvalTiers).where(eq(approvalTiers.id, id)).limit(1)
  if (!before) throw new Error("El tramo no existe")
  if (before.active === active) return rowToTier(before)

  if (active) {
    await assertNoOverlap({
      requestType: before.requestType,
      minAmountClp: Number(before.minAmountClp),
      maxAmountClp: before.maxAmountClp === null ? null : Number(before.maxAmountClp),
    }, id, client)
  }

  const now = new Date().toISOString()
  await client.update(approvalTiers).set({ active, updatedAt: now }).where(eq(approvalTiers.id, id))
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "update",
    entityType: "approval_tier",
    entityId: id,
    oldState: { active: before.active },
    newState: { active },
  }, client)
  return { ...rowToTier(before), active, updatedAt: now }
}

export async function deleteApprovalTier(
  id: string,
  actor: SettingsActor,
  client: SettingsClient = db,
): Promise<void> {
  const [before] = await client.select().from(approvalTiers).where(eq(approvalTiers.id, id)).limit(1)
  if (!before) throw new Error("El tramo no existe")
  await client.delete(approvalTiers).where(eq(approvalTiers.id, id))
  await recordAudit({
    userId: actor.userId,
    userEmail: actor.userEmail,
    action: "delete",
    entityType: "approval_tier",
    entityId: id,
    oldState: {
      id: before.id,
      requestType: before.requestType,
      minAmountClp: before.minAmountClp,
      maxAmountClp: before.maxAmountClp,
      requiredPermission: before.requiredPermission,
      active: before.active,
    },
  }, client)
}

/**
 * Los permisos de la matriz como valor de `Permission` (union del registry). El
 * catálogo de arriba es la fuente; esto evita `as Permission` regado por el
 * código cuando hay que comprobar pertenencia.
 */
export function isApprovalTierPermission(permission: string): permission is Permission {
  return ALLOWED_TIER_PERMISSIONS.has(permission)
}
