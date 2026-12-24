import { execFile, spawn, type ChildProcess } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { connect, type AddressInfo } from "node:net"
import { tmpdir, userInfo } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))
const { createSshKey, exitSchema } = await import("../../exits")
const { abrirTunel, motivoSsh } = await import("../navegador/tunel")

describe("motivo de una salida que no conecta", () => {
  it.each([
    ["ubuntu@10.0.0.1: Permission denied (publickey).", /Falta autorizarla/],
    ["Host key verification failed.", /otra identidad/],
    ["ssh: Could not resolve hostname nada.test: Name or service not known", /No existe/],
    ["dial tcp: lookup nada.test: no such host", /No existe/],
    ["websocket: bad handshake", /Cloudflare/],
    ["spawn ssh ENOENT", /le falta/],
    ["sh: 1: exec: cloudflared: not found", /le falta/],
    ["connect to host 10.0.0.1 port 22: Operation timed out", /No se pudo conectar/],
  ])("explica «%s»", (detalle, esperado) => expect(motivoSsh(detalle)).toMatch(esperado))
})

it("servidor y usuario no pueden colar opciones ni comandos de ssh", () => {
  const salida = { kind: "ssh", name: "a", host: "vps.test", port: "22", user: "ubuntu", cloudflare: false }
  expect(exitSchema.parse(salida)).toMatchObject({ host: "vps.test", port: 22 })
  for (const host of ["-oProxyCommand=id", "vps.test;id", "$(id)", "a b", "https://vps.test", ""]) expect(exitSchema.safeParse({ ...salida, host }).success, host).toBe(false)
  for (const user of ["-l", "a;id", "a b", ""]) expect(exitSchema.safeParse({ ...salida, user }).success, user).toBe(false)
})

const SSHD = "/usr/sbin/sshd"
const carpetas = () => readdirSync(tmpdir()).filter((nombre) => nombre.startsWith("salida-"))

// En CI no hay garantía de un `sshd` que acepte al usuario que corre las pruebas.
describe.skipIf(!existsSync(SSHD) || process.env.CI)("túnel contra un sshd de verdad", () => {
  const dir = mkdtempSync(join(tmpdir(), "sshd-prueba-"))
  const llave = createSshKey()
  let web: Server
  let sshd: ChildProcess
  let puertoWeb = 0
  let puertoSsh = 0
  const salida = (privateKey = llave.privateKey, hostKey?: string) => ({
    kind: "ssh" as const, id: "a", name: "prueba", host: "127.0.0.1", port: puertoSsh, user: userInfo().username, cloudflare: false, privateKey, hostKey,
  })
  const pedir = (proxy: string, puerto: number) =>
    new Promise<string>((listo) => execFile("curl", ["-sS", "-m", "5", "--noproxy", "", "--proxy", proxy, `http://127.0.0.1:${puerto}/`], (_, texto) => listo(texto)))
  const libre = () =>
    new Promise<number>((listo) => {
      const servidor = createServer().listen(0, "127.0.0.1", () => {
        const { port } = servidor.address() as AddressInfo
        servidor.close(() => listo(port))
      })
    })

  beforeAll(async () => {
    web = createServer((_, respuesta) => respuesta.end("hola"))
    await new Promise<void>((listo) => web.listen(0, "127.0.0.1", listo))
    puertoWeb = (web.address() as AddressInfo).port
    puertoSsh = await libre()
    writeFileSync(join(dir, "host"), createSshKey().privateKey, { mode: 0o600 })
    writeFileSync(join(dir, "autorizadas"), `restrict,port-forwarding,permitopen="*:${puertoWeb}",command="/bin/false" ${llave.publicKey}\n`)
    writeFileSync(
      join(dir, "conf"),
      [`Port ${puertoSsh}`, "ListenAddress 127.0.0.1", `HostKey ${dir}/host`, `AuthorizedKeysFile ${dir}/autorizadas`, "PidFile none", "StrictModes no", "UsePAM no", "PasswordAuthentication no", "KbdInteractiveAuthentication no"].join("\n") + "\n",
    )
    sshd = spawn(SSHD, ["-D", "-f", join(dir, "conf")], { stdio: "ignore" })
    await vi.waitFor(
      () =>
        new Promise<void>((listo, falla) => {
          const socket = connect(puertoSsh, "127.0.0.1").once("error", falla).once("connect", () => {
            socket.destroy()
            listo()
          })
        }),
      { timeout: 5_000, interval: 100 },
    )
  })
  afterAll(() => {
    sshd.kill()
    web.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it("navega por la salida, sólo al puerto autorizado, y no deja rastro al cerrar", async () => {
    const antes = carpetas()
    const tunel = await abrirTunel(salida())
    expect(await pedir(tunel.proxy, puertoWeb)).toBe("hola")
    expect(await pedir(tunel.proxy, puertoSsh)).toBe("")
    expect(tunel.huella).toMatch(/^salida ssh-ed25519 /)
    tunel.cerrar()
    expect(carpetas()).toEqual(antes)
    await vi.waitFor(async () => expect(await pedir(tunel.proxy, puertoWeb)).toBe(""), { timeout: 5_000 })

    const otra = await abrirTunel(salida(llave.privateKey, tunel.huella))
    expect(await pedir(otra.proxy, puertoWeb)).toBe("hola")
    otra.cerrar()
  }, 30_000)

  it("rechaza una llave sin autorizar, un equipo con otra identidad y un puerto sin nadie", async () => {
    const antes = carpetas()
    await expect(abrirTunel(salida(createSshKey().privateKey))).rejects.toThrow("Falta autorizarla")
    await expect(abrirTunel(salida(llave.privateKey, `salida ${createSshKey().publicKey}\n`))).rejects.toThrow("otra identidad")
    await expect(abrirTunel({ ...salida(), port: await libre() })).rejects.toThrow("No se pudo conectar")
    expect(carpetas()).toEqual(antes)
  }, 30_000)

  it("se corta al detener la consulta", async () => {
    const parar = new AbortController()
    parar.abort()
    await expect(abrirTunel(salida(), parar.signal)).rejects.toThrow()
  })
})
