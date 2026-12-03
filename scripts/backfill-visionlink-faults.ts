/**
 * Trae de VisionLink (Faults History) las fallas de un rango pasado y las guarda en `visionlink_faults`,
 * para rellenar a mano un hueco que el cron horario no cubrió solo (`fuel-visionlink-hourly` recupera
 * cortes de pocos días por su cuenta; esto es para lo que quedó en `failedWindows` o para un corte largo).
 *
 *   tsx scripts/backfill-visionlink-faults.ts --from=2026-10-01 [--to=2026-11-19]
 *
 * `--from` es obligatorio (`YYYY-MM-DD`); `--to` es hoy por defecto. El rango se parte solo en ventanas de
 * 88 días (la API acepta 3 meses por consulta, 24 hacia atrás) y es idempotente: repetirlo deja las mismas
 * filas (una falla que ya estaba no se duplica; sólo se reescribe si cambió `occurrences` o `received_at`).
 * Usa las credenciales guardadas en la plataforma (o el `.env`) y NO las imprime: sólo el resumen y, por
 * ventana rechazada, su código y estado HTTP.
 *
 * Es la misma corrida del paso de salud del cron horario, así que también reescribe la foto actual de cada
 * equipo (Asset Summary): es idempotente y una llamada más. Un rango que llega al tope de 24 meses puede
 * volver con la ventana más antigua en 400 (`beyondRetention`): no es una falla y no cambia el código de salida.
 *
 * Toma el mismo candado que el paso de salud del cron (`fuel-visionlink-health`): si coincide con una
 * corrida, no arranca y lo dice, en vez de pisar las mismas filas. No escribe en la bitácora de corridas
 * (`ledger: false`): no es el cron.
 *
 * Código de salida 1 si alguna ventana fue rechazada (salvo la de retención); 0 en otro caso.
 */
import { pathToFileURL } from "node:url"
import { syncVisionLinkHealth } from "@/lib/integrations/visionlink/visionlink-health-sync"
import { loadVisionLinkConfig } from "@/lib/integrations/visionlink/visionlink-settings"
import { withCronLock } from "@/lib/services/cron-lock"
import { todayInChile } from "@/lib/utils"

function argValue(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length)
}

function validDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/** Valida `--from`/`--to` (argumentos tal como llegan, sin `node` ni el script). Lanza con un mensaje para quien lo corre. */
export function parseFaultsBackfillArgs(argv: string[], today: string = todayInChile()): { from: string; to: string } {
  const from = argValue(argv, "from")
  const to = argValue(argv, "to") ?? today
  if (!validDate(from)) throw new Error("Falta --from=YYYY-MM-DD (fecha válida). Ejemplo: --from=2026-10-01")
  if (!validDate(to)) throw new Error("--to debe ser una fecha válida YYYY-MM-DD")
  if (from > to) throw new Error("--from no puede ser posterior a --to")
  return { from, to }
}

export async function runFaultsBackfill(
  { from, to }: { from: string; to: string },
  log: (message: string) => void = console.log,
): Promise<{ exitCode: 0 | 1 }> {
  const config = await loadVisionLinkConfig()
  if (!config.hasCredentials) throw new Error("VisionLink no tiene credenciales: configúralas en Combustibles › Ajustes › Integraciones.")

  log(`Fallas de VisionLink: ${from} a ${to}…`)
  const outcome = await withCronLock("fuel-visionlink-health", () => syncVisionLinkHealth(config, { from, to }), { ledger: false })
  if ("skipped" in outcome) throw new Error("Hay una corrida de salud en curso (cron horario): vuelve a intentarlo en unos minutos.")
  log(JSON.stringify(outcome, null, 2))
  return { exitCode: outcome.failedWindows.some((window) => !window.beyondRetention) ? 1 : 0 }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runFaultsBackfill(parseFaultsBackfillArgs(process.argv.slice(2))).then(
    ({ exitCode }) => process.exit(exitCode),
    (error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(1)
    },
  )
}
