import { createHash } from "node:crypto"
import { desc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { tollImports, tollCharges } from "@/db/schema"
import { todayInChile, addDaysToPlainDate } from "@/lib/utils"
import { accountId, operators } from "./catalog"

const id = z.string().trim().min(1).max(160)
const batch = z.object({
  version: z.literal(2),
  fuente: z.literal("peajes-scrapper"),
  revision: id.regex(/^\d{8}-[a-zA-Z0-9_-]+$/),
  revisionAnterior: id.nullable(),
  estado: z.enum(["preliminar", "definitivo"]),
  motivos: z.array(z.string()),
  periodoDesde: z.iso.date(),
  periodoHasta: z.iso.date(),
  cuentasEsperadas: z.array(accountId),
  totalMonto: z.number().int(),
  totalFilas: z.number().int(),
  totalTransacciones: z.number().int(),
  cuentas: z.array(
    z.object({
      cuentaId: accountId,
      origen: z.enum(["manual", "automatico"]),
      consultadaEl: z.iso.date().optional(),
      cobertura: z.enum(["completa", "sin_movimientos_confirmado", "incompleta", "fallida"]),
      filas: z.number().int(),
      monto: z.number().int(),
    }),
  ),
  transitos: z
    .array(
      z.object({
        clave: z.string().min(1).max(800),
        cuentaId: accountId,
        patente: z.string().regex(/^[A-Z0-9]{5,10}$/),
        fechaHora: z.iso.datetime({ local: true }).regex(/T\d\d:\d\d:\d\d$/),
        horaInformada: z.boolean().optional(),
        respaldoFaena: z.string().trim().nullish(),
        puntoCobro: id,
        sentido: z.string().max(160).nullish(),
        monto: z.number().int().min(-2147483647).max(2147483647),
      }),
    )
    .max(100000),
})
export class BatchError extends Error {}
export function validateBatch(raw: string, official: boolean) {
  const result = batch.safeParse(JSON.parse(raw))
  if (!result.success) throw new BatchError("Formato de lote v2 inválido.")
  const b = result.data,
    rows = b.transitos,
    accounts = new Set(b.cuentas.map((a) => a.cuentaId)),
    size = Object.keys(operators).length
  const month = b.periodoDesde.slice(0, 7)
  if (
    !b.periodoDesde.endsWith("-01") ||
    b.periodoHasta.slice(0, 7) !== month ||
    !addDaysToPlainDate(b.periodoHasta, 1).endsWith("-01") ||
    new Set(b.cuentasEsperadas).size !== size ||
    accounts.size !== b.cuentas.length ||
    !accounts.size ||
    b.totalFilas !== rows.length ||
    b.totalTransacciones !== rows.length ||
    b.totalMonto !== rows.reduce((s, r) => s + r.monto, 0) ||
    new Set(rows.map((r) => r.clave)).size !== rows.length ||
    rows.some((r) => !accounts.has(r.cuentaId) || !r.fechaHora.startsWith(month + "-")) ||
    rows.some((r) => r.horaInformada === false && !r.fechaHora.endsWith("T00:00:00")) ||
    b.estado !== (official ? "definitivo" : "preliminar")
  )
    throw new BatchError("Período, estado o totales inconsistentes.")
  if (official && (b.motivos.length || b.periodoHasta >= todayInChile() || accounts.size !== size))
    throw new BatchError("Cierre incompleto.")
  for (const a of b.cuentas) {
    const items = rows.filter((r) => r.cuentaId === a.cuentaId)
    if (
      a.filas !== items.length ||
      a.monto !== items.reduce((s, r) => s + r.monto, 0) ||
      (a.cobertura === "completa" && (!items.length || a.origen !== "automatico")) ||
      (a.cobertura === "sin_movimientos_confirmado" && (items.length > 0 || a.origen !== "automatico")) ||
      (official &&
        (!a.consultadaEl ||
          a.consultadaEl <= b.periodoHasta ||
          a.consultadaEl > todayInChile() ||
          items.some((r) => !r.respaldoFaena || r.puntoCobro === "Pórtico s/i") ||
          a.cobertura !== (items.length ? "completa" : "sin_movimientos_confirmado")))
    )
      throw new BatchError("Cobertura o detalle inconsistente.")
  }
  return b
}
export async function receiveBatch(raw: string, author: string, headers?: Headers) {
  const digest = createHash("sha256").update(raw).digest("hex")
  const b = validateBatch(raw, !!headers),
    month = b.periodoDesde.slice(0, 7)
  if (
    headers &&
    (headers.get("idempotency-key") !== b.revision || headers.get("x-content-sha256") !== digest)
  )
    throw new BatchError("Hash de contenido o revisión inválida.")
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(431933)`)
    const [known] = await tx.select().from(tollImports).where(eq(tollImports.revision, b.revision))
    if (known) {
      if (known.digest !== digest) throw new BatchError("La revisión ya existe con otro contenido.")
      return { duplicate: true }
    }
    const [last] = await tx
      .select()
      .from(tollImports)
      .where(eq(tollImports.month, month))
      .orderBy(desc(tollImports.createdAt))
      .limit(1)
    if (
      last &&
      ((last.official && !headers) ||
        last.revision.slice(0, 8) > b.revision.slice(0, 8) ||
        last.previous === b.revision ||
        (last.official && last.revision !== b.revisionAnterior))
    )
      throw new BatchError("La revisión activa es posterior o definitiva.")
    await tx.insert(tollImports).values({
      month,
      revision: b.revision,
      previous: b.revisionAnterior,
      digest,
      author,
      official: !!headers,
      coverage: Object.fromEntries(b.cuentas.map((a) => [a.cuentaId, a.cobertura])),
    })
    for (let i = 0; i < b.transitos.length; i += 500)
      await tx.insert(tollCharges).values(
        b.transitos.slice(i, i + 500).map((r) => ({
          key: r.clave,
          revision: b.revision,
          day: r.fechaHora.slice(0, 10),
          local: r.fechaHora,
          timeKnown: r.horaInformada ?? !r.fechaHora.endsWith("T00:00:00"),
          account: r.cuentaId,
          plate: r.patente,
          point: r.puntoCobro,
          direction: r.sentido,
          amount: r.monto,
        })),
      )
    return { duplicate: false }
  })
}
