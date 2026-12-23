import { and, desc, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import { tollQueries } from "@/db/schema"
import { MONTH_NAMES } from "@/lib/utils"
import { chargeRows } from "./charges"
import { buildCosts, plateParts, type CostData } from "./cost-view"
import { monthRange } from "./months"
import { operators } from "./options"

/** Algo que hay que saber antes de usar las cifras del mes. */
export type CostNote = { title: string; body: string; href?: string; action?: string }

const clp = (n: number) => "$" + new Intl.NumberFormat("es-CL", { useGrouping: true }).format(n)
const list = (items: string[]) => (items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " y " + items.at(-1))
const names = (accounts: string[]) => list(accounts.map((account) => operators[account]![0]))

/** Costo de los peajes de un mes según los cobros recibidos, y lo que falta para darlo por cerrado. */
export async function monthCosts(scope: "all" | string[], month: string): Promise<{ data: CostData; notes: CostNote[] }> {
  const { from, to } = monthRange(month)
  const [{ active, rows }, [repeated]] = await Promise.all([
    chargeRows(scope, from, to),
    db
      .select({
        count: sql<number>`coalesce(sum(jsonb_array_length(q.repeated)), 0)::int`,
        amount: sql<number>`coalesce(sum((select sum((r ->> 'amount')::numeric) from jsonb_array_elements(q.repeated) r)), 0)::float8`,
      })
      .from(
        db
          .selectDistinctOn([tollQueries.account], { repeated: tollQueries.repeated })
          .from(tollQueries)
          .where(and(eq(tollQueries.month, month), eq(tollQueries.status, "done")))
          .orderBy(tollQueries.account, desc(tollQueries.createdAt))
          .as("q"),
      ),
  ])
  const counted = rows.filter((row) => !row.personal)
  const data = buildCosts(
    month,
    Number(to.slice(8)),
    counted.map((row) => ({
      site: row.siteId && row.site ? { id: row.siteId, name: row.site } : null,
      vehicleId: row.vehicleId,
      plate: row.plate ?? row.charge.plate,
      code: row.code,
      detail: row.vehicleId ? [row.type, row.brand, row.model].filter(Boolean).join(" ") : "No está en la flota",
      operator: operators[row.charge.account]![0],
      point: row.charge.point,
      day: row.charge.day,
      amount: row.charge.amount,
    })),
  )

  const label = MONTH_NAMES[Number(month.slice(5)) - 1]!
  const notes: CostNote[] = []
  const lots = Object.keys(operators).map((account) => ({ account, lot: active.get(month + account) }))
  const missing = lots.filter(({ lot }) => !lot).map(({ account }) => account)
  const partial = lots.filter(({ account, lot }) => lot?.coverage[account] === "incompleta").map(({ account }) => account)
  const zero = lots.filter(({ account, lot }) => lot?.coverage[account] === "sin_movimientos_confirmado").map(({ account }) => account)
  if (missing.length || partial.length)
    notes.push({
      title: "Faltan cobros por recibir",
      body: [
        missing.length ? `Sin datos de ${label}: ${names(missing)}.` : "",
        partial.length ? `Con datos parciales: ${names(partial)}.` : "",
        "El costo del mes puede subir.",
      ]
        .filter(Boolean)
        .join(" "),
      href: "/peajes/portales",
      action: "Ver portales",
    })
  else
    notes.push({
      title: `Las ${lots.length} concesionarias están consultadas`,
      body: `${zero.length ? `${names(zero)} no ${zero.length === 1 ? "registra" : "registran"} pasadas en ${label}. ` : ""}Las cifras son sólo peajes, sin intereses ni arriendos.`,
    })
  const open = lots.filter(({ account, lot }) => lot && !lot.official && !partial.includes(account)).map(({ account }) => account)
  if (open.length)
    notes.push({
      title: "Hay cifras preliminares",
      body:
        open.length === lots.length
          ? `Todo ${label} viene de archivos cargados a mano. Cada cuenta se reemplaza cuando la plataforma lea su portal.`
          : `Lo de ${names(open)} viene de un archivo cargado a mano y se reemplaza cuando la plataforma lea el portal.`,
    })
  notes.push({
    title: "La faena es la del día del cobro",
    body: "Cada pasada se carga a la faena donde estaba el vehículo ese día, según los traslados registrados. Un traslado sin registrar deja el gasto en la faena anterior.",
    href: "/flota/traslados",
    action: "Ver traslados",
  })
  // Lo demás cruza faenas: sólo tiene sentido para quien las ve todas.
  if (scope !== "all") return { data, notes }

  const strangers = new Map<string, number>()
  for (const row of counted) if (!row.vehicleId) strangers.set(row.charge.plate, (strangers.get(row.charge.plate) ?? 0) + row.charge.amount)
  if (strangers.size)
    notes.push({
      title: strangers.size === 1 ? "Una patente cobrada no está en la flota" : `${strangers.size} patentes cobradas no están en la flota`,
      body: `${list([...strangers.keys()].sort().map((plate) => plateParts(plate)?.join("-") ?? plate))} suman ${clp([...strangers.values()].reduce((a, b) => a + b, 0))} y quedan sin faena hasta que se registren.`,
      href: "/flota",
      action: "Ver vehículos",
    })
  const loose = counted.filter((row) => row.vehicleId && !row.site)
  if (loose.length)
    notes.push({
      title: "Hay vehículos sin faena esos días",
      body: `${list([...new Set(loose.map((row) => row.code ?? row.plate!))].sort())} suman ${clp(loose.reduce((sum, row) => sum + row.charge.amount, 0))} sin faena asignada.`,
    })
  if (repeated?.count)
    notes.push({
      title: repeated.count === 1 ? "Un cobro repetido por reclamar" : `${repeated.count} cobros repetidos por reclamar`,
      body: `Una misma factura trae la misma pasada más de una vez: ${clp(repeated.amount)} que no se suman aquí. El detalle está en cada consulta.`,
      href: "/peajes/portales",
      action: "Ver consultas",
    })
  const personal = rows.filter((row) => row.personal)
  if (personal.length)
    notes.push({
      title: "El uso personal no se suma",
      body: `${personal.length === 1 ? "Un cobro" : `${personal.length} cobros`} por ${clp(personal.reduce((sum, row) => sum + row.charge.amount, 0))} de días marcados como uso personal quedan fuera.`,
    })
  return { data, notes }
}
