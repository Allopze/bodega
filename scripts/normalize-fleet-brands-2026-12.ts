/**
 * Normaliza las marcas y modelos de la flota y el catálogo de marcas de Mantención (2026-12). Ver
 * `lib/services/fleet-brands-2026-12.ts`.
 *
 *   npx tsx scripts/normalize-fleet-brands-2026-12.ts --actor <correo>            # simulación (por defecto)
 *   npx tsx scripts/normalize-fleet-brands-2026-12.ts --actor <correo> --apply    # escribe, en una transacción
 *
 * Sin `--apply` (o con `DRY_RUN=1`) todo corre y se deshace. Los argumentos también pueden venir en
 * `globalThis.__MARCAS_ARGV__` cuando el bundle corre por stdin en producción. Una segunda corrida no cambia nada.
 */
import { db } from "@/db"
import { formatInformeMarcas, normalizarMarcas } from "@/lib/services/fleet-brands-2026-12"

const argv: string[] = (globalThis as { __MARCAS_ARGV__?: string[] }).__MARCAS_ARGV__ ?? process.argv.slice(2)
const valor = (flag: string) => { const at = argv.indexOf(flag); return at >= 0 ? argv[at + 1] ?? null : null }

async function main() {
  const actor = valor("--actor")
  if (!actor) throw new Error("Falta --actor <correo>: el usuario activo que firma la normalización.")
  const dryRun = !argv.includes("--apply") || process.env.DRY_RUN === "1"
  const informe = await normalizarMarcas(db, { actorEmail: actor, dryRun })
  console.log(formatInformeMarcas(informe))
}

main().then(() => process.exit(0), (error) => { console.error(error instanceof Error ? error.message : error); process.exit(1) })
