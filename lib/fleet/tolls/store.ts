import { createHash } from "node:crypto"
import { db } from "@/db"
import { tollCharges, tollImports } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { activeLots } from "./lots"
import { monthRange } from "./months"
import type { IntentoCuenta } from "./portales/dominio/cobertura"
import { claveTransito, sinHora } from "./portales/dominio/modelos"

type Charge = Omit<typeof tollCharges.$inferInsert, "revision">

/** Guarda un lote con sus cobros; quien llama ya decidió que corresponde guardarlo. */
export async function insertLot(lot: typeof tollImports.$inferInsert, charges: Charge[]) {
  await db.transaction(async (tx) => {
    await tx.insert(tollImports).values(lot)
    for (let i = 0; i < charges.length; i += 500)
      await tx.insert(tollCharges).values(charges.slice(i, i + 500).map((c) => ({ ...c, revision: lot.revision })))
  })
}

/**
 * Guarda lo que un portal entregó de una cuenta y un mes como un lote nuevo, sin tocar los
 * anteriores: cuál vale lo decide `activeLots`.
 *
 * - Una consulta fallida o una parcial vacía no se guarda: no dice nada de los cobros.
 * - Un mes que no ha terminado queda parcial aunque el portal cuadre: todavía faltan días.
 * - Una parcial no se guarda si el mes ya tiene una consulta aceptada.
 */
export async function storeResult(intento: IntentoCuenta, month: string, author: string): Promise<"stored" | "same" | "skipped"> {
  const { cuentaId: account, transitos } = intento
  const accepted = intento.cobertura === "completa" || intento.cobertura === "sin_movimientos_confirmado"
  const official = accepted && intento.consultadaEl > monthRange(month).to
  const coverage = accepted && !official ? "incompleta" : intento.cobertura
  if (coverage === "fallida" || (coverage === "incompleta" && !transitos.length)) return "skipped"

  const charges = transitos
    .map((t) => ({
      key: claveTransito(t),
      day: t.fechaHora.slice(0, 10),
      local: t.fechaHora,
      timeKnown: !sinHora(t.fechaHora, t.horaInformada),
      account,
      plate: t.patente,
      point: t.puntoCobro,
      direction: t.sentido ?? null,
      category: t.categoria?.trim() || null,
      amount: t.monto,
    }))
    .sort((a, b) => a.key.localeCompare(b.key))
  const digest = createHash("sha256").update(JSON.stringify([coverage, official, charges])).digest("hex")

  const current = (await activeLots(month, month)).get(month + account)
  if (current?.digest === digest) return "same"
  if (!official && current && current.coverage[account] !== "incompleta") return "skipped"

  await insertLot(
    {
      month,
      revision: intento.consultadaEl.replaceAll("-", "") + "-" + nanoid(),
      previous: current?.revision ?? null,
      digest,
      author,
      official,
      coverage: { [account]: coverage },
    },
    charges,
  )
  return "stored"
}
