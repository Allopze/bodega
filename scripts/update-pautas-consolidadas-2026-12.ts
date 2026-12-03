/**
 * Actualiza las 10 pautas de producción a la planilla «Pautas de mantención consolidadas» (2026-12). Ver
 * `lib/services/mantencion/matrices-2026/consolidada-apply.ts`. Sólo cambia lo esperado (E1, E2, N5); cualquier otra diferencia
 * detiene la carga entera y el informe dice qué punto y por qué.
 *
 *   npx tsx scripts/update-pautas-consolidadas-2026-12.ts --actor <correo> --source <xlsx>          # simulación (por defecto)
 *   npx tsx scripts/update-pautas-consolidadas-2026-12.ts --actor <correo> --source <xlsx> --apply  # escribe, en una transacción
 *   ... --source-json <ruta>        en lugar de --source: la planilla ya leída (JSON de --prepare), sin exceljs
 *   ... --revert                    simula la reversión de la última aplicación (con --apply, la escribe)
 *   ... --json <ruta>               además, el informe en JSON
 *   npx tsx scripts/update-pautas-consolidadas-2026-12.ts --prepare <out.json> --source <xlsx>      # lee y valida, escribe el JSON
 *
 * MODO. Sin `--apply`, con `--dry-run` o con `DRY_RUN=1`, la carga corre entera y la transacción se revierte. Sólo `--apply` escribe.
 * `--actor` es obligatorio: quien firma es un usuario activo, por correo. La planilla sale de `--source` (xlsx, requiere exceljs),
 * `--source-json` (JSON de `--prepare`, sin patentes) o `globalThis.__CONSOLIDADA__`, que es la forma del bundle por stdin de
 * producción. Los argumentos también pueden venir en `globalThis.__CONSOLIDADA_ARGV__` (mismo formato que argv, sin el nombre del
 * programa) cuando el bundle corre por stdin.
 *
 * Código de salida: 0 sin diferencias no esperadas (la simulación o la aplicación salió bien); 2 hay diferencias no esperadas y no se
 * escribió nada; 1 la planilla no pasó la validación o hubo un error (nada se escribió).
 */
import { readFileSync, writeFileSync } from "node:fs"
import { codigoDeSalida, formatConsolidadaInforme } from "@/lib/services/mantencion/matrices-2026/consolidada-report"
import { validateConsolidada, type ConsolidadaSource } from "@/lib/services/mantencion/matrices-2026/consolidada-source"

const argv: string[] = (globalThis as { __CONSOLIDADA_ARGV__?: string[] }).__CONSOLIDADA_ARGV__ ?? process.argv.slice(2)

function valor(flag: string): string | null {
  const at = argv.indexOf(flag)
  return at >= 0 ? argv[at + 1] ?? null : null
}

const tiene = (flag: string) => argv.includes(flag)

/** La planilla: xlsx (import diferido: sólo aquí se necesita exceljs), JSON de --prepare, o la fuente embebida del bundle. */
async function cargarFuente(): Promise<ConsolidadaSource | null> {
  const xlsx = valor("--source")
  if (xlsx) {
    const { readConsolidadaXlsx } = await import("@/lib/services/mantencion/matrices-2026/consolidada-xlsx")
    return readConsolidadaXlsx(xlsx)
  }
  const json = valor("--source-json")
  if (json) return JSON.parse(readFileSync(json, "utf8")) as ConsolidadaSource
  return (globalThis as { __CONSOLIDADA__?: ConsolidadaSource }).__CONSOLIDADA__ ?? null
}

/** Resumen de la validación para `--prepare`: los totales que el usuario debe ver antes de aplicar. */
function resumenDeFuente(source: ConsolidadaSource): string {
  const total = source.totalResumen
  const niveles = Object.entries(total.niveles).map(([nivel, cantidad]) => `${nivel} ${cantidad}`).join(", ")
  return [
    `Pautas: ${source.resumen.length} (cabecera ${source.cabecera.pautas}).`,
    `Ítems de pauta: ${source.items.length} (cabecera ${source.cabecera.items}); mantención ${total.mantencion}, lubricación ${total.lubricacion}.`,
    `Equipos asignados: ${total.equipos} (cabecera ${source.cabecera.equiposAsignados}); grupos de flota ${source.flota.length}.`,
    `Niveles: ${niveles}.`,
    `Notas de marca: ${source.especificacion.length} (filas de especificación ${source.especificacionFilas}).`,
    `SHA-256: ${source.sha256}.`,
  ].join("\n")
}

async function main() {
  const prepare = valor("--prepare")
  if (prepare) {
    const source = await cargarFuente()
    if (!source) throw new Error("--prepare necesita --source <xlsx>.")
    const errores = validateConsolidada(source)
    console.log(resumenDeFuente(source))
    if (errores.length > 0) {
      console.log(`\nValidación: ${errores.length} error(es). No se escribió el JSON.`)
      for (const error of errores) console.log(`  - ${error}`)
      process.exitCode = 1
      return
    }
    writeFileSync(prepare, `${JSON.stringify(source, null, 1)}\n`)
    console.log(`\nValidación: sin errores. Escrito ${prepare} (sin patentes: sólo ítems, cifras y conteos de flota).`)
    return
  }

  const actor = valor("--actor")
  if (!actor) throw new Error("Falta --actor <correo>: el usuario activo que firma la carga.")
  if (tiene("--apply") && tiene("--dry-run")) throw new Error("--apply y --dry-run no van juntos.")
  const dryRun = !tiene("--apply") || tiene("--dry-run") || process.env.DRY_RUN === "1"
  const revert = tiene("--revert")
  const source = revert ? undefined : (await cargarFuente()) ?? undefined
  if (!revert && !source) throw new Error("Falta la planilla: indica --source <xlsx>, --source-json <ruta> o la fuente embebida.")

  // Import diferido: el prepare y la validación no necesitan la conexión a la base.
  const { db } = await import("@/db")
  const { applyConsolidada } = await import("@/lib/services/mantencion/matrices-2026/consolidada-apply")
  const informe = await applyConsolidada(db, { actorEmail: actor, dryRun, revert, source })
  console.log(formatConsolidadaInforme(informe))
  const jsonPath = valor("--json")
  if (jsonPath) writeFileSync(jsonPath, `${JSON.stringify(informe, null, 2)}\n`)
  process.exitCode = codigoDeSalida(informe)
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  },
)
