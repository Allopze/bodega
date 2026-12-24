/** Recorre las salidas de respaldo por cuenta del servicio `peajes`: al consultar un portal y al probarlas. */
import { exitRoute, exitsToCheck, recordExit, rememberExit, type ExitAccess } from "./exits"
import type { ResultadoConsulta } from "./portales/consultar"
import { mensajeError } from "./portales/dominio/errores"
import { abrirTunel, probarSalida } from "./portales/navegador/tunel"

type Say = (message: string) => void

/** Para el registro del servicio: el motivo y lo que respondió `ssh`. */
const detail = (error: unknown) =>
  mensajeError(error) + (error instanceof Error && typeof error.cause === "string" ? ` [${error.cause}]` : "")

/** Abre una salida y deja anotado cómo respondió. `null` si no se puede usar. */
async function openExit(exit: ExitAccess, { say, log, stop }: { say: Say; log: Say; stop: AbortSignal }) {
  try {
    const tunnel = await abrirTunel(exit, stop)
    await recordExit(exit.id, { error: null, hostKey: tunnel.huella })
    return tunnel
  } catch (error) {
    if (stop.aborted) return null
    log(`Salida ${exit.name}: ${detail(error)}`)
    say(`No se pudo salir por ${exit.name}: ${mensajeError(error)}`)
    await recordExit(exit.id, { error: mensajeError(error) })
    return null
  }
}

/**
 * Consulta por el servidor y, si el portal no le abre, por cada salida. Sólo cambia de salida cuando la conexión no
 * sirvió: una clave rechazada se rechaza igual desde cualquier parte, y repetirla puede bloquear la cuenta.
 * Devuelve `null` si la detuvieron antes de abrir el portal.
 */
export async function askThroughExits(
  account: string,
  to: { say: Say; log: Say; stop: AbortSignal },
  ask: (proxy?: string) => Promise<ResultadoConsulta>,
): Promise<ResultadoConsulta | null> {
  const route = await exitRoute(account)
  const tried: string[] = []
  let result: ResultadoConsulta | null = null
  for (const exit of route) {
    if (to.stop.aborted) return result
    const tunnel = exit && (await openExit(exit, to))
    if (exit && !tunnel) continue
    const name = exit?.name ?? "el servidor"
    if (exit || tried.length) to.say(`Saliendo por ${name}.`)
    try {
      result = await ask(tunnel?.proxy)
    } finally {
      tunnel?.cerrar()
    }
    if (to.stop.aborted) return result
    if (!result.bloqueado) {
      await rememberExit(account, exit)
      return result
    }
    tried.push(name)
    if (route.length > 1) to.say(`El portal no abrió por ${name}.`)
  }
  if (result && tried.length > 1) result.error += ` Se intentó por ${new Intl.ListFormat("es-CL").format(tried)}.`
  return result
}

let checking = false

/** Prueba las salidas que alguien pidió revisar. No espera a la cola: una consulta puede tomar muchos minutos. */
export async function checkExits(log: Say) {
  if (checking) return
  checking = true
  try {
    for (const exit of await exitsToCheck()) {
      try {
        await recordExit(exit.id, { error: null, hostKey: await probarSalida(exit) })
        log(`Salida ${exit.name}: funciona.`)
      } catch (error) {
        log(`Salida ${exit.name}: ${detail(error)}`)
        await recordExit(exit.id, { error: mensajeError(error) })
      }
    }
  } finally {
    checking = false
  }
}
