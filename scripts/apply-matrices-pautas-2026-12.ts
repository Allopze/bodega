/**
 * Carga de las matrices de mantención aprobadas el 2026-12-02 (`docs/mantencion/matrices-2026-12/PLAN.md`, §4): las 10 pautas,
 * las unidades que decidió el usuario, la asignación por tipo, las características iniciales, el re-anclaje de las preventivas
 * declaradas y el retiro de las pautas viejas. Ver `lib/services/mantencion/matrices-2026/apply.ts`.
 *
 *   npx tsx scripts/apply-matrices-pautas-2026-12.ts --actor <correo>                     # simulación (por defecto)
 *   npx tsx scripts/apply-matrices-pautas-2026-12.ts --actor <correo> --dry-run            # igual, explícito
 *   npx tsx scripts/apply-matrices-pautas-2026-12.ts --actor <correo> --apply              # escribe, en una transacción
 *   npx tsx scripts/apply-matrices-pautas-2026-12.ts --actor <correo> --apply --force      # escribe aunque ya esté aplicada
 *   ... --json <ruta>                                                                      # además, el informe en JSON
 *
 * MODO. Sin `--apply`, con `--dry-run` o con `DRY_RUN=1` la carga corre entera y la transacción se revierte: el informe es el
 * mismo que daría la aplicación. Solo `--apply` (sin `DRY_RUN=1` ni `--dry-run`) escribe. `--actor` es obligatorio: quien firma
 * la carga es un usuario activo de la plataforma, por correo. Una carga de una sola vez: si la bitácora ya tiene una aplicación con
 * cambios, `--apply` se rechaza y pide `--force`. La simulación siempre corre y dice la fecha de la aplicación anterior.
 *
 * Código de salida: 0 si no queda nada pendiente de decidir; 2 si queda algo (pautas distintas, con borrador sin publicar o
 * conservadas; equipos omitidos; datos por confirmar): el informe lo lista al final; 1 si la carga se detuvo (nada se escribió).
 */
import { writeFileSync } from "node:fs"
import { db } from "@/db"
import { applyMatrices } from "@/lib/services/mantencion/matrices-2026/apply"
import { formatMatricesInforme, pendientesDeDecision } from "@/lib/services/mantencion/matrices-2026/apply-report"

function argValue(flag: string): string | null {
  const at = process.argv.indexOf(flag)
  return at >= 0 ? process.argv[at + 1] ?? null : null
}

async function main() {
  const actor = argValue("--actor")
  if (!actor) throw new Error("Falta --actor <correo>: el usuario activo que firma la carga.")
  const dryRun = !process.argv.includes("--apply") || process.argv.includes("--dry-run") || process.env.DRY_RUN === "1"
  const force = process.argv.includes("--force")
  const informe = await applyMatrices(db, { actorEmail: actor, dryRun, force })
  console.log(formatMatricesInforme(informe))
  const jsonPath = argValue("--json")
  if (jsonPath) writeFileSync(jsonPath, `${JSON.stringify(informe, null, 2)}\n`)
  if (pendientesDeDecision(informe).length > 0) process.exitCode = 2
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  },
)
