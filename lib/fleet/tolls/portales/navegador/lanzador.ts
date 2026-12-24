import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { resolve } from "node:path"
import type { BrowserContext } from "patchright"
import { DIR_DATA } from "../config"
import { mensajeError } from "../dominio/errores"

/**
 * Patchright es Chrome con parches contra la detección de automatización y sirve para casi todos
 * los portales. Camoufox (Firefox) se usa en los que ponen Cloudflare Turnstile.
 */
export type MotorNavegador = "patchright" | "camoufox"

const CON_TURNSTILE = new Set(["costanera_norte", "vespucio_sur"])

export function motorParaConcesionaria(clave: string): MotorNavegador {
  return CON_TURNSTILE.has(clave) ? "camoufox" : "patchright"
}

interface EstadoAlmacenamiento {
  cookies?: Parameters<BrowserContext["addCookies"]>[0]
  origins?: { origin: string; localStorage: { name: string; value: string }[] }[]
}

const dirPerfiles = () => resolve(DIR_DATA, "perfiles")

/** Un perfil por motor: Firefox no puede escribir sobre el perfil de Chrome sin corromperlo. */
function perfilDe(cuentaId: string, motor: MotorNavegador = "patchright"): string {
  return resolve(dirPerfiles(), motor === "camoufox" ? `${cuentaId}_camoufox` : cuentaId)
}

const storageStateDe = (cuentaId: string) => resolve(perfilDe(cuentaId), "storage-state.json")
const huellaDe = (cuentaId: string) => resolve(perfilDe(cuentaId), "usuario.sha256")

export function borrarPerfil(cuentaId: string): void {
  for (const motor of ["patchright", "camoufox"] as const) rmSync(perfilDe(cuentaId, motor), { recursive: true, force: true })
}

/**
 * Descarta el perfil si se guardó con otro usuario o clave: la sesión vieja seguiría abierta y
 * la consulta saldría con la cuenta anterior.
 */
export function prepararPerfil(cuentaId: string, usuario: string, clave: string): void {
  const huella = createHash("sha256").update(JSON.stringify([usuario, clave])).digest("hex")
  const ruta = huellaDe(cuentaId)
  if (existsSync(ruta) && readFileSync(ruta, "utf8") === huella) return
  borrarPerfil(cuentaId)
  mkdirSync(perfilDe(cuentaId), { recursive: true })
  writeFileSync(ruta, huella, { mode: 0o600 })
}

/**
 * Los candados que deja un navegador muerto apuntan al contenedor anterior y el nuevo se niega a
 * abrir el perfil. Se pueden borrar porque la cola corre una sola consulta a la vez.
 */
function soltarCandados(dir: string): void {
  for (const nombre of ["SingletonLock", "SingletonCookie", "SingletonSocket", "lock", ".parentlock"]) {
    rmSync(resolve(dir, nombre), { force: true })
  }
}

/** Restaura cookies (incluidas las de sesión) y localStorage del último ingreso guardado. */
async function restaurarStorageState(context: BrowserContext, cuentaId: string): Promise<void> {
  const ruta = storageStateDe(cuentaId)
  if (!existsSync(ruta)) return
  try {
    const estado = JSON.parse(readFileSync(ruta, "utf8")) as EstadoAlmacenamiento
    if (estado.cookies?.length) await context.addCookies(estado.cookies)
    if (estado.origins?.length) {
      await context.addInitScript((origins) => {
        try {
          const actual = origins.find((o) => o.origin === location.origin)
          if (!actual) return
          // Una sola vez por pestaña: repetirlo en cada página repondría una sesión ya cerrada o renovada.
          if (sessionStorage.getItem("sesion-restaurada")) return
          sessionStorage.setItem("sesion-restaurada", "1")
          for (const { name, value } of actual.localStorage) localStorage.setItem(name, value)
        } catch {
          // localStorage puede estar bloqueado por el portal
        }
      }, estado.origins)
    }
  } catch {
    // Un storage-state corrupto no debe impedir abrir el perfil
  }
}

/** Guarda cookies y localStorage para la próxima consulta (incluye cookies de sesión). */
export async function guardarStorageState(context: BrowserContext, cuentaId: string): Promise<void> {
  await context.storageState({ path: storageStateDe(cuentaId) })
}

/** true si la cuenta ya tuvo un ingreso guardado, aunque la sesión pueda estar vencida. */
export const haySesionGuardada = (cuentaId: string) => existsSync(storageStateDe(cuentaId))

interface OpcionesContexto {
  concesionaria: string
  dirDescargas: string
  /** Salida de respaldo; sin ella el navegador sale por la red del servidor. */
  proxy?: string
}

async function abrirPatchright(dir: string, opciones: OpcionesContexto): Promise<BrowserContext> {
  const { chromium } = await import("patchright")
  return chromium.launchPersistentContext(dir, {
    channel: process.env.PEAJES_CANAL_CHROME?.trim() || "chrome",
    // Siempre con ventana (Xvfb en el servidor): los portales detectan el modo oculto.
    headless: false,
    viewport: null,
    locale: "es-CL",
    timezoneId: "America/Santiago",
    acceptDownloads: true,
    downloadsPath: opciones.dirDescargas,
    ...(opciones.proxy ? { proxy: { server: opciones.proxy } } : {}),
  })
}

async function abrirCamoufox(dir: string, opciones: OpcionesContexto): Promise<BrowserContext> {
  const { Camoufox } = await import("camoufox")
  const context = await Camoufox({
    persistent_context: true,
    user_data_dir: dir,
    // Siempre con ventana (Xvfb en el servidor): los portales detectan el modo oculto.
    headless: false,
    // Mantener la identidad del SO real evita el ruido de canvas de un SO ajeno.
    os: process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux",
    locale: "es-CL",
    timezoneId: "America/Santiago",
    acceptDownloads: true,
    downloadsPath: opciones.dirDescargas,
    humanize: true,
    // Permite marcar la casilla de Turnstile, que vive en un iframe de otro origen.
    disable_coop: true,
    i_know_what_im_doing: true,
    ...(opciones.proxy ? { proxy: { server: opciones.proxy } } : {}),
  } as Parameters<typeof Camoufox>[0])
  return context as unknown as BrowserContext
}

/** Abre el navegador con el perfil persistente de la cuenta. */
export async function abrirContextoCuenta(
  cuentaId: string,
  opciones: OpcionesContexto,
): Promise<{ context: BrowserContext; motor: MotorNavegador }> {
  const motor = motorParaConcesionaria(opciones.concesionaria)
  const dir = perfilDe(cuentaId, motor)
  mkdirSync(dir, { recursive: true })
  soltarCandados(dir)
  let context: BrowserContext
  try {
    context = motor === "camoufox" ? await abrirCamoufox(dir, opciones) : await abrirPatchright(dir, opciones)
  } catch (err) {
    throw new Error(`No se pudo abrir el navegador del servicio de Peajes (${motor}): ${mensajeError(err)}`)
  }
  await restaurarStorageState(context, cuentaId)
  return { context, motor }
}
