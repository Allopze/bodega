import { and, asc, desc, eq, gte, lt, lte, isNotNull, sql } from "drizzle-orm"
import { db } from "@/db"
import { fleetGpsPositionHistory as gps, tollCatalogs, tollPassages, systemSettings } from "@/db/schema"
import { createHash } from "node:crypto"
import { chileHour, todayInChile } from "@/lib/utils"
import { notPersonalUseOnDaySql } from "@/lib/fleet/personal-use-sql"
import { detect } from "./engine"
import { catalogSchema, initialCatalog } from "./catalog"

export async function currentCatalog() {
  const [record] = await db.select().from(tollCatalogs).orderBy(desc(tollCatalogs.createdAt)).limit(1)
  return record
    ? { id: record.id, catalog: catalogSchema.parse(record.catalog) }
    : { id: "MOP-2026-12-21-v2", catalog: initialCatalog }
}
const key = "fleet.tolls.processed"
const hour = 3600000
export async function syncTolls(now = new Date()) {
  const { id, catalog } = await currentCatalog()
  const [marker] = await db.select().from(systemSettings).where(eq(systemSettings.key, key))
  const end = now.getTime()
  const last = marker?.value.startsWith(id + "|") ? Number(marker.value.split("|")[1]) : 0
  const nightly = chileHour(now) === 3 && (chileHour(last) !== 3 || todayInChile(last) !== todayInChile(now))
  const from = Math.max(end - 30 * 24 * hour, Math.min(last, end - (nightly ? 72 : 2) * hour))
  const iso = (time: number) => new Date(time).toISOString()
  let passages = 0,
    samples = 0
  // Windows overlap for interpolation and duplicate suppression. Only replace the core.
  for (let cursor = from; cursor < end; cursor += 24 * hour) {
    const stop = Math.min(cursor + 24 * hour, end)
    const rows = await db
      .select({
        vehicleId: gps.vehicleId,
        provider: gps.provider,
        device: gps.externalDeviceId,
        lat: gps.latitude,
        lon: gps.longitude,
        at: gps.occurredAt,
      })
      .from(gps)
      .where(
        and(
          isNotNull(gps.vehicleId),
          gte(gps.occurredAt, iso(cursor - hour)),
          lte(gps.occurredAt, iso(Math.min(stop + hour, end))),
          notPersonalUseOnDaySql(
            gps.vehicleId,
            sql`to_char(${gps.occurredAt} at time zone 'America/Santiago','YYYY-MM-DD')`,
          ),
        ),
      )
      .orderBy(asc(gps.occurredAt))
    const events = detect(
      rows.flatMap((r) => (r.vehicleId ? [{ ...r, vehicleId: r.vehicleId, time: Date.parse(r.at) }] : [])),
      catalog.points,
    ).filter((h) => Date.parse(h.instant) >= cursor && Date.parse(h.instant) < stop)
    await db.transaction(async (tx) => {
      await tx
        .delete(tollPassages)
        .where(and(gte(tollPassages.instant, iso(cursor)), lt(tollPassages.instant, iso(stop))))
      for (let i = 0; i < events.length; i += 500)
        await tx.insert(tollPassages).values(
          events.slice(i, i + 500).map((h) => ({
            ...h,
            id: createHash("sha256")
              .update(JSON.stringify([h.vehicleId, h.instant, h.point]))
              .digest("hex"),
            catalog: id,
          })),
        )
    })
    passages += events.length
    samples += rows.filter((r) => Date.parse(r.at) >= cursor && Date.parse(r.at) < stop).length
  }
  await db
    .delete(tollPassages)
    .where(lt(tollPassages.instant, sql`${iso(end)}::timestamptz - interval '24 months'`))
  const value = id + "|" + end
  await db
    .insert(systemSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: iso(end) } })
  return { day: todayInChile(now), samples, passages }
}
