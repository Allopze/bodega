import { createServer, request } from "node:http"
import type { AddressInfo } from "node:net"
import { pipeline, type Duplex } from "node:stream"
import type { ProxyAccess } from "../../exits"
import type { Tunel } from "./tunel"

/** Abrir una conexión por el proxy toma menos de un segundo. */
const ESPERA_MS = 15_000

/** Lo que responde un proxy que no sirve, para quien configura la salida. `null` si el problema es del destino. */
function motivoProxy(estado: number): string | null {
  // Webshare también contesta 407 cuando el proxy ya no está en la lista de la cuenta.
  if (estado === 407) return "El proxy no aceptó el acceso. Revisa el usuario y la clave, y que el proxy siga en tu lista."
  if (estado >= 400 && estado < 500) return `El proxy no quiso abrir la conexión (${estado}).`
  return null
}

/**
 * Levanta un proxy local que se identifica ante el de la salida. Así el navegador sale igual que por SSH y nunca ve la
 * clave. Sólo abre conexiones https: lo que se escribe en el portal viaja cifrado también para el dueño del proxy.
 */
export async function abrirProxy(salida: ProxyAccess, destinoDePrueba: string, detener?: AbortSignal): Promise<Tunel> {
  detener?.throwIfAborted()
  const abiertos = new Set<Duplex>()
  const seguir = (socket: Duplex) => {
    abiertos.add(socket)
    socket.once("close", () => abiertos.delete(socket))
    // Un corte a mitad de camino no debe botar el servicio: el navegador lo ve como una conexión caída.
    socket.on("error", () => socket.destroy())
  }
  const autorizacion = `Basic ${Buffer.from(`${salida.user}:${salida.password}`).toString("base64")}`

  /** Pide al proxy una conexión con `destino`. `estado` es 0 si el proxy recibió el pedido y no contestó a tiempo. */
  const pedir = (destino: string) =>
    new Promise<{ estado: number; motivo?: string; socket?: Duplex; inicio?: Buffer }>((listo, falla) => {
      let conectado = false
      const pedido = request({
        host: salida.host,
        port: salida.port,
        method: "CONNECT",
        path: destino,
        agent: false,
        headers: { host: destino, "proxy-authorization": autorizacion },
      })
      const reloj = setTimeout(() => {
        if (conectado) listo({ estado: 0 })
        pedido.destroy(new Error("sin respuesta"))
      }, ESPERA_MS)
      pedido.once("socket", (socket) => {
        seguir(socket)
        socket.once("connect", () => (conectado = true))
      })
      pedido.once("connect", (respuesta, socket, inicio) => {
        clearTimeout(reloj)
        listo({ estado: respuesta.statusCode ?? 0, motivo: respuesta.statusMessage, socket, inicio })
      })
      pedido.once("error", (error) => {
        clearTimeout(reloj)
        falla(error)
      })
      pedido.end()
    })

  const servidor = createServer((_, respuesta) => respuesta.writeHead(501).end())
  servidor.on("connect", (pedido, cliente, inicio) => {
    seguir(cliente)
    const rechazar = () => void cliente.end("HTTP/1.1 502 Bad Gateway\r\n\r\n")
    pedir(pedido.url ?? "").then((subida) => {
      if (subida.estado !== 200 || !subida.socket) {
        subida.socket?.destroy()
        return rechazar()
      }
      cliente.write("HTTP/1.1 200 Connection Established\r\n\r\n")
      if (subida.inicio?.length) cliente.write(subida.inicio)
      if (inicio.length) subida.socket.write(inicio)
      pipeline(cliente, subida.socket, () => {})
      pipeline(subida.socket, cliente, () => {})
    }, rechazar)
  })
  const cerrar = () => {
    detener?.removeEventListener("abort", cerrar)
    servidor.close()
    servidor.closeAllConnections()
    for (const socket of abiertos) socket.destroy()
  }
  detener?.addEventListener("abort", cerrar, { once: true })

  try {
    const prueba = await pedir(destinoDePrueba)
    prueba.socket?.destroy()
    const motivo = motivoProxy(prueba.estado)
    if (motivo) throw new Error(motivo, { cause: `HTTP ${prueba.estado} ${prueba.motivo ?? ""}`.trim() })
    await new Promise<void>((listo, falla) => servidor.once("error", falla).listen(0, "127.0.0.1", listo))
    detener?.throwIfAborted()
  } catch (error) {
    cerrar()
    detener?.throwIfAborted()
    if (error instanceof Error && typeof error.cause === "string") throw error
    throw new Error("No se pudo conectar con el proxy. Revisa el servidor y el puerto.", { cause: error instanceof Error ? error.message : String(error) })
  }
  return { proxy: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`, cerrar }
}
