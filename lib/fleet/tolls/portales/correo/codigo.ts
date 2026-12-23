import { ImapFlow } from "imapflow"
import PostalMime from "postal-mime"
import { decodificarEntidadesHtml } from "../adapters/utilidades"

export interface ConfigCorreoImap {
  host: string
  puerto: number
  usuario: string
  clave: string
  carpeta: string
}

/** Un correo con un código pesa pocos KB; lo que pase de esto no se descarga. */
const MAX_CORREO = 512 * 1024

const EN_LINEA = /^<\/?(?:a|b|big|em|font|i|small|span|strong|u)\b/i

/**
 * Texto visible de un correo que viene sólo en HTML. Sin los estilos: un color `#123456` pasaría por código.
 * Los patrones terminan en `|$` para que una etiqueta sin cerrar no obligue a releer el resto del correo.
 */
export function textoDeHtml(html: string): string {
  const visible = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/<(style|script)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    // Una etiqueta en línea no separa: `48<b>21</b>` se lee 4821.
    .replace(/<[a-z/!?][^>]*(?:>|$)/gi, (etiqueta) => (EN_LINEA.test(etiqueta) ? "" : " "))
  return decodificarEntidadesHtml(visible).replace(/\s+/g, " ").trim()
}

const esAnio = (n: string) => /^(19|20)\d{2}$/.test(n)

/** Código de verificación (4 a 8 dígitos) en el asunto o el cuerpo del correo. */
export function extraerCodigoDeCorreo(asunto: string, cuerpo: string): string | null {
  const texto = `${asunto}\n${cuerpo}`
  const etiquetado =
    /c[óo]digo(?:\s+de\s+(?:verificaci[óo]n|acceso|ingreso|seguridad))?[^0-9]{0,40}?(?<!\d)(\d{4,8})(?!\d)/i.exec(texto)
  if (etiquetado && !esAnio(etiquetado[1]!)) return etiquetado[1]!
  // Sin etiqueta: un número aislado, que no sea año ni parte de un teléfono o un monto.
  for (const m of texto.matchAll(/(?<![\d$.,+-])(?<!\d )(\d{4,8})(?![\d.,+-])(?! \d)/g)) {
    const n = m[1]!
    if (esAnio(n)) continue
    return n
  }
  return null
}

export interface OpcionesLecturaCodigo {
  /** Momento en que el portal envió el código: solo se miran correos posteriores. */
  desde: Date
  /** Dominios o direcciones aceptadas como remitente; vacío acepta cualquiera que hable de código. */
  remitentes?: string[]
  esperaMs: number
  intervaloMs?: number
}

function remitenteAceptado(de: string, remitentes?: string[]): boolean {
  if (!remitentes?.length) return true
  const direccion = de.toLowerCase()
  return remitentes.some((r) => {
    const patron = r.toLowerCase().replace(/^@/, "")
    return direccion === patron || direccion.endsWith(`@${patron}`) || direccion.endsWith(`.${patron}`)
  })
}

function conectar(config: ConfigCorreoImap): ImapFlow {
  const cliente = new ImapFlow({
    host: config.host,
    port: config.puerto,
    secure: config.puerto === 993,
    auth: { user: config.usuario, pass: config.clave },
    logger: false,
    socketTimeout: 30_000,
  })
  cliente.on("error", () => {})
  return cliente
}

/** Sondea el buzón hasta `esperaMs` buscando el correo con el código de verificación. */
export async function leerCodigoVerificacion(config: ConfigCorreoImap, op: OpcionesLecturaCodigo): Promise<string | null> {
  const desde = new Date(op.desde.getTime() - 60_000)
  const fin = Date.now() + op.esperaMs
  const intervalo = Math.max(1_000, op.intervaloMs ?? 3_000)
  const vistos = new Set<number>()
  const cliente = conectar(config)
  await cliente.connect()
  try {
    while (Date.now() < fin) {
      const bloqueo = await cliente.getMailboxLock(config.carpeta)
      try {
        const uids = (await cliente.search({ since: desde }, { uid: true })) || []
        for (const uid of [...uids].sort((a, b) => b - a)) {
          if (vistos.has(uid)) continue
          vistos.add(uid)
          // Primero quién y cuándo: el contenido de un correo ajeno ni se descarga ni se abre.
          const sobre = await cliente.fetchOne(String(uid), { envelope: true, internalDate: true }, { uid: true })
          if (!sobre) continue
          const fecha = sobre.internalDate ? new Date(sobre.internalDate) : null
          if (fecha && fecha.getTime() < desde.getTime()) continue
          if (!remitenteAceptado(sobre.envelope?.from?.[0]?.address ?? "", op.remitentes)) continue
          const msg = await cliente.fetchOne(String(uid), { source: { maxLength: MAX_CORREO } }, { uid: true })
          if (!msg || !msg.source) continue
          const correo = await PostalMime.parse(msg.source)
          const asunto = correo.subject ?? ""
          const cuerpo = correo.text ?? textoDeHtml(correo.html ?? "")
          if (!op.remitentes?.length && !/c[óo]digo|verificaci[óo]n/i.test(`${asunto} ${cuerpo}`)) continue
          const codigo = extraerCodigoDeCorreo(asunto, cuerpo)
          if (codigo) return codigo
        }
      } finally {
        bloqueo.release()
      }
      if (Date.now() < fin) await new Promise((r) => setTimeout(r, intervalo))
    }
    return null
  } finally {
    await cliente.logout().catch(() => {})
  }
}
