import { beforeEach, describe, expect, it, vi } from "vitest"
import { extraerCodigoDeCorreo, leerCodigoVerificacion, textoDeHtml } from "../correo/codigo"

type Correo = { de: string; crudo: string; fecha?: Date }
const buzon = vi.hoisted(() => ({ correos: [] as Correo[], abiertos: [] as number[] }))
vi.mock("imapflow", () => ({
  ImapFlow: class {
    on() {}
    async connect() {}
    async logout() {}
    async getMailboxLock() {
      return { release() {} }
    }
    async search() {
      return buzon.correos.map((_, i) => i + 1)
    }
    async fetchOne(uid: string, pide: { source?: { maxLength: number } }) {
      const { de, crudo, fecha } = buzon.correos[Number(uid) - 1]!
      if (!pide.source) return { envelope: { from: [{ address: de }] }, internalDate: fecha ?? new Date() }
      buzon.abiertos.push(Number(uid))
      return { source: Buffer.from(crudo, "latin1").subarray(0, pide.source.maxLength) }
    }
  },
}))

describe("código de verificación por correo", () => {
  it("lee el código rotulado en el asunto o el cuerpo", () => {
    expect(extraerCodigoDeCorreo("Código de verificación", "Tu código de verificación es 4821 y vence en 10 minutos.")).toBe("4821")
    expect(extraerCodigoDeCorreo("Puente Industrial: código de acceso", "Ingresa el código: 903412 para continuar.")).toBe("903412")
    expect(extraerCodigoDeCorreo("Código de verificación", "Código: 4821\nNo lo compartas.")).toBe("4821")
  })

  it("no confunde los textos sin código ni los años", () => {
    expect(extraerCodigoDeCorreo("Verificación de acceso", "Hemos enviado un código de verificación de 4 dígitos a tu correo electrónico.")).toBeNull()
    expect(extraerCodigoDeCorreo("Código enviado el 2026", "Tu código de verificación vence pronto.")).toBeNull()
  })

  it("toma un número aislado de 4 a 8 dígitos cuando no hay etiqueta", () => {
    expect(extraerCodigoDeCorreo("Acceso a tu cuenta", "Ingresa 5739 en la oficina virtual.")).toBe("5739")
    expect(extraerCodigoDeCorreo("Aviso", "Monto $1.234 y teléfono 600 006 2100")).toBeNull()
  })
})

const HTML = `<html><head><title>Acceso</title><style>.c{color:#123456;width:6000px}</style></head><body><!-- 777777 -->
<p>Tu c&oacute;digo de verificaci&oacute;n es:</p><table width="600"><tr><td><span>48</span><b>21</b></td></tr></table></body></html>`

const correo = (tipo: string, cuerpo: string, codificacion = "7bit") =>
  ["From: Puente <avisos@puenteindustrial.cl>", "Subject: =?UTF-8?Q?Verificaci=C3=B3n?=", "MIME-Version: 1.0", `Content-Type: ${tipo}`, `Content-Transfer-Encoding: ${codificacion}`, "", cuerpo, ""].join("\r\n")

describe("texto de un correo en HTML", () => {
  it("deja lo que se ve y descarta estilos, comentarios y atributos", () => {
    expect(textoDeHtml(HTML)).toBe("Acceso Tu código de verificación es: 4821")
    expect(textoDeHtml("Quedan 3 < 4 minutos")).toBe("Quedan 3 < 4 minutos")
  })

  it("un HTML armado para trabarlo se lee al tiro", () => {
    const inicio = performance.now()
    for (const trozo of ["<", "<a", "<!--", "<style", "<style>", "&", "&#", "<div>", "<b>1</b>"])
      textoDeHtml(trozo.repeat(Math.ceil((512 * 1024) / trozo.length)))
    expect(performance.now() - inicio).toBeLessThan(2_000)
  })
})

describe("lectura del buzón", () => {
  const leer = () =>
    leerCodigoVerificacion(
      { host: "imap.test", puerto: 993, usuario: "u", clave: "c", carpeta: "INBOX" },
      { desde: new Date(), remitentes: ["puenteindustrial.cl"], esperaMs: 50 },
    )
  beforeEach(() => {
    buzon.correos = []
    buzon.abiertos = []
  })

  it.each([
    ["HTML", correo("text/html; charset=utf-8", HTML)],
    ["HTML en base64", correo("text/html; charset=utf-8", Buffer.from(HTML).toString("base64"), "base64")],
    ["texto latin1", correo("text/plain; charset=iso-8859-1", "Su c=F3digo de verificaci=F3n es 4821", "quoted-printable")],
    ["texto y HTML", correo('multipart/alternative; boundary="b"', `--b\r\nContent-Type: text/plain\r\n\r\nCodigo: 4821\r\n--b\r\nContent-Type: text/html\r\n\r\n${HTML}\r\n--b--`)],
  ])("lee el código de un correo en %s", async (_, crudo) => {
    buzon.correos = [{ de: "avisos@puenteindustrial.cl", crudo }]
    expect(await leer()).toBe("4821")
  })

  it("no abre los correos de otro remitente ni los anteriores al pedido", async () => {
    const crudo = correo("text/plain", "Codigo: 9999")
    buzon.correos = [
      { de: "alguien@otro.cl", crudo },
      { de: "alguien@falsopuenteindustrial.cl", crudo },
      { de: "avisos@puenteindustrial.cl", crudo, fecha: new Date(Date.now() - 3_600_000) },
    ]
    expect(await leer()).toBeNull()
    expect(buzon.abiertos).toEqual([])
    buzon.correos.push({ de: "avisos@mail.puenteindustrial.cl", crudo: correo("text/plain", "Codigo: 4821") })
    expect(await leer()).toBe("4821")
    expect(buzon.abiertos).toEqual([4])
  })
})
