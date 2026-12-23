import type { APIResponse } from "patchright"
import { parsearFechaHora, parsearMontoCLP } from "../dominio/formatos"
import { normalizarPatente } from "../dominio/patentes"
import type { ContextoScraping, TransitoAdapter } from "./base"
import { registrarDetalle } from "./evidencia"
import { AdapterLoginAsistido } from "./login_asistido"
import { decodificarEntidadesHtml, filtrarPorRangoFechas, pausaHumana } from "./utilidades"

const COLUMNAS = ["Patente", "Fecha", "Hora", "Punto cobro", "Categoría", "Monto"]

/**
 * Survías: la cuenta agrupa varios convenios y "Detalle de tránsitos" muestra una patente por
 * consulta. El convenio elegido se guarda en la sesión del portal, así que todo va en serie.
 */
export class AdapterSurvias extends AdapterLoginAsistido {
  override async login(ctx: ContextoScraping, usuario: string, clave: string): Promise<void> {
    await super.login(ctx, usuario, clave)
    // Si el portal falla al ingresar, muestra este aviso sin formulario y parecería una sesión abierta.
    if (/Estamos trabajando para mejorar/i.test(await ctx.page.content())) {
      throw new Error(`${this.nombre} mostró su página de mantención al ingresar. Vuelve a intentarlo más tarde.`)
    }
  }

  override async obtenerTransitos(ctx: ContextoScraping, desde: string, hasta: string): Promise<TransitoAdapter[]> {
    const raiz = new URL(this.urlLogin).origin
    const urlDetalle = `${raiz}/oficina-virtual/detalle-transitos`
    const api = ctx.browserContext.request
    const leer = async (resp: APIResponse) => {
      const html = await resp.text()
      if (!resp.ok()) throw new Error(`${this.nombre} respondió HTTP ${resp.status()} al consultar los tránsitos.`)
      if (!html.includes('name="cambio_convenio"')) throw new Error(`${this.nombre} cerró la sesión o cambió la página de tránsitos.`)
      return html
    }

    let html = await leer(await api.get(urlDetalle, { timeout: 30_000 }))
    const convenios = opcionesDe(html, "cambio_convenio")
    if (!convenios.length) throw new Error(`${this.nombre} no entregó la lista de convenios.`)

    const acumulados: TransitoAdapter[] = []
    let conveniosLeidos = 0
    let esperadas = 0
    let consultadas = 0
    for (const convenio of convenios) {
      await pausaHumana(1_000, 2_200)
      await api.post(`${raiz}/oficina-virtual/cambio-de-convenio`, { form: { _token: tokenDe(html), cambio_convenio: convenio.valor }, timeout: 30_000 })
      html = await leer(await api.get(urlDetalle, { timeout: 30_000 }))
      if (elegidaDe(html, "cambio_convenio") !== convenio.valor) {
        ctx.advertir(`No se pudo abrir el convenio ${convenio.texto}.`)
        continue
      }
      conveniosLeidos++
      const patentes = opcionesDe(html, "patente_vehiculo").map((o) => o.valor)
      if (!patentes.length) ctx.log(`Convenio ${convenio.texto}: sin vehículos asociados.`)
      esperadas += patentes.length

      let pasadas = 0
      for (const patente of patentes) {
        await pausaHumana(1_000, 2_200)
        const resp = await api.post(urlDetalle, {
          form: { _token: tokenDe(html), tipo_transito: "TODOS", transito_desde: fechaPortal(desde), transito_hasta: fechaPortal(hasta), patente_vehiculo: patente },
          timeout: 45_000,
        })
        if (!resp.ok()) {
          ctx.advertir(`No se pudieron consultar los tránsitos de ${patente} (HTTP ${resp.status()}).`)
          continue
        }
        const cuerpo = await leer(resp)
        const leido = parsearTransitosSurvias(cuerpo)
        // La respuesta repite la consulta: si no coincide, el resultado es de otra patente u otras fechas.
        if (leido.patente !== patente || leido.desde !== fechaPortal(desde) || leido.hasta !== fechaPortal(hasta)) {
          ctx.advertir(`El portal respondió otra consulta al pedir los tránsitos de ${patente}.`)
          continue
        }
        const filas = filtrarPorRangoFechas(leido.transitos, desde, hasta)
        if (leido.descartadas || filas.length !== leido.transitos.length || filas.some((t) => t.patente !== normalizarPatente(patente))) {
          ctx.advertir(`Tránsitos de ${patente}: filas ilegibles o fuera de la consulta.`)
        }
        registrarDetalle(ctx, `Convenio ${convenio.texto} · ${patente}`, desde, hasta, filas, cuerpo, {
          descartadas: leido.descartadas, ceroExplicito: leido.sinResultados && !leido.descartadas,
        })
        consultadas++
        pasadas += filas.length
        acumulados.push(...filas)
      }
      if (patentes.length) ctx.log(`Convenio ${convenio.texto}: ${patentes.length} patentes, ${pasadas} pasadas.`)
    }
    ctx.registrarControl?.({ unidad: "Convenios", esperados: convenios.length, consultados: conveniosLeidos })
    ctx.registrarControl?.({ unidad: "Patentes por convenio", esperados: esperadas, consultados: consultadas })
    return acumulados
  }
}

/** `2026-11-01` → `01-11-2026`, el único formato que acepta el portal. */
const fechaPortal = (iso: string) => iso.split("-").reverse().join("-")

const limpiar = (html: string) => decodificarEntidadesHtml(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const atributo = (etiqueta: string, nombre: string) => decodificarEntidadesHtml(new RegExp(`\\b${nombre}="([^"]*)"`).exec(etiqueta)?.[1] ?? "")
const etiquetaPorNombre = (html: string, tipo: string, nombre: string) => new RegExp(`<${tipo}\\b[^>]*\\bname="${nombre}"[^>]*>`).exec(html)?.[0] ?? ""
const tokenDe = (html: string) => atributo(etiquetaPorNombre(html, "input", "_token"), "value")

function opcionesDe(html: string, nombre: string): { valor: string; texto: string; elegida: boolean }[] {
  const lista = new RegExp(`<select\\b[^>]*\\bname="${nombre}"[^>]*>([\\s\\S]*?)</select>`).exec(html)?.[1] ?? ""
  return [...lista.matchAll(/(<option\b[^>]*>)([^<]*)/g)]
    .map((m) => ({ valor: atributo(m[1]!, "value"), texto: limpiar(m[2]!), elegida: /\bselected\b/.test(m[1]!) }))
    .filter((o) => o.valor)
}
const elegidaDe = (html: string, nombre: string) => opcionesDe(html, nombre).find((o) => o.elegida)?.valor ?? null

export interface ConsultaSurvias {
  patente: string | null
  desde: string
  hasta: string
  sinResultados: boolean
  transitos: TransitoAdapter[]
  descartadas: number
}

/** Lee la respuesta de "Detalle de tránsitos": la consulta que repite el formulario y sus filas. */
export function parsearTransitosSurvias(html: string): ConsultaSurvias {
  const tabla = /<table\b[^>]*\bid="documentos_emitidos"[^>]*>([\s\S]*?)<\/table>/.exec(html)?.[1]
  const sinResultados = !tabla && /Sin resultados para los criterios/i.test(html)
  if (!tabla && !sinResultados) throw new Error("Survías no mostró la tabla de tránsitos ni informó que no hay resultados.")
  const filas = [...(tabla ?? "").matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1]!.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => limpiar(c[1]!)))
  if (tabla && filas[0]?.join("|") !== COLUMNAS.join("|")) throw new Error(`Survías cambió las columnas de tránsitos: ${filas[0]?.join(", ")}.`)

  const transitos: TransitoAdapter[] = []
  for (const celdas of filas.slice(1)) {
    const [patentePortal = "", fecha = "", hora = "", puntoCobro = "", categoria = "", valor = ""] = celdas
    const patente = normalizarPatente(patentePortal)
    const fechaHora = /^\d{2}:\d{2}/.test(hora) ? parsearFechaHora(`${fecha} ${hora}`) : null
    const monto = parsearMontoCLP(valor)
    if (celdas.length !== COLUMNAS.length || !patente || !fechaHora || !puntoCobro || monto === null) continue
    transitos.push({
      patente, patentePortal, fechaHora, horaInformada: true, puntoCobro,
      sentido: /\b(NS|SN)$/.exec(puntoCobro)?.[1] ?? null,
      categoria: categoria || null, monto, documento: null,
      raw: { patente: patentePortal, fecha, hora, puntoCobro, categoria, monto: valor },
    })
  }
  return {
    patente: elegidaDe(html, "patente_vehiculo"),
    desde: atributo(etiquetaPorNombre(html, "input", "transito_desde"), "value"),
    hasta: atributo(etiquetaPorNombre(html, "input", "transito_hasta"), "value"),
    sinResultados, transitos, descartadas: Math.max(0, filas.length - 1) - transitos.length,
  }
}
