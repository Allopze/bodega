import { sql } from "drizzle-orm"
import type { DB } from "@/db"
import { auditEntityLabel } from "@/components/admin/audit-labels"
import { addDaysToPlainDate, chileDayStartInstant } from "@/lib/utils"

const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * `YYYY-MM-DD` que existe en el calendario. `2026-02-31` pasa la forma pero no
 * es un día: `Date.parse` lo corre al 3 de marzo, así que se compara la ida y
 * vuelta.
 */
function isCalendarDate(value: string): boolean {
  if (!PLAIN_DATE.test(value)) return false
  try {
    return addDaysToPlainDate(value, 0) === value
  } catch {
    return false
  }
}

export interface AuditDateRange {
  /** Instante UTC (inclusive) en que empieza el día chileno `desde`. */
  fromInstant?: string
  /** Instante UTC (exclusivo) en que empieza el día chileno siguiente a `hasta`. */
  toInstantExclusive?: string
  /** Fecha válida que se aplicó, o vacío si no venía o no era un día. */
  desde: string
  hasta: string
  /** Campos que llegaron con algo que no es una fecha y se ignoraron. */
  invalid: ("desde" | "hasta")[]
}

/**
 * M24: `desde`/`hasta` se comparaban como literal sin zona contra un
 * `timestamptz`, así que el día era el UTC (corría 3–4 horas respecto del
 * chileno) y una fecha que no existía llegaba a Postgres y daba un 500. Ahora
 * el rango es el día civil chileno completo —`[inicio de desde, inicio del día
 * siguiente a hasta)`, con su horario de verano— y lo que no es una fecha se
 * ignora y se avisa.
 */
export function parseAuditDateRange(rawFrom: string, rawTo: string): AuditDateRange {
  const invalid: AuditDateRange["invalid"] = []
  const desde = rawFrom && isCalendarDate(rawFrom) ? rawFrom : ""
  const hasta = rawTo && isCalendarDate(rawTo) ? rawTo : ""
  if (rawFrom && !desde) invalid.push("desde")
  if (rawTo && !hasta) invalid.push("hasta")
  return {
    desde,
    hasta,
    invalid,
    fromInstant: desde ? chileDayStartInstant(desde) : undefined,
    toInstantExclusive: hasta ? chileDayStartInstant(addDaysToPlainDate(hasta, 1)) : undefined,
  }
}

export interface AuditEntityTypeOption {
  value: string
  label: string
}

function rowsOf(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>
  const maybe = result as { rows?: unknown }
  return Array.isArray(maybe.rows) ? (maybe.rows as Array<Record<string, unknown>>) : []
}

/**
 * Tipos de entidad que existen en la bitácora, con su etiqueta en español, para
 * el selector «Tipo de entidad» (antes había que escribir `purchase_order`).
 *
 * Recorre el índice `audit_log_entity_idx` saltando de un tipo al siguiente
 * (un sondeo por tipo, ~100) en vez de leer la tabla entera con `DISTINCT`.
 */
export async function listAuditEntityTypes(db: DB): Promise<AuditEntityTypeOption[]> {
  const result = await db.execute(sql`
    WITH RECURSIVE types AS (
      (SELECT entity_type FROM audit_log ORDER BY entity_type LIMIT 1)
      UNION ALL
      SELECT (
        SELECT a.entity_type FROM audit_log a
        WHERE a.entity_type > types.entity_type
        ORDER BY a.entity_type
        LIMIT 1
      )
      FROM types
      WHERE types.entity_type IS NOT NULL
    )
    SELECT entity_type FROM types WHERE entity_type IS NOT NULL
  `)
  return auditEntityTypeOptions(rowsOf(result).map((row) => String(row.entity_type)))
}

/** Opciones ordenadas por lo que se lee; la clave técnica sólo desempata. */
export function auditEntityTypeOptions(types: readonly string[]): AuditEntityTypeOption[] {
  const options = [...new Set(types)].map((value) => ({ value, label: auditEntityLabel(value) }))
  // Dos claves con la misma etiqueta (`template` y `email_template`) serían dos
  // opciones idénticas: la clave las distingue.
  const repeated = new Set(options.map((o) => o.label).filter((label, i, all) => all.indexOf(label) !== i))
  return options
    .map((o) => repeated.has(o.label) ? { ...o, label: `${o.label} (${o.value})` } : o)
    .sort((a, b) => a.label.localeCompare(b.label, "es") || a.value.localeCompare(b.value))
}
