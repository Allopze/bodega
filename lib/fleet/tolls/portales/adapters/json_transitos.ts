import { parsearFechaHora, parsearMontoCLP } from "../dominio/formatos"
import { normalizarPatente } from "../dominio/patentes"
import type { TransitoAdapter } from "./base"

const CLAVES_PATENTE = ["patente", "placa", "dominio", "licenseplate", "license_plate", "plate", "ppu", "tag"]
const CLAVES_FECHA = [
  "fechahora",
  "fecha_hora",
  "fechatransito",
  "fecha_transito",
  "fechapase",
  "fecha_pase",
  "transactiondate",
  "transaction_date",
  "fecha",
  "date",
  "datetime",
]
const CLAVES_MONTO = ["monto", "montototal", "monto_total", "total", "valor", "importe", "amount", "tarifa"]
const CLAVES_PUNTO = [
  "puntocobro",
  "punto_cobro",
  "portico",
  "portico_id",
  "porticoid",
  "plaza",
  "peaje",
  "peaje_id",
  "peajeid",
  "estacion",
  "punto",
  "location",
  "station",
]
const CLAVES_SENTIDO = ["sentido", "direction", "rumbo"]
const CLAVES_CATEGORIA = ["categoria", "category", "tipo", "categoriavehiculo"]
const CLAVES_DOCUMENTO = ["documento", "document", "factura", "invoice", "nrodocumento", "folio"]

function normalizarClave(clave: string): string {
  return clave
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
}

function buscar(obj: Record<string, unknown>, claves: string[]): unknown {
  const porClave = new Map(Object.entries(obj).map(([k, v]) => [normalizarClave(k), v]))
  for (const clave of claves) {
    const valor = porClave.get(normalizarClave(clave))
    if (valor !== undefined && valor !== null && valor !== "") return valor
  }
  return undefined
}

function textoOpcional(valor: unknown): string | null {
  if (valor === undefined || valor === null || valor === "") return null
  return String(valor).trim() || null
}

/**
 * Recorre una respuesta JSON y extrae objetos que parezcan tránsitos:
 * patente válida + fecha + monto + punto de cobro. Es deliberadamente conservador
 * para no confundir totales o resúmenes con tránsitos individuales.
 */
export function extraerTransitosDeJson(valor: unknown, maxProfundidad = 8): TransitoAdapter[] {
  const salida: TransitoAdapter[] = []
  const vistos = new Set<object>()

  const visitar = (nodo: unknown, profundidad: number): void => {
    if (profundidad > maxProfundidad || nodo === null || typeof nodo !== "object") return
    if (vistos.has(nodo)) return
    vistos.add(nodo)

    if (Array.isArray(nodo)) {
      for (const item of nodo) visitar(item, profundidad + 1)
      return
    }

    const obj = nodo as Record<string, unknown>
    const patentePortal = buscar(obj, CLAVES_PATENTE)
    const patente = normalizarPatente(patentePortal)
    const fecha = buscar(obj, CLAVES_FECHA)
    const fechaHora = parsearFechaHora(fecha)
    const monto = parsearMontoCLP(buscar(obj, CLAVES_MONTO))
    const punto = textoOpcional(buscar(obj, CLAVES_PUNTO))

    if (patente && fechaHora && monto !== null && punto) {
      salida.push({
        patente,
        patentePortal: String(patentePortal),
        fechaHora,
        horaInformada: /[T ]\d{1,2}:/.test(String(fecha)) || !fechaHora.endsWith("T00:00:00"),
        puntoCobro: punto,
        sentido: textoOpcional(buscar(obj, CLAVES_SENTIDO)),
        categoria: textoOpcional(buscar(obj, CLAVES_CATEGORIA)),
        monto,
        documento: textoOpcional(buscar(obj, CLAVES_DOCUMENTO)),
        raw: obj,
      })
      return
    }

    for (const hijo of Object.values(obj)) visitar(hijo, profundidad + 1)
  }

  visitar(valor, 0)
  return salida
}
