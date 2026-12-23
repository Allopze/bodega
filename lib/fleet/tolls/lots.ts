import { between, desc, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { tollCharges as charges, tollImports } from "@/db/schema"

type Lot = typeof tollImports.$inferSelect

/**
 * Lote que vale por mes y cuenta (clave `AAAA-MM` + cuenta): la última cobertura completa o cero
 * confirmado y, si no hay, la última parcial con filas. Una consulta fallida o parcial vacía no
 * desplaza cobros. Es la regla única del informe, la recepción y los perfiles sugeridos.
 */
export async function activeLots(fromMonth: string, toMonth: string) {
  const imports = await db
    .select()
    .from(tollImports)
    .where(between(tollImports.month, fromMonth, toMonth))
    // Un cierre leído del portal pesa más que un archivo cargado después; entre iguales, lo más reciente.
    .orderBy(desc(tollImports.official), sql`left(${tollImports.revision}, 8) desc`, desc(tollImports.createdAt))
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
  const active = new Map<string, Lot>()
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
  return active
}

export type ReceptionCell = {
  state: string
  official: boolean
  passes: number
  /** `null` cuando quien mira no tiene alcance global: el total cruza faenas que no puede ver. */
  total: number | null
}

/** Qué se recibió de cada cuenta en cada mes de un año. */
export async function reception(year: string, withTotals: boolean) {
  const active = await activeLots(year + "-01", year + "-12")
  const revisions = [...new Set([...active.values()].map((l) => l.revision))]
  const sums = revisions.length
    ? await db
        .select({
          revision: charges.revision,
          account: charges.account,
          passes: sql<number>`count(*)::int`,
          total: sql<number>`sum(${charges.amount})::float8`,
        })
        .from(charges)
        .where(inArray(charges.revision, revisions))
        .groupBy(charges.revision, charges.account)
    : []
  const byLot = new Map(sums.map((s) => [s.revision + "/" + s.account, s]))
  const cells: Record<string, ReceptionCell> = {}
  for (const [key, lot] of active) {
    const account = key.slice(7)
    const sum = byLot.get(lot.revision + "/" + account)
    cells[key] = {
      state: lot.coverage[account]!,
      official: lot.official,
      passes: sum?.passes ?? 0,
      total: withTotals ? (sum?.total ?? 0) : null,
    }
  }
  return cells
}

/** Último lote recibido y último mes con cobros, para orientar a quien abre un período todavía vacío. */
export async function latestReception() {
  const [row] = await db
    .select({ at: sql<string | null>`max(${tollImports.createdAt})`, month: sql<string | null>`max(${tollImports.month})` })
    .from(tollImports)
  return { at: row?.at ?? null, month: row?.month ?? null }
}
