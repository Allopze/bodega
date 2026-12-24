import { execFile, spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { connect, createServer, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ExitAccess, SshAccess } from "../../exits"
import { abrirProxy } from "./proxy"

/** Conectar y autenticarse toma un par de segundos; por Cloudflare, algo más. */
const ESPERA_MS = 30_000
/** Costa Arauco es el portal que más filtra por dirección: si abre, la salida sirve. */
const PORTAL_DE_PRUEBA = "https://ov.costarauco.cl/"

export interface Tunel {
  /** Dirección del proxy local para el navegador. */
  proxy: string
  /** Identidad del equipo, para exigir la misma la próxima vez. Un proxy no tiene. */
  huella?: string
  cerrar: () => void
}

function puertoLibre(): Promise<number> {
  return new Promise((listo, falla) => {
    const servidor = createServer().once("error", falla)
    servidor.listen(0, "127.0.0.1", () => {
      const { port } = servidor.address() as AddressInfo
      servidor.close(() => listo(port))
    })
  })
}

function escucha(puerto: number): Promise<boolean> {
  return new Promise((listo) => {
    const socket = connect(puerto, "127.0.0.1")
      .once("connect", () => {
        socket.destroy()
        listo(true)
      })
      .once("error", () => listo(false))
  })
}

/** Lo que dice `ssh`, para quien configura la salida. */
export function motivoSsh(detalle: string): string {
  if (/ENOENT|command not found|: not found/.test(detalle)) return "Al servicio le falta ssh o cloudflared."
  if (/IDENTIFICATION HAS CHANGED|Host key verification failed/i.test(detalle))
    return "Respondió un equipo con otra identidad. Si lo reinstalaste, edita la salida y vuelve a guardarla."
  if (/Permission denied/i.test(detalle)) return "El equipo no aceptó la llave de la plataforma. Falta autorizarla."
  if (/Could not resolve hostname|no such host/i.test(detalle)) return "No existe un servidor con ese nombre."
  if (/bad handshake|cloudflared/i.test(detalle)) return "Cloudflare no dejó llegar al equipo."
  return "No se pudo conectar con el equipo."
}

/**
 * Abre `ssh -D` hacia la salida y devuelve el proxy local cuando ya se puede usar: `ssh` sólo escucha en el puerto
 * después de autenticarse. No lee la configuración ni las llaves de la cuenta que corre el servicio.
 */
async function abrirSsh(salida: SshAccess, detener?: AbortSignal): Promise<Tunel> {
  detener?.throwIfAborted()
  const puerto = await puertoLibre()
  const dir = mkdtempSync(join(tmpdir(), "salida-"))
  const llave = join(dir, "llave")
  const conocidos = join(dir, "conocidos")
  writeFileSync(llave, salida.privateKey, { mode: 0o600 })
  if (salida.hostKey) writeFileSync(conocidos, salida.hostKey)

  const opciones = {
    BatchMode: "yes",
    IdentitiesOnly: "yes",
    IdentityAgent: "none",
    ExitOnForwardFailure: "yes",
    ConnectTimeout: "20",
    ServerAliveInterval: "15",
    ServerAliveCountMax: "3",
    LogLevel: "ERROR",
    UserKnownHostsFile: conocidos,
    GlobalKnownHostsFile: "/dev/null",
    HostKeyAlias: "salida",
    UpdateHostKeys: "no",
    // La primera vez se anota la identidad del equipo; después sólo vale esa.
    StrictHostKeyChecking: salida.hostKey ? "yes" : "accept-new",
    ...(salida.cloudflare ? { ProxyCommand: "cloudflared access ssh --hostname %h" } : {}),
  }
  const ssh = spawn(
    "ssh",
    [
      ...["-F", "none", "-N", "-D", `127.0.0.1:${puerto}`, "-i", llave, "-p", String(salida.port), "-l", salida.user],
      ...Object.entries(opciones).flatMap(([nombre, valor]) => ["-o", `${nombre}=${valor}`]),
      salida.host,
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  )
  let detalle = ""
  let vivo = true
  ssh.stderr.on("data", (texto) => (detalle += texto))
  ssh.once("error", (error) => {
    detalle += error.message
    vivo = false
  })
  ssh.once("close", () => (vivo = false))
  const cerrar = () => {
    process.off("exit", cerrar)
    detener?.removeEventListener("abort", cerrar)
    ssh.kill()
    rmSync(dir, { recursive: true, force: true })
  }
  process.once("exit", cerrar)
  detener?.addEventListener("abort", cerrar, { once: true })

  const limite = Date.now() + ESPERA_MS
  while (!(await escucha(puerto))) {
    if (vivo && !detener?.aborted && Date.now() < limite) {
      await new Promise((r) => setTimeout(r, 200))
      continue
    }
    cerrar()
    detener?.throwIfAborted()
    throw new Error(motivoSsh(detalle), { cause: detalle.trim() || "sin respuesta" })
  }
  const huella = salida.hostKey ?? (existsSync(conocidos) ? readFileSync(conocidos, "utf8") : "")
  rmSync(llave, { force: true })
  return { proxy: `socks5://127.0.0.1:${puerto}`, huella, cerrar }
}

/** Abre una salida y devuelve el proxy local por el que navegar. Lanza, con el motivo, si no se puede usar. */
export const abrirTunel = (salida: ExitAccess, detener?: AbortSignal): Promise<Tunel> =>
  salida.kind === "proxy" ? abrirProxy(salida, `${new URL(PORTAL_DE_PRUEBA).host}:443`, detener) : abrirSsh(salida, detener)

/** Abre la salida, pide un portal por ella y la cierra. Lanza si no sirve; si sirve, devuelve la identidad del equipo. */
export async function probarSalida(salida: ExitAccess): Promise<string | undefined> {
  const tunel = await abrirTunel(salida)
  try {
    const estado = await new Promise<number>((listo) =>
      execFile(
        "curl",
        ["-sS", "-o", "/dev/null", "-m", "25", "-w", "%{http_code}", "--proxy", tunel.proxy.replace("socks5:", "socks5h:"), PORTAL_DE_PRUEBA],
        (_, salidaCurl) => listo(Number(salidaCurl) || 0),
      ),
    )
    if (estado < 200 || estado >= 400) throw new Error(`Conecta, pero por ahí no abrió ${new URL(PORTAL_DE_PRUEBA).host}.`, { cause: `HTTP ${estado}` })
    return tunel.huella
  } finally {
    tunel.cerrar()
  }
}
