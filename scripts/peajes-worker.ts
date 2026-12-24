/**
 * Servicio `peajes`: atiende la cola de consultas a los portales de las concesionarias.
 *
 * Corre aparte de la aplicación (servicio propio en docker-compose) porque necesita Chrome, Firefox,
 * Python y varios minutos por cuenta. Atiende una consulta a la vez: cada portal ve a una persona.
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { portalDeCuenta } from "@/lib/fleet/tolls/portales/adapters/registro"
import { hayTranscriptor, pythonVision } from "@/lib/fleet/tolls/portales/captcha/config"
import { DIR_DATA } from "@/lib/fleet/tolls/portales/config"
import { consultarCuenta } from "@/lib/fleet/tolls/portales/consultar"
import { mensajeError, motivoLegible } from "@/lib/fleet/tolls/portales/dominio/errores"
import { abrirContextoCuenta } from "@/lib/fleet/tolls/portales/navegador/lanzador"
import { askThroughExits, checkExits } from "@/lib/fleet/tolls/exit-chain"
import { createSshKey } from "@/lib/fleet/tolls/exits"
import { readInvoices } from "@/lib/fleet/tolls/invoices"
import { LOGIN_ONLY, NO_LOGIN } from "@/lib/fleet/tolls/options"
import {
  addStep,
  beat,
  claimQuery,
  closeCancelled,
  dropPending,
  finishedBefore,
  finishQuery,
  NOTHING,
  pruneShots,
  releaseQuery,
  saveShot,
  type QueryOutcome,
  type TollQuery,
} from "@/lib/fleet/tolls/queries"
import { readTollAccess } from "@/lib/fleet/tolls/settings"
import { storeResult } from "@/lib/fleet/tolls/store"
import { todayInChile } from "@/lib/utils"

const IDLE_MS = 15_000
/** También es lo que tarda en enterarse de que alguien pidió detener la consulta. */
const BEAT_MS = 10_000
/** Un mes con muchas facturas toma unos 15 minutos; pasado esto el navegador quedó colgado. */
const LIMIT_MS = 45 * 60_000
/** Las capturas y descargas sirven para revisar una falla reciente, no como archivo. */
const KEEP_DAYS = 60

let current: { query: TollQuery; stop: AbortController } | null = null
let stopping = false

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`)

const label = (query: TollQuery) => `[${query.account} ${query.month ?? "ingreso"}]`

/** El detalle de cómo se resuelve un CAPTCHA sólo le sirve a quien revisa el registro. */
const CAPTCHA_DETAIL = /casilla|transcri|audio|tablero|consigna|desaf[ií]o|turnstile|recaptcha/i
const SOLVING = "Resolviendo el CAPTCHA del portal…"
const OPENING = "Abriendo el portal…"

/** El registro del servicio lleva todo; la pantalla, sólo lo que se entiende y sin los datos de acceso. */
function reporter(query: TollQuery, secrets: string[]) {
  let queue = Promise.resolve()
  let last = ""
  return {
    say(message: string) {
      log(`${label(query)} ${message}`)
      const text = message.startsWith("Error: ") ? motivoLegible(message.slice(7)) : message.split("\n")[0]!
      const clean = text.startsWith("Navegador abierto")
        ? OPENING
        : CAPTCHA_DETAIL.test(text)
          ? SOLVING
          : secrets.reduce((acc, secret) => acc.replaceAll(secret, "•••"), text)
      if (clean === last) return
      last = clean
      queue = queue.then(() => addStep(query.id, clean)).catch((error) => log(`Sin registrar el paso: ${mensajeError(error)}`))
    },
    flush: () => queue,
  }
}

async function attend(query: TollQuery, stop: AbortSignal) {
  const portal = portalDeCuenta(query.account)
  const { credentials, mailbox } = await readTollAccess()
  const credential = credentials.get(query.account)
  if (!portal || !credential)
    return finishQuery(query.id, { ...NOTHING, error: "La concesionaria no tiene usuario y clave guardados." })

  const { say, flush } = reporter(query, [credential.usuario, credential.clave])
  const month = query.month ?? todayInChile().slice(0, 7)
  const result = await askThroughExits(query.account, { say, log, stop }, (proxy) =>
    consultarCuenta({
      portal,
      periodo: month,
      credenciales: credential,
      buzon: mailbox,
      leerFacturas: () => readInvoices(portal, month),
      id: query.id,
      log: say,
      proxy,
      soloIngreso: query.month === null,
      detener: stop,
      guardarCaptura: (jpeg) => saveShot(query.id, jpeg),
    }),
  )
  if (stop.aborted || !result) {
    say("Detenida a pedido de una persona.")
    await flush()
    return closeCancelled(query.id)
  }
  const { intento, error, sinIngreso } = result
  if (query.month === null && !error) {
    say("El usuario y la clave funcionan.")
    await flush()
    return finishQuery(query.id, { ...NOTHING, coverage: LOGIN_ONLY })
  }
  const outcome: QueryOutcome = {
    coverage: sinIngreso ? NO_LOGIN : intento.cobertura,
    passes: intento.transitos.length,
    error,
    notices: intento.avisos,
    repeated: intento.cobrosRepetidos.map((r) => ({
      plate: r.patente,
      at: r.fechaHora,
      point: r.puntoCobro,
      amount: r.monto,
      invoice: r.documento,
    })),
  }
  if (!error) say(`Guardado: ${await storeResult(intento, month, query.author ?? "automático")}.`)
  await flush()
  await finishQuery(query.id, outcome)
  if (sinIngreso) await dropPending(query.account, "No se consultó porque la cuenta no pudo ingresar al portal.")
}

async function prune() {
  await pruneShots()
  const dir = resolve(DIR_DATA, "consultas")
  if (!existsSync(dir)) return
  for (const id of await finishedBefore(KEEP_DAYS, readdirSync(dir))) rmSync(resolve(dir, id), { recursive: true, force: true })
}

/** `--comprobar`: abre los dos navegadores como en una consulta y carga los resolvers. Corre al armar la imagen. */
async function selfCheck() {
  for (const concesionaria of ["autopista_central", "costanera_norte"]) {
    const { context, motor } = await abrirContextoCuenta("comprobacion", {
      concesionaria,
      dirDescargas: resolve(DIR_DATA, "comprobacion"),
    })
    const page = await context.newPage()
    await page.goto("data:text/html,<title>listo</title>")
    if ((await page.title()) !== "listo") throw new Error(`${motor} abrió, pero no muestra páginas.`)
    await context.close()
    log(`${motor}: listo.`)
  }
  if (!hayTranscriptor()) throw new Error("Falta ffmpeg o el Python del resolver de audio.")
  execFileSync(pythonVision(), ["-c", "import onnxruntime, numpy, PIL"], { stdio: "inherit" })
  log("Resolvers de CAPTCHA: listos.")

  const { privateKey, publicKey } = createSshKey()
  const file = resolve(DIR_DATA, "comprobacion", "llave")
  mkdirSync(resolve(DIR_DATA, "comprobacion"), { recursive: true })
  writeFileSync(file, privateKey, { mode: 0o600 })
  const read = execFileSync("ssh-keygen", ["-y", "-f", file], { encoding: "utf8" })
  rmSync(file)
  if (!read.startsWith(publicKey)) throw new Error("ssh no lee la llave de las salidas de respaldo.")
  execFileSync("cloudflared", ["--version"], { stdio: "inherit" })
  log("Salidas de respaldo: listas.")
}

async function main() {
  log("Servicio de peajes en marcha.")
  setInterval(() => {
    const running = current
    void beat(running?.query.id)
      .then(({ cancelled }) => cancelled && running?.stop.abort())
      .catch((error) => log(`Sin latido: ${mensajeError(error)}`))
    void checkExits(log).catch((error) => log(`Salidas: ${mensajeError(error)}`))
  }, BEAT_MS)
  await beat().catch(() => {})
  while (!stopping) {
    try {
      const query = await claimQuery()
      if (query) {
        const stop = new AbortController()
        current = { query, stop }
        const limit = setTimeout(() => {
          log(`${label(query)} Pasó el tiempo máximo; se reinicia el servicio.`)
          void finishQuery(query.id, { ...NOTHING, error: "La consulta superó los 45 minutos." }).finally(() => process.exit(1))
        }, LIMIT_MS)
        try {
          await attend(query, stop.signal)
        } catch (error) {
          log(`${label(query)} ${mensajeError(error)}`)
          await finishQuery(query.id, { ...NOTHING, error: "No se pudo guardar el resultado de la consulta." })
        } finally {
          clearTimeout(limit)
          current = null
        }
        await prune()
        continue
      }
    } catch (error) {
      log(`Cola: ${mensajeError(error)}`)
    }
    await wait(IDLE_MS)
  }
}

for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => {
    if (stopping) return
    stopping = true
    log("Apagando.")
    void (current ? releaseQuery(current.query.id) : Promise.resolve()).catch(() => {}).finally(() => process.exit(0))
  })

if (process.argv.includes("--comprobar"))
  selfCheck().then(
    () => process.exit(0),
    (error) => {
      log(`Comprobación fallida: ${mensajeError(error)}`)
      process.exit(1)
    },
  )
else void main()
