/**
 * Lo que costaron los peajes de un mes, mirado desde cualquier faena. Todo sale de las mismas filas
 * (`CostData`), que viajan una vez a la pantalla: elegir una faena no vuelve a consultar nada.
 * Sin base de datos: lo usan la página, el Excel y el navegador.
 */
import { nameKey } from "@/lib/mantencion/normalize"
import { formatPercent } from "@/lib/utils"

/** Lo cobrado sin una faena a quien cargarlo: patentes fuera de la flota o sin estadía ese día. */
export const NO_SITE = { id: "sin", name: "Sin faena" }

export type CostVehicle = {
  /** `null` si la patente no está en la flota. */
  id: string | null
  plate: string
  code: string | null
  detail: string
}
export type CostData = {
  month: string
  days: number
  sites: { id: string; name: string }[]
  operators: string[]
  plazas: { name: string; operator: number }[]
  vehicles: CostVehicle[]
  /** [faena, vehículo, plaza, día del mes, pasadas, pesos] */
  rows: [number, number, number, number, number, number][]
}
export type Slice = { key: number; passes: number; amount: number }

/** Cada portal escribe la misma plaza a su manera y por sentido: «Rarinco LATERAL_ORIENTE», «P116 Chillán Sur», «Retiro NS». */
export function plazaName(raw: string): string {
  const name = raw
    .replace(/^PLAZA DE PEAJE\s+/i, "")
    .replace(/^P\d+\s+/, "")
    .replace(/\s+TRONCAL$/, "")
    .replace(/\s+LATERAL_(ORIENTE|PONIENTE|NORTE|SUR)$/, " (lateral)")
    .replace(/(\s+Sentido)?\s+(NS|SN|OP|PO)$/, "")
    .trim()
  return name === name.toUpperCase()
    ? name.toLowerCase().replace(/(^|[\s(-])\p{L}/gu, (letter) => letter.toUpperCase())
    : name
}

export type CostInput = {
  site: { id: string; name: string } | null
  vehicleId: string | null
  plate: string
  code: string | null
  detail: string
  operator: string
  point: string
  day: string
  amount: number
}

/** Junta los cobros en filas por faena, vehículo, plaza y día; faenas y autopistas quedan de mayor a menor gasto. */
export function buildCosts(month: string, days: number, input: CostInput[]): CostData {
  const rank = (name: (c: CostInput) => string) => {
    const totals = new Map<string, number>()
    for (const c of input) totals.set(name(c), (totals.get(name(c)) ?? 0) + c.amount)
    return [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).map(([key]) => key)
  }
  const known = new Map(input.map((c) => [(c.site ?? NO_SITE).id, c.site ?? NO_SITE]))
  const siteOf = (c: CostInput) => (c.site ?? NO_SITE).id
  // Lo que no tiene faena cierra la lista aunque pese más que otras: es un pendiente, no una faena.
  const ranked = rank(siteOf)
  const order = [...ranked.filter((id) => id !== NO_SITE.id), ...ranked.filter((id) => id === NO_SITE.id)]
  const sites = order.map((id) => known.get(id)!)
  const operators = rank((c) => c.operator)
  const plazas: CostData["plazas"] = []
  const vehicles: CostVehicle[] = []
  const index = new Map<string, number>()
  const slot = (key: string, add: () => number) => index.get(key) ?? (index.set(key, add() - 1), index.get(key)!)
  const cells = new Map<string, CostData["rows"][number]>()
  for (const c of input) {
    const name = plazaName(c.point)
    const operator = operators.indexOf(c.operator)
    const plaza = slot("p" + operator + nameKey(name), () => plazas.push({ name, operator }))
    const vehicle = slot("v" + (c.vehicleId ?? c.plate), () =>
      vehicles.push({ id: c.vehicleId, plate: c.plate, code: c.code, detail: c.detail }),
    )
    const place = [order.indexOf(siteOf(c)), vehicle, plaza, Number(c.day.slice(8))] as const
    const cell = cells.get(place.join()) ?? [...place, 0, 0]
    cell[4] += 1
    cell[5] += c.amount
    cells.set(place.join(), cell)
  }
  return { month, days, sites, operators, plazas, vehicles, rows: [...cells.values()] }
}

export const pick = (data: CostData, site: number | null) =>
  site === null ? data.rows : data.rows.filter((row) => row[0] === site)

export function groupBy(rows: CostData["rows"], key: (row: CostData["rows"][number]) => number): Slice[] {
  const groups = new Map<number, Slice>()
  for (const row of rows) {
    const k = key(row)
    const g = groups.get(k) ?? { key: k, passes: 0, amount: 0 }
    g.passes += row[4]
    g.amount += row[5]
    groups.set(k, g)
  }
  return [...groups.values()].sort((a, b) => b.amount - a.amount || b.passes - a.passes || a.key - b.key)
}

export const total = (items: { amount: number }[]) => items.reduce((sum, item) => sum + item.amount, 0)
const amountOf = (rows: CostData["rows"]) => rows.reduce((sum, row) => sum + row[5], 0)

/** Bajo 10 % el decimal importa; sobre eso estorba. Lo que redondea a cero no es cero. */
export function share(part: number, whole: number): string {
  const p = whole ? (part / whole) * 100 : 0
  if (p > 0 && p < 0.05) return "<0,1%"
  return formatPercent(p, p > 0 && p < 10 ? 1 : 0)
}

const WORDS = ["", "Un", "Dos", "Tres", "Cuatro", "Cinco", "Seis", "Siete", "Ocho", "Nueve"]
const FEMALE = ["", "Una", ...WORDS.slice(2)]

/** A qué faenas se fue el gasto: las que hagan falta para explicar la mayor parte, tres como mucho. */
export function sitesFinding(data: CostData): string {
  const groups = groupBy(data.rows, (row) => row[0]).filter((g) => data.sites[g.key]!.id !== NO_SITE.id)
  const whole = amountOf(data.rows)
  if (!groups.length || !whole) return ""
  const names = groups.map((g) => data.sites[g.key]!.name)
  if (groups.length === 1) return groups[0]!.amount === whole ? `Todo corresponde a ${names[0]}.` : `${names[0]} representa el ${share(groups[0]!.amount, whole)}.`
  let n = 1
  while (n < 3 && n < groups.length && total(groups.slice(0, n)) / whole < 0.8) n++
  const label = n === 1 ? names[0] : names.slice(0, n - 1).join(", ") + " y " + names[n - 1]
  return `${label} ${n === 1 ? "representa" : "representan"} el ${share(total(groups.slice(0, n)), whole)}.`
}

export function vehiclesFinding(groups: Slice[], names: (key: number) => string): string {
  const whole = total(groups)
  if (groups.length === 1) return `${names(groups[0]!.key)} explica todo el gasto`
  if (!whole) return "Pasadas sin costo"
  return groups.length > 5
    ? `Cinco vehículos concentran el ${share(total(groups.slice(0, 5)), whole)} del gasto`
    : `${names(groups[0]!.key)} concentra el ${share(groups[0]!.amount, whole)} del gasto`
}

export function plazasFinding(groups: Slice[], names: (key: number) => string): string {
  const whole = total(groups)
  if (!whole) return "Plazas sin costo"
  let n = 1
  while (total(groups.slice(0, n)) / whole < 0.8) n++
  if (n === 1) return groups.length === 1 ? `${names(groups[0]!.key)} cobra todo` : `${names(groups[0]!.key)} cobra el ${share(groups[0]!.amount, whole)}`
  return `${FEMALE[n] ?? n} plazas cobran el ${share(total(groups.slice(0, n)), whole)}`
}

/** «PFVP-52» y «PFVP52» son la misma placa: letras y números van separados. */
export function plateParts(plate: string): [string, string] | null {
  const match = /^([A-Z]{2,4})-?(\d{2,4})$/.exec(plate.toUpperCase().replace(/\s/g, ""))
  return match ? [match[1]!, match[2]!] : null
}
