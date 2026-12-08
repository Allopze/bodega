/**
 * UIUX-08 · la cifra «OC emitidas» y la lista de destino cuentan lo mismo.
 *
 * El defecto (ADQ-01): el tablero, Analítica y Reportes cuentan las OC
 * `sent…closed` por su día de emisión, pero sus seis enlaces aterrizaban en la
 * bandeja de Compras, que sólo admite `draft`/`cancelled` (o
 * `factura=pendiente`). La cifra y la lista decían cosas distintas: con
 * `proveedor=` el destino salía vacío y sin él listaba dos anuladas que la cifra
 * no cuenta.
 *
 * La prueba es de **identidad de la consulta**, que es lo que hace imposible que
 * los recuentos difieran: se descompone en conjunciones el WHERE que cuenta el
 * tile (`getOperationalPeriodMetrics`, la función que alimenta Resumen,
 * Adquisiciones y Finanzas) y el WHERE que ejecuta `/compras` al abrir el href
 * del destino. Si los dos conjuntos de condiciones son iguales, las dos
 * consultas seleccionan las mismas filas y los dos números coinciden.
 *
 * Va al carril rápido (sin PGlite) porque no necesita filas: lo que se afirma
 * es la consulta, no el resultado sobre una base concreta.
 */
import { describe, expect, it, vi } from "vitest"
import { PgDialect } from "drizzle-orm/pg-core"
import type { Session } from "next-auth"
import type { SQL } from "drizzle-orm"

type Call = { table: string; keys: string[]; where: unknown }

const state = vi.hoisted(() => ({ calls: [] as Array<{ table: string; keys: string[]; where: unknown }> }))

vi.mock("@/db", () => ({
  db: {
    select: (shape: Record<string, unknown>) => ({
      from: (table: Record<symbol, unknown>) => {
        const call: Call = { table: String(table[Symbol.for("drizzle:Name")]), keys: Object.keys(shape), where: undefined }
        state.calls.push(call)
        const chain: Record<string, unknown> = {
          innerJoin: () => chain,
          where: (condition: unknown) => { call.where = condition; return chain },
          groupBy: () => chain,
          orderBy: () => chain,
          limit: () => chain,
          then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
        }
        return chain
      },
    }),
  },
}))
vi.mock("@/lib/auth/can", () => ({ can: () => true }))

const { getOperationalPeriodMetrics } = await import("@/lib/services/operational-period-metrics")
const { parseListParams } = await import("@/lib/adquisiciones/list-query")
const { comprasInboxSql, comprasIssuedListWhere } = await import("@/lib/adquisiciones/compras-list-scope")
const { ISSUED_VIEW_ESTADO, issuedViewHref } = await import("@/app/(app)/compras/issued-view")

const dialect = new PgDialect()

/**
 * El WHERE como conjunto plano de conjunciones, con los parámetros inlineados.
 *
 * Las dos consultas componen su filtro con `and(...)`, y `and` anida: el texto
 * sale como `(a and (b and c) and …)`. Se aplana recursivamente —quitando los
 * paréntesis que envuelven toda la expresión— y cada conjunción queda como una
 * cadena comparable, sin importar cómo la agrupó quien la escribió. Los valores
 * se inlinean porque el orden de los `$n` no es el mismo en las dos consultas y
 * compararlos directamente no diría nada.
 */
function conditions(where: unknown): string[] {
  if (!where) return []
  const { sql, params } = dialect.sqlToQuery(where as SQL)
  const parts = flatten(sql.replace(/\$(\d+)/g, (_match, index: string) => `'${String(params[Number(index) - 1])}'`))
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean)
  // `deleted_at is null` puede venir dos veces (el alcance de la consulta y
  // `issuedOrderPredicate` lo repiten): una conjunción repetida no cambia el
  // conjunto, así que se compara como conjunto y no como multiconjunto.
  return [...new Set(parts)].sort()
}

/** ¿El paréntesis de la posición 0 cierra recién en el último carácter? */
function wrapsAll(text: string): boolean {
  if (!text.startsWith("(") || !text.endsWith(")")) return false
  let depth = 0
  for (let index = 0; index < text.length; index++) {
    if (text[index] === "(") depth++
    else if (text[index] === ")") {
      depth--
      if (depth === 0) return index === text.length - 1
    }
  }
  return false
}

function flatten(sql: string): string[] {
  let body = sql.trim()
  while (wrapsAll(body)) body = body.slice(1, -1).trim()
  const parts: string[] = []
  let depth = 0
  let current = ""
  for (let index = 0; index < body.length; index++) {
    const char = body[index]!
    if (char === "(") depth++
    else if (char === ")") depth--
    if (depth === 0 && body.startsWith(" and ", index)) {
      parts.push(current)
      current = ""
      index += 4
      continue
    }
    current += char
  }
  parts.push(current)
  return parts.flatMap((part) => {
    const trimmed = part.trim()
    return wrapsAll(trimmed) ? flatten(trimmed.slice(1, -1)) : [trimmed.replace(/^\(+|\)+$/g, "")]
  })
}

const session = {
  expires: "2099-01-01T00:00:00.000Z",
  user: { id: "u-oc", isGlobal: true, worksiteIds: [], permissions: ["purchasing:view"], roles: [] },
} as unknown as Session

const NOW = new Date("2026-11-20T15:00:00Z")
const PERIOD = "mes" as const
const PROVEEDOR = "mock-mant-sup-2"

/** WHERE del tile «OC emitidas» / «Gasto en OC» del período en curso. */
async function tileConditions() {
  state.calls.length = 0
  await getOperationalPeriodMetrics(session, { period: PERIOD, now: NOW })
  const current = state.calls.find((call) => {
    if (call.table !== "purchase_orders" || !call.keys.includes("value")) return false
    const inlined = conditions(call.where).join(" and ")
    return inlined.includes("'2026-11-01'") && inlined.includes("'2026-12-01'")
  })
  if (!current) throw new Error("No se encontró la consulta del período en curso")
  return conditions(current.where)
}

/** WHERE de la lista: el que ejecuta `/compras` al abrir el href del destino. */
function listConditions(href: string) {
  const params = parseListParams(Object.fromEntries(new URL(href, "http://x").searchParams.entries()))
  return conditions(comprasIssuedListWhere(params))
}

const SUPPLIER_CONDITION = `"purchase_orders"."supplier_id" = '${PROVEEDOR}'`

describe("UIUX-08 · la cifra «OC emitidas» y la lista de destino coinciden", () => {
  it("la lista aplica exactamente el WHERE del tile más el proveedor de la fila: mismo recuento", async () => {
    const tile = await tileConditions()
    const list = listConditions(issuedViewHref({ period: PERIOD, now: NOW, proveedor: PROVEEDOR }))

    // El tile de una fila del Pareto es este mismo WHERE acotado a ese proveedor.
    // Con los conjuntos iguales, las dos consultas devuelven el mismo número.
    expect(list).toEqual([...tile, SUPPLIER_CONDITION].sort())

    // Y la lista no es la bandeja: su WHERE no filtra por borrador ni anulada.
    expect(list.join(" ")).toContain("'sent'")
    expect(list.join(" ")).not.toMatch(/'draft'|'cancelled'/)
  })

  it("el WHERE del tile trae la definición de OC emitida y los dos bordes de la ventana", async () => {
    const tile = await tileConditions()

    expect(tile).toEqual(expect.arrayContaining([
      `"purchase_orders"."deleted_at" is null`,
      `"purchase_orders"."issued_at" is not null`,
      `"purchase_orders"."issued_at" >= '2026-11-01'`,
      `"purchase_orders"."issued_at" < '2026-12-01'`,
    ]))
    // Seis estados activos; ni borrador ni anulada.
    expect(tile.join(" ")).toContain("'sent', 'partially_office_received', 'office_received', 'partially_received', 'received', 'closed'")
  })

  it("sin proveedor la lista es el tile tal cual", async () => {
    expect(listConditions(issuedViewHref({ period: PERIOD, now: NOW }))).toEqual(await tileConditions())
  })

  it("control negativo: la bandeja no comparte esas condiciones (es el defecto)", () => {
    const inbox = conditions(comprasInboxSql({ invoicePendingOnly: false })).join(" and ")

    expect(inbox).toContain(`"deleted_at" is null`)
    expect(inbox).toContain(`"status" in`)
    // La bandeja filtra por `draft`/`cancelled` y no por fecha de emisión: ninguna
    // OC emitida podía aparecer en el destino anterior.
    expect(inbox).not.toMatch(/issued_at/)
  })

  it("el href abre la vista, conserva la ventana inclusiva y lleva faena y proveedor cuando existen", () => {
    const params = new URL(
      issuedViewHref({ period: "trimestre", now: NOW, faena: "ws-sur", proveedor: PROVEEDOR }),
      "http://x",
    ).searchParams

    expect(params.get("estado")).toBe(ISSUED_VIEW_ESTADO)
    // Trimestre en curso: [2026-10-01, 2027-01-01) → hasta inclusivo 2026-12-31.
    expect(params.get("desde")).toBe("2026-10-01")
    expect(params.get("hasta")).toBe("2026-12-31")
    expect(params.get("faena")).toBe("ws-sur")
    expect(params.get("proveedor")).toBe(PROVEEDOR)
  })

  it("sin faena ni proveedor no inventa filtros, y el rango explícito manda sobre el período", () => {
    const params = new URL(issuedViewHref({ period: PERIOD, now: NOW }), "http://x").searchParams
    expect(params.has("faena")).toBe(false)
    expect(params.has("proveedor")).toBe(false)

    // El rango inclusivo que ya calcula una pantalla (Analítica, Reportes) no se toca.
    const explicit = new URL(issuedViewHref({ desde: "2026-11-04", hasta: "2026-12-03" }), "http://x").searchParams
    expect(explicit.get("desde")).toBe("2026-11-04")
    expect(explicit.get("hasta")).toBe("2026-12-03")
  })
})
