/**
 * scripts/close-fuel-case-noise-2026-12.ts
 *
 * Una sola vez (revisión de los 525 casos abiertos de prod, 2026-12-11, con OK del usuario). Dos tandas de
 * «Variación brusca de consumo» que no son trabajo de nadie:
 *
 * - `legacy` (antes o después del deploy): 149 casos del detector anterior a la separación por producto
 *   (`referenceEntityId` = `vehículo:período`, Diesel y BlueMax sumados). Esos registros se reimportaron el
 *   1 y 2 de noviembre: el caso apunta a nada. Se DESCARTAN con `closeAnomalyCases` (historial de estados y
 *   auditoría). Al cerrarse dejan de bloquear su equipo y período y el detector abre el caso por producto.
 *
 * - `periodo-abierto` (SÓLO después del deploy del detector que no evalúa el mes en curso): los casos
 *   detectados mientras su mes seguía abierto (un mes a medias contra uno completo). Se BORRAN, no se
 *   descartan: un caso descartado bloquea para siempre su registro (`createAnomalyCase` deduplica por
 *   referencia en cualquier estado) y la variación real, con el mes cerrado, nunca se abriría. Ninguno tiene
 *   comentarios, responsable ni resolución; cada borrado deja su fila en la auditoría con el caso completo.
 *
 * - `ka-83`: el camión KA-83 (Mercedes 1720, Teno) quedó con horómetro en el catálogo de Combustible desde una
 *   edición del 2026-11-25, pero Copec sigue la serie de su odómetro (~450 por carga de ~180 L: 2,5 km/L; en horas
 *   serían 45 h por día). Mantención ya lo mide en km (2026-11-26). Vuelve el catálogo a odómetro y km/L con el
 *   mismo recálculo de serie que la edición del padrón, re-rotula sus lecturas Copec (agosto a noviembre quedaron
 *   como horas y una resincronización sólo toca el período abierto) y descarta sus casos de «salto» por horas.
 *
 * - `duplicados-medidor` (aplicada el 2026-12-11, 104 casos) y `lectura-correcta` (lo que quedó): un tecleo
 *   errado en el surtidor hacía que la lectura SIGUIENTE, que estaba bien, pareciera un retroceso o un salto.
 *   Descarta esos casos con la misma regla del detector (`prevOutOfSeries`): la lectura encaja con la serie
 *   antes y después, y la que no encaja es la anterior. El caso de la lectura errada lo abre el detector.
 *
 * Simulación por defecto. Idempotente: lo ya cerrado o borrado no vuelve a aparecer.
 *
 *   npx tsx scripts/close-fuel-case-noise-2026-12.ts --actor-email <correo> --tanda legacy|periodo-abierto|ka-83|lectura-correcta [--apply]
 */
import { pathToFileURL } from "node:url"
import { and, eq, inArray, sql } from "drizzle-orm"
import type { Session } from "next-auth"
import { db } from "@/db"
import { fuelAnomalyCases, fuelAnomalyComments, fuelAnomalyRules, fuelEquipmentTypes, fuelMeterReadings, fuelVehicles, users } from "@/db/schema"
import { elapsedDays, maxMeterRatePerDayOf, prevOutOfSeries } from "@/lib/combustibles/meter-series"
import { recordAudit } from "@/lib/audit"
import { closeAnomalyCases } from "@/lib/combustibles/anomaly-cases"
import { lockVehicleSeries, recomputeVehicles } from "@/lib/combustibles/control/projection-series"
import { projectWithStaleDecisions, SERIES_START_INSTANT } from "@/lib/combustibles/control/stale-decisions"

const RULE = "variacion_brusca_consumo"
const LEGACY_REASON = "Caso del detector anterior a la separación por producto (Diesel y BlueMax sumados); el registro se reimportó el 1-2 de noviembre y el caso ya no apunta a ningún consumo. El detector abre el caso por producto si corresponde. (Revisión 2026-12-11)"
const OPEN_PERIOD_REASON = "Detectado con el mes en curso: comparaba un mes a medias con uno completo. El detector corregido lo vuelve a evaluar cuando el mes cierra. (Revisión 2026-12-11)"

const KA83_REASON = "KA-83 se mide en kilómetros: el catálogo de Combustible decía horómetro desde una edición del 2026-11-25 y Copec sigue la serie del odómetro (~450 km por carga). Con km el avance es posible. (Revisión 2026-12-11)"

const DUPLICATE_REASON = "Esta lectura encaja con la serie antes y después; el error es la lectura anterior, mal tecleada en el surtidor. (Revisión 2026-12-11)"

const STALE_REASON = "Con las lecturas de Copec que llegaron después, esta lectura ya no retrocede ni salta respecto de la anterior. (Revisión 2026-12-11)"

type Tanda = "legacy" | "periodo-abierto" | "ka-83" | "lectura-correcta"
const TANDAS: readonly Tanda[] = ["legacy", "periodo-abierto", "ka-83", "lectura-correcta"]

const REGRESSIVE = { km: "kilometraje_regresivo", hora: "horometro_regresivo" } as const
const JUMP = "salto_medidor_implausible"

async function closeMeterDuplicates(actor: { id: string; email: string | null }, apply: boolean) {
  const rules = await db.select({ code: fuelAnomalyRules.code, config: fuelAnomalyRules.config }).from(fuelAnomalyRules).where(eq(fuelAnomalyRules.isActive, true))
  const jumpRule = rules.find((rule) => rule.code === JUMP)
  if (!jumpRule) throw new Error("La regla de salto no está activa: sin ella no hay umbral. No se escribió nada.")

  const open = await db.select({ id: fuelAnomalyCases.id, ruleCode: fuelAnomalyCases.ruleCode, readingId: fuelAnomalyCases.referenceEntityId, assigneeId: fuelAnomalyCases.assigneeId })
    .from(fuelAnomalyCases)
    .where(and(eq(fuelAnomalyCases.status, "open"), eq(fuelAnomalyCases.referenceEntityType, "fuel_meter_reading"), inArray(fuelAnomalyCases.ruleCode, [JUMP, REGRESSIVE.km, REGRESSIVE.hora])))

  const readings = await db.select({ id: fuelMeterReadings.id, vehicleId: fuelMeterReadings.vehicleId, meterType: fuelMeterReadings.meterType, value: fuelMeterReadings.value, occurredAt: fuelMeterReadings.occurredAt, slug: fuelEquipmentTypes.slug })
    .from(fuelMeterReadings)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, fuelMeterReadings.vehicleId))
    .leftJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .where(and(eq(fuelMeterReadings.source, "copec_tct"), inArray(fuelMeterReadings.vehicleId, sql`(select vehicle_id from fuel_anomaly_cases where status = 'open' and reference_entity_type = 'fuel_meter_reading')`)))
    .orderBy(fuelMeterReadings.vehicleId, fuelMeterReadings.meterType, fuelMeterReadings.occurredAt)

  // La serie del detector: por equipo y medidor, en orden.
  const series = new Map<string, Array<{ value: number; occurredAt: string }>>()
  const position = new Map<string, { key: string; index: number; meter: "km" | "hora"; slug: string | null }>()
  for (const r of readings) {
    const key = `${r.vehicleId}::${r.meterType}`
    const group = series.get(key) ?? []
    position.set(r.id, { key, index: group.length, meter: r.meterType === "hour_meter" ? "hora" : "km", slug: r.slug })
    group.push({ value: Number(r.value), occurredAt: String(r.occurredAt) })
    series.set(key, group)
  }

  const duplicates = new Map<string, Array<{ id: string; status: "open"; assigneeId: string | null }>>()
  for (const row of open) {
    const at = row.readingId ? position.get(row.readingId) : undefined
    if (!at || at.index === 0) continue
    const group = series.get(at.key)!
    const maxPerDay = maxMeterRatePerDayOf(jumpRule, at.meter, at.slug ?? undefined)
    const verdict = prevOutOfSeries(group, at.index, maxPerDay)
    const onCorrectReading = (row.ruleCode === JUMP && verdict === "low") || (row.ruleCode === REGRESSIVE[at.meter] && verdict === "high")
    // Copec manda lecturas atrasadas: con la que llegó después en medio, el par ya no es anómalo.
    const prev = group[at.index - 1]!, curr = group[at.index]!
    const rate = (curr.value - prev.value) / elapsedDays(prev.occurredAt, curr.occurredAt)
    const stale = row.ruleCode === JUMP ? rate <= maxPerDay : row.ruleCode === REGRESSIVE[at.meter] && curr.value >= prev.value
    if (stale) {
      duplicates.set(`stale:${row.ruleCode}`, [...(duplicates.get(`stale:${row.ruleCode}`) ?? []), { id: row.id, status: "open", assigneeId: row.assigneeId }])
      continue
    }
    if (!onCorrectReading) continue
    duplicates.set(row.ruleCode, [...(duplicates.get(row.ruleCode) ?? []), { id: row.id, status: "open", assigneeId: row.assigneeId }])
  }

  const byRule = Object.fromEntries([...duplicates].map(([code, cases]) => [code, cases.length]))
  const ids = [...duplicates.values()].flat().map((c) => c.id)
  let closed = 0
  if (apply) {
    for (const [key, cases] of duplicates) {
      closed += (await closeAnomalyCases(serviceSession(actor), { cases, status: "dismissed", resolution: key.startsWith("stale:") ? STALE_REASON : DUPLICATE_REASON })).closed
    }
  }
  return { tanda: "lectura-correcta" as const, found: ids.length, byRule, ids, closed }
}

class DryRunRollback extends Error {}

function serviceSession(actor: { id: string; email: string | null }): Session {
  // Sesión de servicio: rol global (todas las faenas), firmada por el responsable.
  return { user: { id: actor.id, email: actor.email, roles: ["administrador"], permissions: [], worksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true, isGlobal: true } } as unknown as Session
}

async function fixKa83(actor: { id: string; email: string | null }, apply: boolean) {
  const vehicle = await db.query.fuelVehicles.findFirst({ where: eq(fuelVehicles.code, "KA-83") })
  if (!vehicle) throw new Error("No existe KA-83.")
  let readings = 0
  let catalog = false
  try {
    await db.transaction(async (tx) => {
      // Primero las lecturas, para que el recálculo de la serie ya las vea como odómetro.
      const moved = await tx.update(fuelMeterReadings).set({ meterType: "odometer", updatedAt: new Date().toISOString() })
        .where(and(eq(fuelMeterReadings.vehicleId, vehicle.id), eq(fuelMeterReadings.source, "copec_tct"), eq(fuelMeterReadings.meterType, "hour_meter")))
        .returning({ id: fuelMeterReadings.id })
      readings = moved.length
      if (moved.length > 0) {
        await recordAudit({ userId: actor.id, userEmail: actor.email ?? undefined, action: "update", entityType: "fuel_meter_reading", entityId: vehicle.id, oldState: { meterType: "hour_meter", ids: moved.map((row) => row.id) }, newState: { meterType: "odometer" }, reason: KA83_REASON, worksiteId: vehicle.worksiteId }, tx)
      }
      if (vehicle.meterType === "hour_meter") {
        const next = { meterType: "odometer" as const, performanceUnit: "km_per_liter" as const, updatedAt: new Date().toISOString() }
        await tx.update(fuelVehicles).set(next).where(and(eq(fuelVehicles.id, vehicle.id), eq(fuelVehicles.meterType, "hour_meter")))
        // Igual que `updateFuelVehicleAction` al cambiar el medidor: la serie se recalcula y las decisiones viejas se reabren.
        await lockVehicleSeries(tx, vehicle.id)
        await projectWithStaleDecisions(tx, vehicle.id, SERIES_START_INSTANT, { userId: actor.id, userEmail: actor.email ?? undefined }, async () => { await recomputeVehicles(tx, [vehicle.id]) })
        await recordAudit({ userId: actor.id, userEmail: actor.email ?? undefined, action: "update", entityType: "fuel_vehicle", entityId: vehicle.id, oldState: { meterType: vehicle.meterType, performanceUnit: vehicle.performanceUnit }, newState: next, reason: KA83_REASON, worksiteId: vehicle.worksiteId }, tx)
        catalog = true
      }
      if (!apply) throw new DryRunRollback()
    })
  } catch (error) {
    if (!(error instanceof DryRunRollback)) throw error
  }
  const cases = await db.select({ id: fuelAnomalyCases.id, status: fuelAnomalyCases.status, assigneeId: fuelAnomalyCases.assigneeId })
    .from(fuelAnomalyCases)
    .where(and(eq(fuelAnomalyCases.vehicleId, vehicle.id), eq(fuelAnomalyCases.ruleCode, "salto_medidor_implausible"), eq(fuelAnomalyCases.status, "open")))
  let closed = 0
  if (apply && cases.length > 0) {
    ;({ closed } = await closeAnomalyCases(serviceSession(actor), { cases: cases.map((row) => ({ ...row, status: "open" as const })), status: "dismissed", resolution: KA83_REASON }))
  }
  return { tanda: "ka-83" as const, catalog, readings, found: cases.length, closed }
}

export async function closeFuelVariationNoise(options: { actorEmail: string; tanda: Tanda; apply?: boolean }) {
  const actorRow = await db.query.users.findFirst({ where: and(eq(users.email, options.actorEmail), eq(users.isActive, true)), columns: { id: true, email: true } })
  if (!actorRow) throw new Error(`No hay un usuario activo con el correo ${options.actorEmail}: la bitácora necesita un responsable.`)

  if (options.tanda === "ka-83") return fixKa83(actorRow, options.apply ?? false)
  if (options.tanda === "lectura-correcta") return closeMeterDuplicates(actorRow, options.apply ?? false)

  if (options.tanda === "legacy") {
    const rows = await db.select({ id: fuelAnomalyCases.id, status: fuelAnomalyCases.status, assigneeId: fuelAnomalyCases.assigneeId })
      .from(fuelAnomalyCases)
      .where(and(
        eq(fuelAnomalyCases.ruleCode, RULE),
        eq(fuelAnomalyCases.status, "open"),
        eq(fuelAnomalyCases.referenceEntityType, "fuel_consumption_record"),
        sql`${fuelAnomalyCases.referenceEntityId} like '%:%'`,
        sql`not exists (select 1 from fuel_consumption_records r where r.id = ${fuelAnomalyCases.referenceEntityId})`,
      ))
    if (!options.apply || rows.length === 0) return { tanda: options.tanda, found: rows.length, closed: 0 }
    const session = serviceSession(actorRow)
    const cases = rows.map((row) => ({ id: row.id, status: row.status as "open", assigneeId: row.assigneeId }))
    const { closed } = await closeAnomalyCases(session, { cases, status: "dismissed", resolution: LEGACY_REASON })
    return { tanda: options.tanda, found: rows.length, closed }
  }

  // Detectado con el período todavía abierto (en hora de Chile), sin nadie que lo haya tocado.
  const rows = await db.execute<Record<string, unknown> & { id: string }>(sql`
    SELECT c.* FROM fuel_anomaly_cases c
      JOIN fuel_consumption_records r ON r.id = c.reference_entity_id
     WHERE c.rule_code = ${RULE} AND c.status = 'open' AND c.reference_entity_type = 'fuel_consumption_record'
       AND r.periodo_hasta >= to_char(c.detected_at AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD')
       AND c.assignee_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM fuel_anomaly_comments m WHERE m.case_id = c.id)`)
  const found = (Array.isArray(rows) ? rows : (rows as { rows: Array<Record<string, unknown> & { id: string }> }).rows)
  if (!options.apply || found.length === 0) return { tanda: options.tanda, found: found.length, closed: 0 }
  const closed = await db.transaction(async (tx) => {
    const ids = found.map((row) => row.id)
    await tx.delete(fuelAnomalyComments).where(inArray(fuelAnomalyComments.caseId, ids))
    const deleted = await tx.delete(fuelAnomalyCases).where(and(inArray(fuelAnomalyCases.id, ids), eq(fuelAnomalyCases.status, "open"))).returning({ id: fuelAnomalyCases.id })
    if (deleted.length !== ids.length) throw new Error("Algún caso cambió mientras corría el script. No se borró nada.")
    for (const row of found) {
      await recordAudit({
        userId: actorRow.id, userEmail: actorRow.email ?? undefined, action: "delete",
        entityType: "fuel_anomaly_case", entityId: row.id, oldState: row, reason: OPEN_PERIOD_REASON,
        worksiteId: (row.worksite_id as string | null) ?? undefined,
      }, tx)
    }
    return deleted.length
  })
  return { tanda: options.tanda, found: found.length, closed }
}

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function main() {
  const actorEmail = arg("actor-email") ?? process.env.CLOSE_ARGS_ACTOR
  const tanda = (arg("tanda") ?? process.env.CLOSE_ARGS_TANDA) as Tanda | undefined
  const apply = process.argv.includes("--apply") || process.env.CLOSE_ARGS_APPLY === "1"
  if (!actorEmail || !tanda || !TANDAS.includes(tanda)) {
    throw new Error(`Uso: --actor-email <correo> --tanda ${TANDAS.join("|")} [--apply]`)
  }
  const result = await closeFuelVariationNoise({ actorEmail, tanda, apply })
  console.log(JSON.stringify({ ...result, mode: apply ? "aplicado" : "simulación" }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(() => process.exit(0), (error) => { console.error(error instanceof Error ? error.message : error); process.exit(1) })
}
