/**
 * Reversión de la última aplicación de la planilla consolidada. Lee el registro de la fila resumen (`mant_schedule_consolidada`,
 * acción `update`) y deshace exactamente lo que escribió: reactiva los puntos quitados, restaura condición y detalle, quita sólo las
 * características que la aplicación agregó y publica una versión nueva por pauta. Deja fila resumen con acción `revert`.
 *
 * Antes de escribir verifica que cada punto y cada equipo siguen como los dejó la aplicación y que ninguna pauta tiene borrador. Si
 * alguien cambió algo después, la reversión se bloquea y dice qué punto o equipo y por qué: no pisa cambios ajenos.
 * Sin una aplicación pendiente (o si la última entrada es una reversión), no hace nada.
 */
import { eq } from "drizzle-orm"
import type { DB, Tx } from "@/db"
import { mantEquipmentProfiles, mantScheduleItems } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { MANT_EQUIPMENT_FEATURES, mantRequiresText, type MantEquipmentFeature } from "@/lib/mantencion/features"
import { setEquipmentFeaturesTx } from "../equipment/features"
import type { MantActor } from "../equipment-history"
import { publishScheduleVersion } from "../schedule-versions"
import type { NoEsperada } from "./consolidada-diff"
import type { ConsolidadaInforme, ConsolidadaModo } from "./consolidada-report"
import {
  CONSOLIDADA_ENTITY, CONSOLIDADA_ENTITY_ID, CONSOLIDADA_ENTITY_LABEL, CONSOLIDADA_REASON, cargarEstadoPautas, cargarPuntos, claveDePunto,
  enTransaccion, informeVacio, loadActorConsolidada, ultimaAplicacionFecha, ultimaEntrada, type ActorConsolidada, type EstadoBase,
  type RegistroConsolidada, type RegistroPunto,
} from "./consolidada-tx"

const CAUSA_REVERSION = "Reversión de las pautas consolidadas 2026-12"

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index])

/** Mensaje de la reversión para un punto que cambió después de la aplicación (o ya no está). */
function bloqueo(pauta: string, itemKey: string | null, caso: string): NoEsperada {
  return { pauta, itemKey, tipo: "reversion", caso }
}

/** Verifica que la base sigue como la dejó la aplicación. Devuelve los problemas; vacío = se puede revertir. */
async function verificar(tx: Tx, registro: RegistroConsolidada): Promise<NoEsperada[]> {
  const problemas: NoEsperada[] = []
  const scheduleIds = new Map<string, string>()
  for (const item of [...registro.desactivar, ...registro.condicion]) scheduleIds.set(item.pauta, item.scheduleId)
  for (const publicada of registro.publicaciones) scheduleIds.set(publicada.pauta, publicada.scheduleId)
  const puntos = await cargarPuntos(tx, scheduleIds)

  for (const item of registro.desactivar) {
    const punto = puntos.get(claveDePunto(item.pauta, item.itemKey))
    if (!punto) problemas.push(bloqueo(item.pauta, item.itemKey, `el punto ${item.itemKey} «${item.name}» ya no está en la pauta`))
    else if (punto.isActive) problemas.push(bloqueo(item.pauta, item.itemKey, `el punto «${item.name}» volvió a estar activo después de la aplicación`))
  }
  for (const item of registro.condicion) {
    const punto = puntos.get(claveDePunto(item.pauta, item.itemKey))
    if (!punto) {
      problemas.push(bloqueo(item.pauta, item.itemKey, `el punto ${item.itemKey} «${item.name}» ya no está en la pauta`))
      continue
    }
    if (!sameList(punto.requires, item.despues.requires) || punto.detail !== item.despues.detail) {
      problemas.push(bloqueo(item.pauta, item.itemKey, `la condición o el detalle de «${item.name}» cambiaron después de la aplicación`))
    }
  }
  for (const item of registro.caracteristicas) {
    const [perfil] = await tx.select({ features: mantEquipmentProfiles.features }).from(mantEquipmentProfiles)
      .where(eq(mantEquipmentProfiles.vehicleId, item.vehicleId)).limit(1)
    const actuales = (perfil?.features ?? []) as string[]
    const faltan = item.agregadas.filter((feature) => !actuales.includes(feature))
    if (faltan.length > 0) problemas.push(bloqueo("—", null, `${item.codigo}: ya no tiene ${faltan.join(", ")}; las características cambiaron después de la aplicación`))
  }
  const estado = await cargarEstadoPautas(tx, registro.publicaciones.map((item) => item.pauta))
  for (const pauta of estado.borrador) problemas.push(bloqueo(pauta, null, "el borrador tiene cambios sin publicar: no se revierte sobre una pauta así"))
  return problemas
}

/** Escribe la reversión (ya verificada): restaura puntos, quita las características agregadas, publica y deja la fila resumen. */
async function restaurar(tx: Tx, registro: RegistroConsolidada, actor: ActorConsolidada): Promise<{ restituidos: ConsolidadaInforme["restituidos"]; publicaciones: Array<{ pauta: string; version: number }> }> {
  const mantActor: MantActor = { userId: actor.id, email: actor.email }
  const ahora = new Date().toISOString()
  const restituidos: ConsolidadaInforme["restituidos"] = []
  const tocadas = new Set<string>()
  const auditar = async (item: RegistroPunto, antes: EstadoBase, restaurado: EstadoBase, cambio: string) => {
    await recordAudit({
      userId: actor.id, userEmail: actor.email, action: "update", entityType: "mant_schedule", entityId: item.scheduleId, entityCode: item.pauta,
      oldState: { item: item.itemKey, nombre: item.name, ...antes },
      newState: { change: cambio, item: item.itemKey, nombre: item.name, ...restaurado },
      reason: CONSOLIDADA_REASON,
    }, tx)
  }

  for (const item of registro.desactivar) {
    const restaurado: EstadoBase = { isActive: true, requires: item.antes.requires, detail: item.antes.detail }
    await tx.update(mantScheduleItems).set({ isActive: true, updatedAt: ahora }).where(eq(mantScheduleItems.id, item.itemId))
    await auditar(item, item.despues, restaurado, `Punto restituido: «${item.name}» (reversión)`)
    restituidos.push({ pauta: item.pauta, itemKey: item.itemKey, name: item.name, detalle: "punto reactivado" })
    tocadas.add(item.pauta)
  }
  for (const item of registro.condicion) {
    const restaurado: EstadoBase = { isActive: true, requires: item.antes.requires, detail: item.antes.detail }
    await tx.update(mantScheduleItems).set({ requires: item.antes.requires, detail: item.antes.detail, updatedAt: ahora })
      .where(eq(mantScheduleItems.id, item.itemId))
    await auditar(item, item.despues, restaurado,
      `Condición restituida de «${item.name}»: ${mantRequiresText(item.antes.requires) || "aplica siempre"}`)
    restituidos.push({
      pauta: item.pauta, itemKey: item.itemKey, name: item.name,
      detalle: `condición [${item.antes.requires.join(", ") || "siempre"}]${item.antes.detail ? ` · «${item.antes.detail}»` : ""}`,
    })
    tocadas.add(item.pauta)
  }

  const publicaciones: Array<{ pauta: string; version: number }> = []
  for (const publicada of registro.publicaciones) {
    if (!tocadas.has(publicada.pauta)) continue
    const version = await publicar(tx, publicada.scheduleId, actor)
    publicaciones.push({ pauta: publicada.pauta, version })
  }

  for (const item of registro.caracteristicas) {
    const [perfil] = await tx.select({ features: mantEquipmentProfiles.features }).from(mantEquipmentProfiles)
      .where(eq(mantEquipmentProfiles.vehicleId, item.vehicleId)).limit(1)
    const actuales = (perfil?.features ?? []) as MantEquipmentFeature[]
    const siguientes = MANT_EQUIPMENT_FEATURES.filter((feature) => actuales.includes(feature) && !item.agregadas.includes(feature))
    const result = await setEquipmentFeaturesTx(tx, mantActor, { vehicleId: item.vehicleId, features: siguientes, reason: CAUSA_REVERSION })
    if (!result.ok) throw new Error(`Reversión abortada en características, fila ${item.codigo}: ${result.message}. No se escribió nada.`)
    if (!result.data.changed) throw new Error(`Reversión abortada en características, fila ${item.codigo}: la base ya no tenía lo que se iba a quitar. No se escribió nada.`)
    restituidos.push({ pauta: "Equipo", itemKey: item.codigo, name: item.codigo, detalle: `quita ${item.agregadas.join(", ")}` })
  }

  await recordAudit({
    userId: actor.id, userEmail: actor.email, action: "cancel", entityType: CONSOLIDADA_ENTITY, entityId: CONSOLIDADA_ENTITY_ID,
    entityCode: CONSOLIDADA_ENTITY_LABEL,
    newState: {
      operacion: "reversion", revierte: registro.sha256, actor: actor.email,
      conteos: { desactivar: registro.desactivar.length, condicion: registro.condicion.length, caracteristicas: registro.caracteristicas.length },
    },
    reason: `Reversión de la planilla consolidada 2026-12 (SHA-256 ${registro.sha256})`,
  }, tx)
  return { restituidos, publicaciones }
}

/** Publica una versión nueva de una pauta, con un resumen que dice que es una reversión. */
async function publicar(tx: Tx, scheduleId: string, actor: ActorConsolidada): Promise<number> {
  return publishScheduleVersion(tx, { scheduleId, userId: actor.id, summary: "Reversión de las pautas consolidadas 2026-12" })
}

/**
 * Revierte la última aplicación, o informa que no hay nada que revertir. Con `dryRun`, se deshace al final. La fila resumen de la
 * reversión usa la acción `cancel`: la bitácora no tiene «revert» y el repo usa `cancel` para las anulaciones.
 */
export async function revertConsolidada(client: DB, options: { actorEmail: string; dryRun: boolean }): Promise<ConsolidadaInforme> {
  const modo: ConsolidadaModo = options.dryRun ? "revertir_simulacion" : "revertir"
  return enTransaccion(client, options.dryRun, async (tx) => {
    const actor = await loadActorConsolidada(tx, options.actorEmail)
    const ultima = await ultimaEntrada(tx)
    const ultimaAplicacion = await ultimaAplicacionFecha(tx)
    if (!ultima || ultima.action !== "update") {
      return informeVacio({ modo, actor: actor.email, sha256: "", ultimaAplicacion }, "nada_que_revertir")
    }
    const registro = ultima.newState.registro as RegistroConsolidada | undefined
    if (!registro) {
      throw new Error("La última fila de la bitácora no trae el registro de la aplicación: no se puede revertir sin ese respaldo.")
    }
    const base = { modo, actor: actor.email, sha256: registro.sha256, ultimaAplicacion }
    const problemas = await verificar(tx, registro)
    if (problemas.length > 0) return { ...informeVacio({ ...base, noEsperadas: problemas }, "bloqueada") }
    const { restituidos, publicaciones } = await restaurar(tx, registro, actor)
    return {
      ...informeVacio(base, "revertida"),
      restituidos,
      pautas: publicaciones.map((item) => ({ pauta: item.pauta, desactivar: 0, condicion: 0, noEsperadas: 0, sinCambio: 0, versionNueva: item.version })),
      cambios: registro.desactivar.length + registro.condicion.length + registro.caracteristicas.length,
    }
  })
}
