/**
 * Actualiza las 10 pautas de producción a la planilla consolidada (2026-12): E1 (desactivar cam-15.3 y cam-15.6), E2 (condición
 * «Solo aljibe / recolector» en 6.5, 15.1, 15.2, 15.4 y 15.5) y N5 (gas y diésel en H-4 y H-17). Todo sobre los MISMOS ids, en
 * UNA transacción con candado (`consolidada-tx.ts`).
 *
 * - Validación antes de tocar nada: si la planilla no pasa `validateConsolidada`, no se consulta producción.
 * - Diferencias no esperadas (`noEsperadas`): la carga no escribe; el informe dice qué punto y por qué.
 * - Escribe sólo lo que el diff clasificó como esperado. Cada punto deja auditoría con su valor anterior y el nuevo; cada equipo, la
 *   suya (`setEquipmentFeaturesTx` deja historia). Cada pauta tocada se publica como versión nueva (`publishScheduleVersion`).
 * - Una fila resumen `mant_schedule_consolidada` con el actor, el SHA-256 y el registro completo (la reversión lo lee). Sólo se
 *   escribe si hubo cambios: una segunda corrida no deja nada.
 * - Simulación: corre lo mismo y se deshace con un rollback explícito.
 */
import { eq } from "drizzle-orm"
import type { DB, Tx } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantEquipmentProfiles, mantScheduleItems } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { equipmentCodeKey } from "@/lib/mantencion/equipment-identity"
import { MANT_EQUIPMENT_FEATURES, mantRequiresText, type MantEquipmentFeature } from "@/lib/mantencion/features"
import { setEquipmentFeaturesTx } from "../equipment/features"
import type { MantActor } from "../equipment-history"
import { publishScheduleVersion } from "../schedule-versions"
import { diffConsolidada, type ConsolidadaDiff, type NoEsperada } from "./consolidada-diff"
import { PAUTAS_OBJETIVO } from "./consolidada-expected"
import { revertConsolidada } from "./consolidada-revert"
import { validateConsolidada, type ConsolidadaSource } from "./consolidada-source"
import type { ConsolidadaInforme, ConsolidadaModo, ConsolidadaPautaInforme, ConsolidadaEstado } from "./consolidada-report"
import {
  CONSOLIDADA_ENTITY, CONSOLIDADA_ENTITY_ID, CONSOLIDADA_ENTITY_LABEL, CONSOLIDADA_FEATURES_REASON, CONSOLIDADA_REASON, N5_CARACTERISTICAS,
  cargarEstadoPautas, cargarPuntos, claveDePunto, enTransaccion, informeVacio, loadActorConsolidada, ordenCatalogo, ultimaAplicacionFecha,
  type ActorConsolidada, type EstadoBase, type PuntoEnBase, type RegistroConsolidada,
} from "./consolidada-tx"

export interface ApplyConsolidadaOptions {
  actorEmail: string
  /** true: corre todo y se deshace; el informe es el mismo que daría la aplicación. */
  dryRun: boolean
  /** Revierte la última aplicación registrada en la bitácora (no necesita la planilla). */
  revert?: boolean
  /** Planilla leída y validable (`readConsolidadaXlsx`, `--source-json` o la fuente embebida). */
  source?: ConsolidadaSource
}

interface CaracteristicaPlan {
  vehicleId: string
  codigo: string
  actuales: MantEquipmentFeature[]
  agregar: MantEquipmentFeature[]
  siguientes: MantEquipmentFeature[]
}

interface Planes {
  diff: ConsolidadaDiff
  ids: Map<string, string>
  puntos: Map<string, PuntoEnBase>
  caracteristicas: CaracteristicaPlan[]
  noEsperadas: NoEsperada[]
}

/** N5: los equipos de la decisión deben existir, ser únicos, estar activos, tener ficha y ser grúa horquilla. Si no, es una diferencia. */
async function planearCaracteristicas(tx: Tx): Promise<{ cambios: CaracteristicaPlan[]; problemas: NoEsperada[] }> {
  const rows = await tx.select({
    vehicleId: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, isActive: fuelVehicles.isActive,
    typeSlug: fuelEquipmentTypes.slug, perfil: mantEquipmentProfiles.vehicleId, features: mantEquipmentProfiles.features,
  }).from(fuelVehicles)
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .leftJoin(mantEquipmentProfiles, eq(mantEquipmentProfiles.vehicleId, fuelVehicles.id))
  const cambios: CaracteristicaPlan[] = []
  const problemas: NoEsperada[] = []
  for (const decision of N5_CARACTERISTICAS) {
    const problema = (caso: string) => problemas.push({ pauta: "—", itemKey: null, tipo: "caracteristica", caso: `${decision.codigo}: ${caso}` })
    const hallados = rows.filter((row) => equipmentCodeKey(row.code ?? row.plate) === equipmentCodeKey(decision.codigo))
    if (hallados.length !== 1) {
      problema(`hay ${hallados.length} equipos con ese código; se esperaba uno. No se marcan características`)
      continue
    }
    const row = hallados[0]!
    if (!row.isActive) { problema("está dado de baja: no se marcan sus características"); continue }
    if (!row.perfil) { problema("no tiene ficha de Mantención: no se marcan sus características"); continue }
    if (row.typeSlug !== "grua_horquilla") { problema(`es de tipo «${row.typeSlug}», no grúa horquilla`); continue }
    const actuales = (row.features ?? []) as MantEquipmentFeature[]
    const agregar = decision.agregar.filter((feature) => !actuales.includes(feature))
    if (agregar.length === 0) continue
    cambios.push({
      vehicleId: row.vehicleId, codigo: decision.codigo, actuales, agregar,
      siguientes: MANT_EQUIPMENT_FEATURES.filter((feature) => actuales.includes(feature) || agregar.includes(feature)),
    })
  }
  return { cambios, problemas }
}

/** Plan completo, sin escribir: diff contra lo publicado, puntos por id, y características. */
async function planificar(tx: Tx, source: ConsolidadaSource): Promise<Planes> {
  const estado = await cargarEstadoPautas(tx, PAUTAS_OBJETIVO)
  const diff = diffConsolidada({ source, published: estado.publicadas, brandNames: estado.brandNames, borrador: estado.borrador })
  const puntos = await cargarPuntos(tx, estado.ids)
  const noEsperadas: NoEsperada[] = [...diff.noEsperadas]
  for (const cambio of [...diff.desactivar, ...diff.condicion]) {
    if (!puntos.has(claveDePunto(cambio.pauta, cambio.itemKey))) {
      noEsperadas.push({ pauta: cambio.pauta, itemKey: cambio.itemKey, tipo: "sobrante", caso: `el punto ${cambio.itemKey} no está en la base` })
    }
  }
  const { cambios, problemas } = await planearCaracteristicas(tx)
  return { diff, ids: estado.ids, puntos, caracteristicas: cambios, noEsperadas: [...noEsperadas, ...problemas] }
}

async function auditarPunto(tx: Tx, actor: ActorConsolidada, pauta: string, scheduleId: string, itemKey: string, name: string,
  antes: EstadoBase, despues: EstadoBase, cambio: string) {
  await recordAudit({
    userId: actor.id, userEmail: actor.email, action: "update", entityType: "mant_schedule", entityId: scheduleId, entityCode: pauta,
    oldState: { item: itemKey, nombre: name, ...antes },
    newState: { change: cambio, item: itemKey, nombre: name, ...despues },
    reason: CONSOLIDADA_REASON,
  }, tx)
}

/** Escribe el plan (ya validado) en la transacción. Devuelve el registro que va a la bitácora. */
async function escribir(tx: Tx, planes: Planes, actor: ActorConsolidada, source: ConsolidadaSource): Promise<RegistroConsolidada> {
  const mantActor: MantActor = { userId: actor.id, email: actor.email }
  const ahora = new Date().toISOString()
  const registro: RegistroConsolidada = { sha256: source.sha256, desactivar: [], condicion: [], caracteristicas: [], publicaciones: [] }
  const tocadas = new Set<string>()

  for (const cambio of planes.diff.desactivar) {
    const punto = planes.puntos.get(claveDePunto(cambio.pauta, cambio.itemKey))!
    const antes: EstadoBase = { isActive: true, requires: punto.requires, detail: punto.detail }
    const despues: EstadoBase = { ...antes, isActive: false }
    await tx.update(mantScheduleItems).set({ isActive: false, updatedAt: ahora }).where(eq(mantScheduleItems.id, punto.itemId))
    registro.desactivar.push({ pauta: cambio.pauta, scheduleId: punto.scheduleId, itemId: punto.itemId, itemKey: cambio.itemKey, name: punto.name, antes, despues })
    await auditarPunto(tx, actor, cambio.pauta, punto.scheduleId, cambio.itemKey, punto.name, antes, despues, `Punto quitado: «${punto.name}»`)
    tocadas.add(cambio.pauta)
  }

  for (const cambio of planes.diff.condicion) {
    const punto = planes.puntos.get(claveDePunto(cambio.pauta, cambio.itemKey))!
    const antes: EstadoBase = { isActive: true, requires: punto.requires, detail: punto.detail }
    const requires = ordenCatalogo(cambio.despues.requires)
    const despues: EstadoBase = { isActive: true, requires, detail: cambio.despues.detail }
    await tx.update(mantScheduleItems).set({ requires, detail: despues.detail, updatedAt: ahora }).where(eq(mantScheduleItems.id, punto.itemId))
    registro.condicion.push({ pauta: cambio.pauta, scheduleId: punto.scheduleId, itemId: punto.itemId, itemKey: cambio.itemKey, name: punto.name, antes, despues })
    await auditarPunto(tx, actor, cambio.pauta, punto.scheduleId, cambio.itemKey, punto.name, antes, despues,
      `Condición de «${punto.name}»: ${mantRequiresText(requires) || "aplica siempre"}${despues.detail ? ` · detalle «${despues.detail}»` : ""}`)
    tocadas.add(cambio.pauta)
  }

  for (const pauta of PAUTAS_OBJETIVO.filter((nombre) => tocadas.has(nombre))) {
    const scheduleId = planes.ids.get(pauta)!
    const quitados = registro.desactivar.filter((item) => item.pauta === pauta).length
    const condiciones = registro.condicion.filter((item) => item.pauta === pauta).length
    const version = await publishScheduleVersion(tx, {
      scheduleId, userId: actor.id,
      summary: `Pautas consolidadas 2026-12 (SHA-256 ${source.sha256.slice(0, 12)}…): ${quitados} punto(s) quitado(s), ${condiciones} condición(es) corregida(s)`,
    })
    registro.publicaciones.push({ pauta, scheduleId, version })
  }

  for (const cambio of planes.caracteristicas) {
    const result = await setEquipmentFeaturesTx(tx, mantActor, { vehicleId: cambio.vehicleId, features: cambio.siguientes, reason: CONSOLIDADA_FEATURES_REASON })
    if (!result.ok) throw new Error(`Carga abortada en características, fila ${cambio.codigo}: ${result.message}. La transacción se deshizo: no se escribió nada.`)
    if (!result.data.changed) {
      throw new Error(`Carga abortada en características, fila ${cambio.codigo}: el plan decía que cambiaban y la base ya las tenía. La transacción se deshizo: no se escribió nada.`)
    }
    registro.caracteristicas.push({ vehicleId: cambio.vehicleId, codigo: cambio.codigo, agregadas: cambio.agregar })
  }

  await recordAudit({
    userId: actor.id, userEmail: actor.email, action: "update", entityType: CONSOLIDADA_ENTITY, entityId: CONSOLIDADA_ENTITY_ID,
    entityCode: CONSOLIDADA_ENTITY_LABEL,
    newState: {
      sha256: source.sha256, actor: actor.email,
      conteos: { desactivar: registro.desactivar.length, condicion: registro.condicion.length, caracteristicas: registro.caracteristicas.length, publicaciones: registro.publicaciones.length },
      registro,
    },
    reason: `Actualización a la planilla consolidada 2026-12 (SHA-256 ${source.sha256})`,
  }, tx)
  return registro
}

/** Informe de una corrida: cabecera, listas del diff, y las cifras por pauta. */
function informeDe(
  base: { modo: ConsolidadaModo; actor: string; sha256: string; ultimaAplicacion: string | null },
  planes: Planes,
  estado: ConsolidadaEstado,
  publicaciones: Array<{ pauta: string; version: number }>,
): ConsolidadaInforme {
  const d = planes.diff
  const pautas: ConsolidadaPautaInforme[] = d.pautas.map((pauta) => ({
    pauta: pauta.pauta, desactivar: pauta.desactivar, condicion: pauta.condicion, noEsperadas: pauta.noEsperadas, sinCambio: pauta.sinCambio,
    versionNueva: publicaciones.find((item) => item.pauta === pauta.pauta)?.version ?? null,
  }))
  const porPauta = new Map<string, { pauta: string; nivel: string; cantidad: number }>()
  for (const fila of d.noCargadas) {
    const clave = `${fila.pauta}\u0000${fila.nivel}`
    const actual = porPauta.get(clave) ?? { pauta: fila.pauta, nivel: fila.nivel, cantidad: 0 }
    actual.cantidad += 1
    porPauta.set(clave, actual)
  }
  return {
    ...informeVacio({ ...base, noEsperadas: planes.noEsperadas }, estado),
    desactivar: d.desactivar,
    condicion: d.condicion,
    caracteristicas: planes.caracteristicas.map((item) => ({ codigo: item.codigo, agregar: item.agregar, antes: item.actuales, despues: item.siguientes })),
    pautas,
    noCargadas: { total: d.noCargadas.length, porPauta: [...porPauta.values()] },
    sinCambio: d.sinCambio,
    cambios: d.desactivar.length + d.condicion.length + planes.caracteristicas.length,
  }
}

/**
 * Aplica (o simula) la planilla consolidada, o revierte la última aplicación con `revert`. Devuelve el informe; con errores de la
 * planilla o diferencias no esperadas, no escribe nada y lo dice en `estado`.
 */
export async function applyConsolidada(client: DB, options: ApplyConsolidadaOptions): Promise<ConsolidadaInforme> {
  const actorEmail = options.actorEmail.trim()
  if (!actorEmail) throw new Error("Falta el correo del actor (--actor).")
  if (options.revert) return revertConsolidada(client, { actorEmail, dryRun: options.dryRun })
  const source = options.source
  if (!source) throw new Error("Falta la planilla: indica --source, --source-json o la fuente embebida.")
  const modo: ConsolidadaModo = options.dryRun ? "simulacion" : "aplicacion"
  const errores = validateConsolidada(source)
  if (errores.length > 0) return { ...informeVacio({ modo, actor: actorEmail, sha256: source.sha256 }, "invalida"), errores }

  return enTransaccion(client, options.dryRun, async (tx) => {
    const actor = await loadActorConsolidada(tx, actorEmail)
    const base = { modo, actor: actor.email, sha256: source.sha256, ultimaAplicacion: await ultimaAplicacionFecha(tx) }
    const planes = await planificar(tx, source)
    if (planes.noEsperadas.length > 0) return informeDe(base, planes, "bloqueada", [])
    const cambios = planes.diff.desactivar.length + planes.diff.condicion.length + planes.caracteristicas.length
    if (cambios === 0) return informeDe(base, planes, "al_dia", [])
    const registro = await escribir(tx, planes, actor, source)
    return informeDe(base, planes, options.dryRun ? "pendiente" : "aplicada", registro.publicaciones)
  })
}
