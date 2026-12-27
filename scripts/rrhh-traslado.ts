/**
 * scripts/rrhh-traslado.ts
 *
 * Corre a mano el traslado de Recursos Humanos desde Talana (`docs/rrhh/contrato.md`, § 5):
 *
 *   npx tsx --env-file=.env.local scripts/rrhh-traslado.ts            # simula
 *   npx tsx --env-file=.env.local scripts/rrhh-traslado.ts --apply    # aplica
 *
 * Por defecto SIMULA, sin importar el modo configurado, que sólo gobierna a la tarea de cada mañana: lee Talana y deja la
 * corrida con lo que haría, sin tocar nada más. Usa la clave de la sincronización de trabajadores, y guarda los
 * contactos enmascarados o reales según lo configurado en Recursos Humanos › Traslado.
 *
 * Toma el mismo candado que la tarea y que el botón de la pantalla, así que no se pisan. Imprime sólo totales por dato,
 * resultado y motivo: NUNCA nombres, RUT ni montos. El detalle por persona se ve en la pantalla.
 *
 * Código de salida: 0 si la corrida terminó (aun `partial` o `blocked`: se leen en lo impreso); 1 si falló o si otra
 * tenía el candado.
 */
import { pathToFileURL } from "node:url"
import { asc, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import { hrTransferItems } from "@/db/schema"
import { errorCodeOf } from "@/lib/integrations/talana/hr/hr-failure"
import { BLOCK_MESSAGES, transferErrorMessage } from "@/lib/integrations/talana/hr/hr-messages"
import { TRANSFER_KEYS } from "@/lib/integrations/talana/hr/hr-snapshot"
import { HR_TRANSFER_JOB, runHrTransfer, type HrTransferMode, type HrTransferResult } from "@/lib/integrations/talana/hr/hr-transfer"
import { withCronLock } from "@/lib/services/cron-lock"

const COLUMNS = ["received", "current", "archived", "rejected", "created", "updated", "unchanged", "voided"] as const
const HEADERS = ["recibidos", "pasan", "fuera", "rechazados", "nuevos", "cambian", "igual", "anulados"]

async function printResult({ runId, mode, status, blockReason, summary }: HrTransferResult) {
  console.log(`\nCorrida ${runId}`)
  console.log(`  modo:      ${mode}`)
  console.log(`  estado:    ${status}`)
  if (blockReason) console.log(`  se detuvo: ${BLOCK_MESSAGES[blockReason].title}`)
  console.log(`  contactos: ${summary.contactMasked ? "enmascarados" : "reales"}`)
  console.log(`  consultas: ${summary.requests} en ${Math.round(summary.durationMs / 1000)} s`)

  console.log(`\n${"".padEnd(12)}${HEADERS.map((header) => header.padStart(11)).join("")}`)
  for (const key of TRANSFER_KEYS) {
    console.log(`${key.padEnd(12)}${COLUMNS.map((column) => String(summary[key][column]).padStart(11)).join("")}`)
  }
  const { balanceCheck, comparison } = summary
  console.log(`\nSaldos: ${balanceCheck.compared} comparados, ${balanceCheck.equal} iguales, ${balanceCheck.different} distintos`)
  console.log(`Ausencias: ${comparison.onlyInTalana} sólo en Talana, ${comparison.onlyInChome} sólo en Chome, ${comparison.confirmed} envíos confirmados`)

  const { entity, outcome, reasonCode } = hrTransferItems
  const tally = await db.select({ entity, outcome, reasonCode, count: sql<number>`count(*)::int` }).from(hrTransferItems)
    .where(eq(hrTransferItems.runId, runId)).groupBy(entity, outcome, reasonCode).orderBy(asc(entity), asc(outcome), asc(reasonCode))
  console.log("\nQué quedó anotado (dato / resultado / motivo)")
  if (tally.length === 0) console.log("  nada")
  for (const row of tally) console.log(`  ${row.entity.padEnd(12)}${row.outcome.padEnd(14)}${(row.reasonCode ?? "-").padEnd(34)}${row.count}`)
}

export async function main(argv = process.argv): Promise<number> {
  const mode: HrTransferMode = argv.includes("--apply") ? "apply" : "simulate"
  console.log(`Traslado de Recursos Humanos desde Talana, modo ${mode}${mode === "simulate" ? " (no cambia nada)" : ""}`)
  try {
    const result = await withCronLock(HR_TRANSFER_JOB, () => runHrTransfer({ trigger: "manual", mode }), { ledger: false })
    if ("skipped" in result) {
      console.error("Otra corrida del traslado está en curso. Reintenta cuando termine.")
      return 1
    }
    await printResult(result)
    return 0
  } catch (error) {
    // Sólo el código: un mensaje de error podría arrastrar datos de alguien.
    const code = errorCodeOf(error)
    console.error(`El traslado falló: ${code}. ${transferErrorMessage(code)}`)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      // Un error que no es de la corrida (p. ej. la base no responde): sin volcar el stack.
      console.error(error instanceof Error ? error.name : "Error")
      process.exit(1)
    },
  )
}
