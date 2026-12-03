/**
 * Piezas comunes de la actualización a la planilla consolidada: candado y transacción, el actor, el estado de las 10 pautas en la
 * base (publicado y borrador), los puntos por id y la bitácora de la última aplicación. La aplicación y la reversión las usan.
 */
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm"
import type { DB, Tx } from "@/db"
import { auditLog, mantBrands, mantScheduleItems, mantSchedules, users } from "@/db/schema"
import type { MantEquipmentFeature } from "@/lib/mantencion/features"
import { parseMantEquipmentFeatures } from "@/lib/mantencion/features"
import { nameKey } from "@/lib/mantencion/normalize"
import type { MantScheduleSnapshot } from "@/lib/mantencion/types"
import { scheduleDraftDiff } from "../schedule-draft"
import { getScheduleSnapshot } from "../schedule-versions"
import type { ConsolidadaInforme, ConsolidadaEstado, ConsolidadaModo } from "./consolidada-report"
import type { NoEsperada } from "./consolidada-diff"

/** Candado de asesor de esta carga (distinto del de las matrices de 2026-12, para no esperarse entre sí sin necesidad). */
export const CONSOLIDADA_LOCK = "mant-consolidada-2026-12"
/** Entidad de la fila resumen en la bitácora: una por aplicación y una por reversión. */
export const CONSOLIDADA_ENTITY = "mant_schedule_consolidada"
export const CONSOLIDADA_ENTITY_ID = "pautas-consolidadas-2026-12"
export const CONSOLIDADA_ENTITY_LABEL = "Pautas de mantención consolidadas 2026-12"
export const CONSOLIDADA_REASON = "Pautas consolidadas 2026-12"
export const CONSOLIDADA_FEATURES_REASON = "Combustible de H-4 y H-17 según las pautas consolidadas 2026-12 (por confirmar; jefatura lo confirma)"

/**
 * N5: H-4 y H-17 no tenían gas ni diésel marcados; sin eso no ven los puntos de combustible de su pauta. Se marcan ambos hasta que
 * jefatura confirme (decisión de Alejandro, 2026-12-03). Sólo suma: las demás características se conservan.
 */
export const N5_CARACTERISTICAS: ReadonlyArray<{ codigo: string; agregar: MantEquipmentFeature[] }> = [
  { codigo: "H-4", agregar: ["gas", "diesel"] },
  { codigo: "H-17", agregar: ["gas", "diesel"] },
]

/** Estado de un punto tal como lo guarda la base; la reversión lo restaura. */
export interface EstadoBase {
  isActive: boolean
  requires: string[]
  detail: string | null
}

export interface PuntoEnBase extends EstadoBase {
  itemId: string
  scheduleId: string
  name: string
}

/** Un punto que la aplicación cambió: estado antes y después, con su id, para restaurarlo. */
export interface RegistroPunto {
  pauta: string
  scheduleId: string
  itemId: string
  itemKey: string
  name: string
  antes: EstadoBase
  despues: EstadoBase
}

/** Lo que escribió una aplicación. Vive en la fila resumen de la bitácora (`newState.registro`) y la reversión lo usa. */
export interface RegistroConsolidada {
  sha256: string
  desactivar: RegistroPunto[]
  condicion: RegistroPunto[]
  caracteristicas: Array<{ vehicleId: string; codigo: string; agregadas: MantEquipmentFeature[] }>
  publicaciones: Array<{ pauta: string; scheduleId: string; version: number }>
}

/** Señal para deshacer la transacción sin tratarla como error: simulación, o carga bloqueada por diferencias no esperadas. */
export class RollbackConsolidada extends Error {
  constructor(readonly informe: ConsolidadaInforme) {
    super("deshacer")
  }
}

/** Clave de un punto dentro de una pauta: nombre de la pauta de producción + clave del punto. */
export const claveDePunto = (pauta: string, itemKey: string) => `${pauta}\u0000${itemKey}`

/**
 * Ejecuta `trabajo` en UNA transacción con candado de asesor y candado de tabla sobre las pautas, los ítems y los perfiles. Si
 * `deshacer` (simulación) o el informe queda bloqueado, la transacción se revierte: no queda nada escrito.
 */
export async function enTransaccion(
  client: DB,
  deshacer: boolean,
  trabajo: (tx: Tx) => Promise<ConsolidadaInforme>,
): Promise<ConsolidadaInforme> {
  try {
    return await client.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${CONSOLIDADA_LOCK}))`)
      await tx.execute(sql`LOCK TABLE mant_schedules, mant_schedule_items, mant_equipment_profiles IN SHARE ROW EXCLUSIVE MODE`)
      const informe = await trabajo(tx)
      if (deshacer || informe.estado === "bloqueada") throw new RollbackConsolidada(informe)
      return informe
    })
  } catch (error) {
    if (error instanceof RollbackConsolidada) return error.informe
    throw error
  }
}

export interface ActorConsolidada {
  id: string
  email: string
}

export async function loadActorConsolidada(client: Pick<Tx, "select">, email: string): Promise<ActorConsolidada> {
  const [actor] = await client.select({ id: users.id, email: users.email }).from(users)
    .where(and(eq(users.email, email), eq(users.isActive, true))).limit(1)
  if (!actor) throw new Error(`No hay un usuario activo con el correo ${email}.`)
  return { id: actor.id, email: actor.email }
}

/** Última fila resumen de la bitácora (aplicación o reversión), o null si nunca se aplicó. */
export interface EntradaBitacora {
  action: string
  newState: Record<string, unknown>
  createdAt: string
}

export async function ultimaEntrada(client: Pick<Tx, "select">): Promise<EntradaBitacora | null> {
  const [row] = await client.select({ action: auditLog.action, newState: auditLog.newState, createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(eq(auditLog.entityType, CONSOLIDADA_ENTITY))
    .orderBy(desc(auditLog.createdAt))
    .limit(1)
  if (!row) return null
  return { action: row.action, newState: row.newState ? (JSON.parse(row.newState) as Record<string, unknown>) : {}, createdAt: row.createdAt }
}

/** Fecha de la última APLICACIÓN (no de una reversión), para el informe. */
export async function ultimaAplicacionFecha(client: Pick<Tx, "select">): Promise<string | null> {
  const [row] = await client.select({ createdAt: auditLog.createdAt }).from(auditLog)
    .where(and(eq(auditLog.entityType, CONSOLIDADA_ENTITY), eq(auditLog.action, "update")))
    .orderBy(desc(auditLog.createdAt))
    .limit(1)
  return row?.createdAt ?? null
}

/** Estado de las pautas de producción que toca la planilla: id, versión publicada, borrador sucio y marcas (id → nombre). */
export interface EstadoPautas {
  ids: Map<string, string>
  publicadas: Map<string, MantScheduleSnapshot | null>
  borrador: Set<string>
  brandNames: Map<string, string>
}

export async function cargarEstadoPautas(client: Tx, nombres: readonly string[]): Promise<EstadoPautas> {
  const rows = await client.select({ id: mantSchedules.id, name: mantSchedules.name, version: mantSchedules.version })
    .from(mantSchedules).where(isNull(mantSchedules.deletedAt))
  const porClave = new Map(rows.map((row) => [nameKey(row.name), row]))
  const ids = new Map<string, string>()
  const publicadas = new Map<string, MantScheduleSnapshot | null>()
  const borrador = new Set<string>()
  for (const nombre of nombres) {
    const row = porClave.get(nameKey(nombre))
    if (!row) continue
    ids.set(nombre, row.id)
    publicadas.set(nombre, await getScheduleSnapshot(row.id, row.version, client))
    if ((await scheduleDraftDiff(row.id, client)).dirty) borrador.add(nombre)
  }
  const brands = await client.select({ id: mantBrands.id, name: mantBrands.name }).from(mantBrands)
  return { ids, publicadas, borrador, brandNames: new Map(brands.map((brand) => [brand.id, brand.name])) }
}

/** Puntos de las pautas dadas, por clave `claveDePunto` (la pauta se pasa por nombre de producción). */
export async function cargarPuntos(client: Tx, scheduleIds: ReadonlyMap<string, string>): Promise<Map<string, PuntoEnBase>> {
  const nombrePorId = new Map([...scheduleIds].map(([nombre, id]) => [id, nombre]))
  const out = new Map<string, PuntoEnBase>()
  if (nombrePorId.size === 0) return out
  const rows = await client.select({
    id: mantScheduleItems.id, scheduleId: mantScheduleItems.scheduleId, itemKey: mantScheduleItems.itemKey, name: mantScheduleItems.name,
    isActive: mantScheduleItems.isActive, requires: mantScheduleItems.requires, detail: mantScheduleItems.detail,
  }).from(mantScheduleItems).where(inArray(mantScheduleItems.scheduleId, [...nombrePorId.keys()]))
  for (const row of rows) {
    const pauta = nombrePorId.get(row.scheduleId)
    if (!pauta) continue
    out.set(claveDePunto(pauta, row.itemKey), {
      itemId: row.id, scheduleId: row.scheduleId, name: row.name, isActive: row.isActive, requires: [...row.requires], detail: row.detail ?? null,
    })
  }
  return out
}

/** Las características en el orden del catálogo; un valor fuera de catálogo detiene la escritura (no se descarta en silencio). */
export function ordenCatalogo(values: readonly string[]): MantEquipmentFeature[] {
  const parsed = parseMantEquipmentFeatures(values)
  if (!parsed.ok) throw new Error(parsed.message)
  return parsed.features
}

export interface InformeBase {
  modo: ConsolidadaModo
  actor: string
  sha256: string
  noEsperadas?: NoEsperada[]
  ultimaAplicacion?: string | null
}

/** Informe vacío con la cabecera de la corrida. Quien llama completa las listas. */
export function informeVacio(base: InformeBase, estado: ConsolidadaEstado): ConsolidadaInforme {
  return {
    modo: base.modo,
    estado,
    actor: base.actor,
    sha256: base.sha256,
    errores: [],
    noEsperadas: base.noEsperadas ?? [],
    desactivar: [],
    condicion: [],
    caracteristicas: [],
    restituidos: [],
    pautas: [],
    noCargadas: { total: 0, porPauta: [] },
    sinCambio: 0,
    cambios: 0,
    ultimaAplicacion: base.ultimaAplicacion ?? null,
  }
}
