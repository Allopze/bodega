import type { TransitoAdapter } from "./adapters/base"
import type { CobroRepetido } from "./dominio/cobertura"
import { contradictorios } from "./adapters/utilidades"
import { claveTransito, sinHora, TransitoSchema, type Transito } from "./dominio/modelos"

/**
 * Valida y normaliza los tránsitos crudos de una cuenta:
 *  - fila inválida → se descarta con aviso (no tumba la cuenta)
 *  - fuera de `[desde, hasta]` → se ignora (el reemplazo por rango los perdería)
 *  - sin hora se numeran las ocurrencias. Con hora se conservan conflictos para revisión.
 *  - repetida con hora → se cuenta una vez. Si una factura que cuadra con su total oficial la cobra
 *    todas esas veces, es un cobro por reclamar; si no, puede ser un error de lectura y deja aviso
 *  - lote vacío → aviso
 */
export function armarLote(
  crudos: TransitoAdapter[],
  destino: { concesionaria: string; cuentaId: string; desde: string; hasta: string },
  advertir: (m: string) => void,
  log: (m: string) => void,
  ceroExplicito = false,
  cobros?: { facturasCuadradas: TransitoAdapter[][]; registrar: (r: CobroRepetido) => void },
): Transito[] {
  const { desde, hasta } = destino
  const validados: Transito[] = []
  const invalidos: string[] = []
  for (const item of crudos) {
    const r = TransitoSchema.safeParse({ ...item, concesionaria: destino.concesionaria, cuentaId: destino.cuentaId })
    if (r.success) validados.push(r.data)
    else invalidos.push(`${item.patente ?? "?"} ${item.fechaHora ?? "?"}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", ")}`)
  }
  if (invalidos.length > 0) {
    advertir(`Se descartaron ${invalidos.length} fila(s) inválida(s): ${invalidos.slice(0, 3).join(" | ")}${invalidos.length > 3 ? "…" : ""}`)
  }

  const enRango = validados.filter((t) => t.fechaHora.slice(0, 10) >= desde && t.fechaHora.slice(0, 10) <= hasta)
  if (enRango.length < validados.length) {
    log(`Se ignoraron ${validados.length - enRango.length} tránsitos fuera de ${desde}..${hasta}.`)
  }
  // Una página puede devolver las mismas pasadas en otro orden al repetir la consulta.
  enRango.sort((a, b) =>
    a.fechaHora.localeCompare(b.fechaHora) || a.patente.localeCompare(b.patente) ||
    a.puntoCobro.localeCompare(b.puntoCobro) || (a.sentido ?? "").localeCompare(b.sentido ?? "") ||
    (a.categoria ?? "").localeCompare(b.categoria ?? "") || a.monto - b.monto ||
    (a.documento ?? "").localeCompare(b.documento ?? ""))

  if (enRango.some(t => t.puntoCobro === "Pórtico s/i")) advertir("Hay pasadas sin plaza identificable.")
  const primera = new Map<string, Transito>()
  const vecesPorClave = new Map<string, number>()
  const lote: Transito[] = []
  const repetidas: Transito[] = []
  let ocurrenciasSinHora = 0
  for (const t of enRango) {
    const k = claveTransito(t)
    const n = (vecesPorClave.get(k) ?? 0) + 1
    vecesPorClave.set(k, n)
    const previa = primera.get(k)
    if (!previa) {
      primera.set(k, t)
      lote.push(t)
    } else if (sinHora(t.fechaHora, t.horaInformada) && sinHora(previa.fechaHora, previa.horaInformada)) {
      lote.push({ ...t, ocurrencia: n })
      ocurrenciasSinHora++
    } else if (contradictorios(previa, t) || previa.monto !== t.monto ||
      sinHora(previa.fechaHora, previa.horaInformada) !== sinHora(t.fechaHora, t.horaInformada)) {
      advertir("Conflicto de cobros en " + k + ". Revisar documentos, importes y sentidos.")
      lote.push({ ...t, ocurrencia: n })
    } else repetidas.push(t)
  }
  if (ocurrenciasSinHora > 0) {
    log(`${ocurrenciasSinHora} pasada(s) repetidas el mismo día sin hora informada se conservaron como ocurrencias distintas.`)
  }
  const facturadas = vecesFacturadas(cobros?.facturasCuadradas ?? [], destino)
  const cobradasDeMas = repetidas.filter((t) => t.documento && (facturadas.get(claveTransito(t)) ?? 0) >= vecesPorClave.get(claveTransito(t))!)
  for (const { patente, fechaHora, puntoCobro, monto, documento } of cobradasDeMas) {
    cobros!.registrar({ patente, fechaHora, puntoCobro, monto, documento: documento! })
  }
  if (cobradasDeMas.length > 0) {
    const monto = cobradasDeMas.reduce((s, t) => s + t.monto, 0)
    const facturas = [...new Set(cobradasDeMas.map((t) => `factura ${t.documento}`))].join(", ")
    log(`Cobros repetidos por reclamar: ${cobradasDeMas.length} por $${monto.toLocaleString("es-CL")} (${facturas}). Cada pasada se contó una sola vez.`)
  }
  const sinRespaldo = repetidas.length - cobradasDeMas.length
  if (sinRespaldo > 0) {
    advertir(`${sinRespaldo} tránsito(s) repetidos (misma patente, fecha-hora al segundo y pórtico) se contaron una sola vez.`)
  }
  if (lote.length === 0 && !ceroExplicito) {
    advertir(`La cuenta no devolvió tránsitos para ${desde}..${hasta}. Si la flota circuló por esta concesionaria, revisa el portal.`)
  }
  return lote
}

/** Veces que una misma factura cobra cada pasada. Leerla por dos vías no la multiplica. */
function vecesFacturadas(facturas: TransitoAdapter[][], destino: { concesionaria: string; cuentaId: string }): Map<string, number> {
  const maximo = new Map<string, number>()
  for (const filas of facturas) {
    const veces = new Map<string, number>()
    for (const f of filas) {
      const clave = claveTransito({ ...f, concesionaria: destino.concesionaria, cuentaId: destino.cuentaId })
      veces.set(clave, (veces.get(clave) ?? 0) + 1)
    }
    for (const [clave, n] of veces) maximo.set(clave, Math.max(maximo.get(clave) ?? 0, n))
  }
  return maximo
}
