import { createHash } from "node:crypto"
import { eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { tollImports } from "@/db/schema"
import { addDaysToPlainDate } from "@/lib/utils"
import { accountId } from "./catalog"
import { insertLot } from "./store"

const id = z.string().trim().min(1).max(160)
const batch = z.object({
  version: z.literal(2),
  fuente: z.literal("peajes-scrapper"),
  revision: id.regex(/^\d{8}-[a-zA-Z0-9_-]+$/),
  revisionAnterior: id.nullable(),
  estado: z.enum(["preliminar", "definitivo"]),
  periodoDesde: z.iso.date(),
  periodoHasta: z.iso.date(),
  totalMonto: z.number().int(),
  totalFilas: z.number().int(),
  totalTransacciones: z.number().int(),
  cuentas: z.array(
    z.object({
      cuentaId: accountId,
      origen: z.enum(["manual", "automatico"]),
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
        puntoCobro: id,
        sentido: z.string().max(160).nullish(),
        categoria: z.string().max(160).nullish(),
        monto: z.number().int().min(-2147483647).max(2147483647),
      }),
    )
    .max(100000),
})
export class BatchError extends Error {}
export function validateBatch(raw: string) {
  const result = batch.safeParse(JSON.parse(raw))
  if (!result.success)
    throw new BatchError("Formato de lote v2 inválido en " + (result.error.issues[0]?.path.join(".") || "la raíz") + ".")
  const b = result.data,
    rows = b.transitos,
    accounts = new Set(b.cuentas.map((a) => a.cuentaId))
  if (b.estado === "definitivo")
    throw new BatchError("Un cierre definitivo sólo sale de consultar los portales. Usa un lote preliminar.")
  const month = b.periodoDesde.slice(0, 7)
  if (
    !b.periodoDesde.endsWith("-01") ||
    b.periodoHasta.slice(0, 7) !== month ||
    !addDaysToPlainDate(b.periodoHasta, 1).endsWith("-01") ||
    accounts.size !== b.cuentas.length ||
    !accounts.size ||
    b.totalFilas !== rows.length ||
    b.totalTransacciones !== rows.length ||
    b.totalMonto !== rows.reduce((s, r) => s + r.monto, 0) ||
    new Set(rows.map((r) => r.clave)).size !== rows.length ||
    rows.some((r) => !accounts.has(r.cuentaId) || !r.fechaHora.startsWith(month + "-")) ||
    rows.some((r) => r.horaInformada === false && !r.fechaHora.endsWith("T00:00:00"))
  )
    throw new BatchError("Período, estado o totales inconsistentes.")
  for (const a of b.cuentas) {
    const items = rows.filter((r) => r.cuentaId === a.cuentaId)
    if (
      a.filas !== items.length ||
      a.monto !== items.reduce((s, r) => s + r.monto, 0) ||
      (a.cobertura === "completa" && (!items.length || a.origen !== "automatico")) ||
      (a.cobertura === "sin_movimientos_confirmado" && (items.length > 0 || a.origen !== "automatico"))
    )
      throw new BatchError("Cobertura o detalle inconsistente.")
  }
  return b
}
/**
 * Carga manual de un archivo de cobros, siempre preliminar. No reemplaza lo que ya entregó un
 * portal: entre lotes manda la regla de `activeLots`.
 */
export async function receiveBatch(raw: string, author: string) {
  const b = validateBatch(raw)
  const digest = createHash("sha256").update(raw).digest("hex")
  const [known] = await db.select().from(tollImports).where(eq(tollImports.revision, b.revision))
  if (known) {
    if (known.digest !== digest) throw new BatchError("La revisión ya existe con otro contenido.")
    return { duplicate: true }
  }
  await insertLot(
    {
      month: b.periodoDesde.slice(0, 7),
      revision: b.revision,
      previous: b.revisionAnterior,
      digest,
      author,
      official: false,
      coverage: Object.fromEntries(b.cuentas.map((a) => [a.cuentaId, a.cobertura])),
    },
    b.transitos.map((r) => ({
      key: r.clave,
      day: r.fechaHora.slice(0, 10),
      local: r.fechaHora,
      timeKnown: r.horaInformada ?? !r.fechaHora.endsWith("T00:00:00"),
      account: r.cuentaId,
      plate: r.patente,
      point: r.puntoCobro,
      direction: r.sentido,
      category: r.categoria?.trim() || null,
      amount: r.monto,
    })),
  )
  return { duplicate: false }
}
