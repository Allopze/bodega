/**
 * Servicio `peajes`: atiende la cola de consultas a los portales de las concesionarias.
 *
 * Corre aparte de la aplicación (servicio propio en docker-compose) porque necesita Chrome, Firefox,
 * Python y varios minutos por cuenta. Atiende una consulta a la vez: cada portal ve a una persona.
 */
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, rmSync } from "node:fs"
import { resolve } from "node:path"
import { portalDeCuenta } from "@/lib/fleet/tolls/portales/adapters/registro"
import { hayTranscriptor, pythonVision } from "@/lib/fleet/tolls/portales/captcha/config"
import { DIR_DATA } from "@/lib/fleet/tolls/portales/config"
import { consultarCuenta } from "@/lib/fleet/tolls/portales/consultar"
import { mensajeError } from "@/lib/fleet/tolls/portales/dominio/errores"
import { abrirContextoCuenta } from "@/lib/fleet/tolls/portales/navegador/lanzador"
import { readInvoices } from "@/lib/fleet/tolls/invoices"
import {
  beat,
  claimQuery,
  dropPending,
  finishedBefore,
  finishQuery,
  releaseQuery,
  type QueryOutcome,
  type TollQuery,
} from "@/lib/fleet/tolls/queries"
import { readTollAccess } from "@/lib/fleet/tolls/settings"
import { storeResult } from "@/lib/fleet/tolls/store"

const IDLE_MS = 15_000
const BEAT_MS = 30_000
/** Un mes con muchas facturas toma unos 15 minutos; pasado esto el navegador quedó colgado. */
const LIMIT_MS = 45 * 60_000
/** Las capturas y descargas sirven para revisar una falla reciente, no como archivo. */
const KEEP_DAYS = 60

let current: TollQuery | null = null
let stopping = false

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`)

async function attend(query: TollQuery) {
  const say = (message: string) => log(`[${query.account} ${query.month}] ${message}`)
  const fail = (error: string) => finishQuery(query.id, { coverage: null, passes: null, error, notices: [], repeated: [] })
  const portal = portalDeCuenta(query.account)
  const { credentials, mailbox } = await readTollAccess()
  const credential = credentials.get(query.account)
  if (!portal || !credential) return fail("La cuenta no tiene usuario y clave guardados en Configuración.")

  const { intento, error, sinIngreso } = await consultarCuenta({
    portal,
    periodo: query.month,
    credenciales: credential,
    buzon: mailbox,
    leerFacturas: () => readInvoices(portal, query.month),
    id: query.id,
    log: say,
  })
  const outcome: QueryOutcome = {
    coverage: intento.cobertura,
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
  if (!error) say(`Guardado: ${await storeResult(intento, query.month, query.author ?? "automático")}.`)
  await finishQuery(query.id, outcome)
  if (sinIngreso) await dropPending(query.account, "No se consultó porque la cuenta no pudo ingresar al portal.")
}

async function prune() {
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
}

async function main() {
  log("Servicio de peajes en marcha.")
  setInterval(() => void beat(current?.id).catch((error) => log(`Sin latido: ${mensajeError(error)}`)), BEAT_MS)
  await beat().catch(() => {})
  while (!stopping) {
    try {
      current = await claimQuery()
      if (current) {
        const query = current
        const limit = setTimeout(() => {
          log(`[${query.account} ${query.month}] Pasó el tiempo máximo; se reinicia el servicio.`)
          void finishQuery(query.id, {
            coverage: null,
            passes: null,
            error: "La consulta superó los 45 minutos.",
            notices: [],
            repeated: [],
          }).finally(() => process.exit(1))
        }, LIMIT_MS)
        try {
          await attend(query)
        } catch (error) {
          log(`[${query.account} ${query.month}] ${mensajeError(error)}`)
          await finishQuery(query.id, {
            coverage: null,
            passes: null,
            error: "No se pudo guardar el resultado de la consulta.",
            notices: [],
            repeated: [],
          })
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
    void (current ? releaseQuery(current.id) : Promise.resolve()).catch(() => {}).finally(() => process.exit(0))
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
