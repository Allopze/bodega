import { execFile } from "node:child_process"
import { createServer, type Server } from "node:http"
import { connect, type AddressInfo, type Socket } from "node:net"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))
const { exitSchema } = await import("../../exits")
const { abrirProxy } = await import("../navegador/proxy")

const CLAVE = "cl:ave ñ/+"
const ESPERADA = `Basic ${Buffer.from(`usuario-cl-1:${CLAVE}`).toString("base64")}`

let web: Server
let proxy: Server
let destino: string
let pedidos: string[]
const conexiones = new Set<Socket>()

const escuchar = (servidor: Server) => new Promise<number>((listo) => servidor.listen(0, "127.0.0.1", () => listo((servidor.address() as AddressInfo).port)))
const puertoDe = (servidor: Server) => (servidor.address() as AddressInfo).port
const salida = (cambios: { password?: string; port?: number } = {}) => ({
  kind: "proxy" as const, id: "p", name: "webshare", host: "127.0.0.1", port: puertoDe(proxy), user: "usuario-cl-1", password: CLAVE, ...cambios,
})
/** Como el navegador ante una página https: siempre pide un túnel. */
const pedir = (local: string, url: string, ...opciones: string[]) =>
  new Promise<string>((listo) => execFile("curl", ["-sS", "-m", "5", "--noproxy", "", ...opciones, "--proxy", local, url], (_, texto) => listo(texto)))

/** Un proxy HTTP como el de Webshare: exige usuario y clave, y abre lo que le pidan. */
beforeEach(async () => {
  pedidos = []
  web = createServer((_, respuesta) => respuesta.end("hola".repeat(50_000)))
  destino = `127.0.0.1:${await escuchar(web)}`
  proxy = createServer((_, respuesta) => respuesta.writeHead(400).end())
  proxy.on("connection", (socket) => {
    conexiones.add(socket)
    socket.once("close", () => conexiones.delete(socket))
  })
  proxy.on("connect", (pedido, cliente, inicio) => {
    pedidos.push(pedido.url!)
    cliente.on("error", () => {})
    if (pedido.headers["proxy-authorization"] !== ESPERADA) return void cliente.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n")
    const [host, puerto] = pedido.url!.split(":")
    const subida = connect(Number(puerto), host)
    subida.once("error", () => cliente.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"))
    subida.once("connect", () => {
      cliente.write("HTTP/1.1 200 Connection established\r\n\r\n")
      subida.write(inicio)
      subida.pipe(cliente).pipe(subida)
    })
  })
  await escuchar(proxy)
})
afterEach(() => {
  for (const socket of conexiones) socket.destroy()
  proxy.close()
  web.close()
})

it("navega por el proxy con su clave, sin que el navegador la reciba, y se corta al cerrar", async () => {
  const tunel = await abrirProxy(salida(), destino)
  expect(tunel.proxy).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  expect(tunel.huella).toBeUndefined()
  const paginas = await Promise.all([1, 2, 3].map(() => pedir(tunel.proxy, `http://${destino}/`, "--proxytunnel")))
  expect(paginas.map((pagina) => pagina.length)).toEqual([200_000, 200_000, 200_000])
  expect(pedidos).toEqual([destino, destino, destino, destino])
  tunel.cerrar()
  expect(await pedir(tunel.proxy, `http://${destino}/`, "--proxytunnel")).toBe("")
  await vi.waitFor(() => expect(conexiones.size).toBe(0))
})

it("no deja pasar páginas sin cifrar: el dueño del proxy vería lo que se escribe", async () => {
  const tunel = await abrirProxy(salida(), destino)
  expect(await pedir(tunel.proxy, `http://${destino}/`, "-o", "/dev/null", "-w", "%{http_code}")).toBe("501")
  expect(pedidos).toHaveLength(1)
  tunel.cerrar()
})

it("explica por qué no se puede usar", async () => {
  await expect(abrirProxy(salida({ password: "otra" }), destino)).rejects.toMatchObject({ message: expect.stringContaining("Revisa el usuario y la clave"), cause: "HTTP 407 Proxy Authentication Required" })
  const cerrado = createServer()
  const port = await escuchar(cerrado)
  await new Promise((listo) => cerrado.close(listo))
  await expect(abrirProxy(salida({ port }), destino)).rejects.toThrow("No se pudo conectar con el proxy")
  const ajeno = createServer().on("connect", (_, cliente) => cliente.end("HTTP/1.1 405 Method Not Allowed\r\n\r\n"))
  await expect(abrirProxy(salida({ port: await escuchar(ajeno) }), destino)).rejects.toThrow("no quiso abrir la conexión (405)")
  ajeno.close()
})

it("sirve aunque el portal de prueba no abra: puede abrir el que se va a consultar", async () => {
  const caido = createServer()
  const port = await escuchar(caido)
  await new Promise((listo) => caido.close(listo))
  const tunel = await abrirProxy(salida(), `127.0.0.1:${port}`)
  expect(await pedir(tunel.proxy, `http://127.0.0.1:${port}/`, "--proxytunnel", "-o", "/dev/null", "-w", "%{http_connect}")).toBe("502")
  expect(await pedir(tunel.proxy, `http://${destino}/`, "--proxytunnel")).toHaveLength(200_000)
  tunel.cerrar()
})

it("se corta al detener la consulta, también mientras conecta", async () => {
  const mudo = createServer().on("connect", (_, cliente) => void cliente.on("error", () => {}))
  const port = await escuchar(mudo)
  const parar = new AbortController()
  const abriendo = abrirProxy(salida({ port }), destino, parar.signal)
  setTimeout(() => parar.abort(new Error("detenida")), 100)
  await expect(abriendo).rejects.toThrow("detenida")
  await expect(abrirProxy(salida(), destino, parar.signal)).rejects.toThrow("detenida")
  mudo.close()

  const despues = new AbortController()
  const tunel = await abrirProxy(salida(), destino, despues.signal)
  despues.abort()
  expect(await pedir(tunel.proxy, `http://${destino}/`, "--proxytunnel")).toBe("")
})

it("acepta los usuarios de Webshare y ninguno que rompa la identificación", () => {
  const datos = { kind: "proxy", name: "a", host: "45.38.107.97", port: "6014", user: "abcdefgh-cl-1" }
  expect(exitSchema.parse({ ...datos, cloudflare: false })).toEqual({ ...datos, port: 6014 })
  for (const user of ["a:b", "a b", ""]) expect(exitSchema.safeParse({ ...datos, user }).success, user).toBe(false)
  for (const host of ["http://45.38.107.97", "45.38.107.97:6014", ""]) expect(exitSchema.safeParse({ ...datos, host }).success, host).toBe(false)
})
