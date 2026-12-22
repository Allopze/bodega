import { and, between, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import {
  fuelVehicles as vehicles,
  worksites,
  tollPassages as gps,
  tollCharges as charges,
  tollProfiles,
  tollImports,
} from "@/db/schema"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { stayWorksiteOnDaySql } from "@/lib/fleet/stays-sql"
import { notPersonalUseOnDaySql } from "@/lib/fleet/personal-use-sql"
import { nameKey } from "@/lib/mantencion/normalize"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { operators } from "./catalog"
import { localTime, price } from "./engine"
import { currentCatalog } from "./sync"

export const filterSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    faena: z.string(),
    patente: z.string(),
    cuenta: z.string(),
    estado: z.string(),
  })
  .refine((f) => f.from <= f.to && addDaysToPlainDate(f.from, 366) >= f.to)
export type Filters = z.infer<typeof filterSchema>
export type Line = {
  passageId?: string
  chargeTime?: string
  day: string
  time: string
  site: string
  plate: string
  operator: string
  account: string
  point: string
  direction: string
  category: string
  confidence: string
  provider: string
  rule: string
  source: string
  estimate: number | null
  charge: number | null
  status: string
  revision: string
  official: boolean
  vehicleId: string
  toleranceSeconds?: number
  aliases: string[]
}
function seconds(time: string) {
  const [h = 0, m = 0, s = 0] = time.split(":").map(Number)
  return h * 3600 + m * 60 + s
}
function key(r: Line) {
  return JSON.stringify([r.day, r.vehicleId, r.account])
}
export function reconcile(events: Line[], bills: Line[]) {
  const groups = new Map<string, Line[]>()
  for (const b of bills) {
    const k = key(b)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(b)
  }
  const used = new Set<Line>(),
    counts = new Map<Line, number>()
  const candidates = events.map((e) => {
    const possible = (groups.get(key(e)) ?? []).filter(
      (b) =>
        b.time !== "" &&
        b.charge !== null &&
        b.charge >= 0 &&
        e.aliases.includes(nameKey(b.point)) &&
        (!b.direction || nameKey(b.direction) === nameKey(e.direction)) &&
        Math.abs(seconds(e.time) - seconds(b.time)) <= (e.toleranceSeconds ?? 300),
    )
    for (const b of possible) counts.set(b, (counts.get(b) ?? 0) + 1)
    return possible
  })
  const lines = events.map((e, i) => {
    const [b, ...others] = candidates[i]!
    if (!b) return e
    if (others.length || counts.get(b) !== 1) return { ...e, status: "Pendiente" }
    used.add(b)
    return {
      ...e,
      charge: b.charge,
      chargeTime: b.time,
      revision: b.revision,
      official: b.official,
      status:
        e.estimate === null || !e.site ? "Pendiente" : e.estimate === b.charge ? "Coincide" : "Diferencia",
    }
  })
  return [
    ...lines,
    ...bills.filter((b) => !used.has(b)).map((b) => (counts.has(b) ? { ...b, status: "Pendiente" } : b)),
  ].sort((a, b) => (b.day + b.time).localeCompare(a.day + a.time))
}

export function summary(lines: Line[], by: "site" | "plate" | "operator") {
  const groups = new Map<
    string,
    {
      name: string
      passes: number
      estimate: number | null
      charge: number | null
      difference: number | null
      pending: number
    }
  >()
  const cents = (a: number, b: number) => (Math.round(a * 100) + Math.round(b * 100)) / 100
  for (const line of lines) {
    const name = line[by] || "Sin asignar"
    const g = groups.get(name) ?? {
      name,
      passes: 0,
      estimate: null,
      charge: null,
      difference: null,
      pending: 0,
    }
    if (line.provider) g.passes++
    if (line.estimate !== null) g.estimate = cents(g.estimate ?? 0, line.estimate)
    if (line.charge !== null) g.charge = cents(g.charge ?? 0, line.charge)
    if (line.charge !== null && line.estimate !== null)
      g.difference = cents(g.difference ?? 0, line.charge - line.estimate)
    if (line.status === "Pendiente") g.pending++
    groups.set(name, g)
  }
  return [...groups.values()].sort((a, b) => (b.estimate ?? 0) - (a.estimate ?? 0))
}

/** Respaldo por día de cobro, limitado al alcance y los filtros del informe. */
export function tollAssignments(lines: Line[]) {
  const assignments = new Map<string, string[]>()
  for (const l of lines) {
    if (l.charge === null || !l.vehicleId || !l.site || !l.revision) continue
    const key = l.plate + "/" + l.day
    assignments.set(key, [l.plate, l.day, l.day, l.site, "Estadía Chome · " + l.day + " · " + l.revision])
  }
  return [...assignments.values()]
}

export async function report(scope: "all" | string[], f: Filters) {
  const { catalog } = await currentCatalog()
  const imports = await db
    .select()
    .from(tollImports)
    .where(between(tollImports.month, f.from.slice(0, 7), f.to.slice(0, 7)))
    .orderBy(desc(tollImports.createdAt))
  // Una consulta parcial vacía no equivale a una declaración de cero movimientos.
  const partial = imports.filter((lot) => Object.values(lot.coverage).includes("incompleta"))
  const nonempty = new Set(
    partial.length
      ? (
          await db
            .selectDistinct({ revision: charges.revision, account: charges.account })
            .from(charges)
            .where(
              inArray(
                charges.revision,
                partial.map((lot) => lot.revision),
              ),
            )
        ).map((row) => row.revision + "/" + row.account)
      : [],
  )
  const active = new Map<string, (typeof imports)[number]>()
  for (const lot of imports)
    for (const [account, coverage] of Object.entries(lot.coverage)) {
      const k = lot.month + account
      if (
        coverage === "fallida" ||
        (coverage === "incompleta" && !nonempty.has(lot.revision + "/" + account))
      )
        continue
      const current = active.get(k)
      if (!current || (current.coverage[account] === "incompleta" && coverage !== "incompleta"))
        active.set(k, lot)
    }
  const profiles = await db
    .select()
    .from(tollProfiles)
    .orderBy(desc(tollProfiles.since), desc(tollProfiles.createdAt))
  const byPoint = new Map(catalog.points.map((p) => [p.id, p]))
  const site = stayWorksiteOnDaySql(gps.vehicleId, sql`${gps.day}`)
  const hits = await db
    .select({ h: gps, plate: vehicles.plate, site: worksites.name })
    .from(gps)
    .innerJoin(vehicles, eq(gps.vehicleId, vehicles.id))
    .leftJoin(worksites, eq(worksites.id, site))
    .where(
      and(
        between(gps.day, f.from, f.to),
        worksiteScopeSqlFor(scope, worksites.id, f.faena || undefined),
        notPersonalUseOnDaySql(gps.vehicleId, sql`${gps.day}`),
      ),
    )
  const events: Line[] = hits.map(({ h, plate, site }) => {
    const p = byPoint.get(h.point)
    if (!p) throw new Error("Falta un punto histórico del catálogo")
    const profile = profiles.find((v) => v.vehicleId === h.vehicleId && v.since <= h.day)
    const rate = price(catalog, p, h, profile)
    return {
      passageId: h.id,
      day: h.day,
      time: localTime(h.instant),
      vehicleId: h.vehicleId,
      site: site ?? "",
      plate,
      operator: operators[p.account]![0],
      account: p.account,
      point: p.name,
      aliases: [p.id, p.name, ...p.aliases].map(nameKey),
      direction: h.direction === "+" ? p.forward : p.reverse,
      toleranceSeconds: p.toleranceSeconds,
      category: profile?.category ?? "",
      provider: h.provider,
      confidence: h.confidence,
      rule: rate.label,
      source: rate.source,
      estimate: rate.amount,
      charge: null,
      status: rate.amount === null || !site ? "Pendiente" : "Solo GPS",
      revision: "",
      official: false,
    }
  })
  const chargedSite = stayWorksiteOnDaySql(vehicles.id, sql`${charges.day}`)
  // Avoid attributing a charge twice if different spellings of the same plate coexist.
  const uniqueVehicle = sql`(select min(v.id) from fuel_vehicles v where regexp_replace(upper(v.plate),'[^A-Z0-9]','','g')=${charges.plate} having count(*)=1)`
  const rows = active.size
    ? await db
        .select({ b: charges, site: worksites.name, id: vehicles.id, plate: vehicles.plate })
        .from(charges)
        .leftJoin(vehicles, eq(vehicles.id, uniqueVehicle))
        .leftJoin(worksites, eq(worksites.id, chargedSite))
        .where(
          and(
            between(charges.day, f.from, f.to),
            inArray(charges.revision, [...new Set([...active.values()].map((l) => l.revision))]),
            worksiteScopeSqlFor(scope, worksites.id, f.faena || undefined),
            notPersonalUseOnDaySql(vehicles.id, sql`${charges.day}`),
          ),
        )
    : []
  const bills: Line[] = rows.flatMap(({ b, site, id, plate }) => {
    const lot = active.get(b.day.slice(0, 7) + b.account)
    if (!lot || lot.revision !== b.revision) return []
    const time = (b.timeKnown ?? !b.local.endsWith("T00:00:00")) ? b.local.slice(11) : ""
    return [
      {
        day: b.day,
        time,
        chargeTime: time,
        vehicleId: id ?? "",
        site: site ?? "",
        plate: plate ?? b.plate,
        operator: operators[b.account]![0],
        account: b.account,
        point: b.point,
        direction: b.direction ?? "",
        aliases: [],
        category: "",
        provider: "",
        confidence: "",
        source: "",
        rule: "",
        estimate: null,
        charge: b.amount,
        status: site && time ? "Solo concesionaria" : "Pendiente",
        revision: b.revision,
        official: lot.official,
      },
    ]
  })
  const all = reconcile(events, bills)
  const expiry = addDaysToPlainDate(todayInChile(), 30)
  return {
    lines: all.filter(
      (l) =>
        (!f.patente || f.patente === l.plate) &&
        (!f.cuenta || f.cuenta === l.account) &&
        (!f.estado || f.estado === l.status),
    ),
    plates: [...new Set(all.map((l) => l.plate))].sort(),
    coverage: [...active].map(([key, v]) => ({
      month: v.month,
      account: key.slice(7),
      official: v.official,
      state: v.coverage[key.slice(7)]!,
    })),
    gates: catalog.points
      .filter((p) => p.reviewed && (!f.cuenta || f.cuenta === p.account))
      .map((p) => p.name),
    expiring: catalog.points
      .filter(
        (p) =>
          p.reviewed &&
          (!f.cuenta || f.cuenta === p.account) &&
          !p.rates.some((r) => r.from <= expiry && r.to >= expiry),
      )
      .map((p) => p.name),
  }
}
