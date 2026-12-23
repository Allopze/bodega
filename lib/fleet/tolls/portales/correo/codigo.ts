import { ImapFlow } from "imapflow"
import { simpleParser } from "mailparser"

export interface ConfigCorreoImap {
  host: string
  puerto: number
  usuario: string
  clave: string
  carpeta: string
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
    return direccion === patron || direccion.endsWith(`@${patron}`) || direccion.endsWith(`.${patron}`) || direccion.endsWith(patron)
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
          const msg = await cliente.fetchOne(String(uid), { source: true, internalDate: true }, { uid: true })
          if (!msg || !msg.source) continue
          const fecha = msg.internalDate ? new Date(msg.internalDate) : null
          if (fecha && fecha.getTime() < desde.getTime()) continue
          const correo = await simpleParser(msg.source)
          const de = correo.from?.value?.[0]?.address ?? ""
          if (!remitenteAceptado(de, op.remitentes)) continue
          const asunto = correo.subject ?? ""
          const cuerpo = correo.text ?? (correo.html ? String(correo.html).replace(/<[^>]+>/g, " ") : "")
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
