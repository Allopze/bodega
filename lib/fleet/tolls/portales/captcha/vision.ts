import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import type { BrowserContext, Frame } from "patchright"
import { DIR_DATA } from "../config"
import { mensajeError } from "../dominio/errores"
import { pythonVision, rutaModeloVision, scriptVision, umbrales4x4PorDefecto } from "./config"
import {
  archivarTablero4x4,
  type ResultadoImagen,
  type TableroArchivado,
} from "./metricas_imagenes"
import type { OpcionesVision } from "./tipos"

export { hayClasificadorVision, pythonVision, rutaModeloVision, scriptVision } from "./config"
export type { OpcionesVision } from "./tipos"

function dirTrabajoDe(opciones: OpcionesVision = {}): string {
  return opciones.dirTrabajo ?? resolve(DIR_DATA, "captcha")
}

/** Clases de objetos válidas que el modelo YOLO11x-cls sabe identificar (excluye `Other`). */
export const CLASES_MODELO_VISION = new Set([
  "Bicycle",
  "Bridge",
  "Bus",
  "Car",
  "Chimney",
  "Crosswalk",
  "Hydrant",
  "Motorcycle",
  "Mountain",
  "Palm",
  "Stair",
  "Tractor",
  "Traffic Light",
])

export interface Clasificacion {
  /** Clase del modelo a la que se tradujo la consigna. */
  objetivo: string
  /** true si la consigna corresponde a una de las clases soportadas por el modelo. */
  soportado?: boolean
  modelo: string
  /** Tres clases más probables por casilla, con su probabilidad. */
  clases: [string, number][][]
}

/** Casilla del tablero dentro de la imagen que sirve Google. */
export interface CeldaSprite {
  /** Columna del recorte (0-based). */
  col: number
  /** Fila del recorte (0-based). */
  fila: number
  /** Lado del tablero: 3 o 4 (1 para teselas individuales reemplazadas dinámicamente). */
  grid: number
  /** Ruta opcional si esta casilla tiene una imagen individual distinta del sprite. */
  imagen?: string
}

/** Tablero capturado: una sola imagen y el recorte de cada casilla. */
export interface TableroCapturado {
  /** Ruta de la imagen completa que sirve Google. */
  imagen: string
  celdas: CeldaSprite[]
  /** Identidad del tablero (imagen, estilos y consigna), para detectar si cambió. */
  firma: string
  /** Copia archivada del tablero 4×4, si se guardó para evaluación. */
  archivo4x4?: TableroArchivado
}

/**
 * Clasifica las casillas recortadas.
 *
 * El modelo corre en local con onnxruntime: las imágenes no salen del equipo.
 * Es un YOLO11x-cls entrenado con 57 000 imágenes reales de reCAPTCHA.
 */
export function clasificarTeselas(
  objetivo: string,
  tablero: TableroCapturado,
  opciones: OpcionesVision = {},
): Clasificacion {
  const script = opciones.script ?? scriptVision()
  const python = opciones.python ?? pythonVision()
  const entrada = JSON.stringify({ objetivo, imagen: tablero.imagen, celdas: tablero.celdas })

  const salida = execFileSync(python, [script], {
    input: entrada,
    encoding: "utf8",
    timeout: 120_000,
    stdio: ["pipe", "pipe", "ignore"],
    env: {
      ...process.env,
      PYTHONWARNINGS: "ignore",
      CAPTCHA_VISION_MODELO: rutaModeloVision(opciones),
    },
  })

  const datos = JSON.parse(salida.trim()) as { error?: string } & Partial<Clasificacion>
  if (datos.error) throw new Error(datos.error)
  if (!Array.isArray(datos.clases)) throw new Error("el clasificador no devolvió clases")

  const objResuelto = datos.objetivo ?? objetivo
  return {
    objetivo: objResuelto,
    soportado: datos.soportado ?? CLASES_MODELO_VISION.has(objResuelto),
    modelo: datos.modelo ?? "",
    clases: datos.clases,
  }
}

/**
 * Lee la consigna del desafío.
 *
 * El portal entrega la instrucción en español, por ejemplo
 * "Selecciona todas las imágenes con taxis".
 */
export async function leerConsigna(desafio: Frame): Promise<string> {
  return desafio
    .evaluate(() => {
      const nodo = document.querySelector(
        ".rc-imageselect-desc-wrapper, .rc-imageselect-desc-no-canonical, .rc-imageselect-desc",
      )
      const texto = (nodo?.textContent ?? "").replace(/\s+/g, " ").trim()
      // Se quita la ayuda final ("Si no hay ninguna, haz clic en Omitir").
      return texto.replace(/Si no hay.*$/i, "").trim()
    })
    .catch(() => "")
}

/** Extrae el objeto de la consigna ("… con taxis" → "taxis"). */
export function objetivoDeConsigna(consigna: string): string {
  const texto = consigna.trim()
  const patrones = [
    /(?:imágenes|imagenes|cuadros?|cuadradas?|cuadrados?)\s+con\s+(.+)$/i,
    /(?:selecciona|seleccione)\s+(?:todas?\s+)?(?:las\s+)?(.+)$/i,
  ]
  // El artículo inicial ("un autobús") confunde al traductor: se quita.
  // El texto de ayuda ("Haz clic en verificar…") viene pegado en el mismo nodo.
  const sinArticulo = (t: string): string =>
    t
      // El portal pega la ayuda sin espacio: "incendiosHaz clic…".
      .replace(/([a-záéíóúñ])([A-ZÁÉÍÓÚÑ])/g, "$1 $2")
      .replace(/\s*(?:haz clic|si no hay|verificar cuando).*$/i, "")
      .replace(/[.;].*$/, "")
      .replace(/\bque\s+contengan?\b.*$/i, "")
      .replace(/^(?:un|una|unos|unas|el|la|los|las)\s+/i, "")
      .trim()

  for (const p of patrones) {
    const m = texto.match(p)
    if (m?.[1]) return sinArticulo(m[1])
  }
  return sinArticulo(texto)
}

interface EstadoTablero {
  origen: string
  consigna: string
  celdas: { top: string; left: string; src: string }[]
}

async function leerEstadoTablero(desafio: Frame): Promise<EstadoTablero | null> {
  const info = await desafio
    .evaluate(() => {
      const imgs = [...document.querySelectorAll("#rc-imageselect-target td img")] as HTMLImageElement[]
      const nodo = document.querySelector(
        ".rc-imageselect-desc-wrapper, .rc-imageselect-desc-no-canonical, .rc-imageselect-desc",
      )
      const consigna = (nodo?.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/Si no hay.*$/i, "")
        .trim()
      return {
        origen: imgs[0]?.src ?? "",
        consigna,
        celdas: imgs.map((img) => ({
          top: img.style.top || "",
          left: img.style.left || "",
          src: img.src ?? "",
        })),
      }
    })
    .catch(() => null)

  if (!info || !info.origen || info.celdas.length === 0) return null
  return info
}

function firmaDeEstado(info: EstadoTablero): string {
  return createHash("sha1")
    .update(JSON.stringify({ origen: info.origen, consigna: info.consigna, celdas: info.celdas }))
    .digest("hex")
}

/** Firma del estado actual del tablero; null si el panel no está montado. */
export async function firmaTablero(desafio: Frame): Promise<string | null> {
  const info = await leerEstadoTablero(desafio)
  return info ? firmaDeEstado(info) : null
}

/** Lado del tablero (3 o 4) contando las celdas del panel. */
export async function gridDelTablero(desafio: Frame): Promise<3 | 4 | undefined> {
  const celdas = await desafio.locator("#rc-imageselect-target td").count().catch(() => 0)
  if (celdas === 9) return 3
  if (celdas === 16) return 4
  return undefined
}

/**
 * Captura el tablero del desafío.
 *
 * reCAPTCHA no sirve una imagen por casilla: sirve **una sola imagen** (300×300
 * o 450×450) y cada casilla la muestra desplazada por CSS (`top`/`left` en
 * porcentajes de −100 %, −200 %…). Descargar `img.src` por casilla devolvía
 * siempre la misma imagen y el modelo puntuaba todas las casillas igual.
 *
 * Aquí se descarga la imagen una vez y se anotan los recortes: cada casilla es
 * un tercio (3×3) o un cuarto (4×4) del original. Así el modelo recibe el
 * recorte nativo, que es lo que vio en entrenamiento.
 */
export async function capturarTablero(
  desafio: Frame,
  context: BrowserContext,
  prefijo = "tablero",
  opciones: OpcionesVision = {},
  meta: { consigna?: string; objetivo?: string; portal?: string } = {},
): Promise<TableroCapturado | null> {
  const dirTrabajo = dirTrabajoDe(opciones)
  mkdirSync(dirTrabajo, { recursive: true })

  const info = await leerEstadoTablero(desafio)
  if (!info || !info.origen || info.celdas.length === 0) return null

  const celdas = info.celdas.map((c) => {
    // 0 %, −100 %, −200 % … indican el desplazamiento del sprite.
    const col = Math.abs(parseFloat(c.left) || 0) / 100
    const fila = Math.abs(parseFloat(c.top) || 0) / 100
    return { col, fila }
  })
  const desplazamientoMaximo = Math.max(...celdas.flatMap((c) => [c.col, c.fila]))
  const gridPorCeldas = info.celdas.length === 16 ? 4 : info.celdas.length === 9 ? 3 : 0
  const grid = Math.max(Math.round(desplazamientoMaximo) + 1, gridPorCeldas)
  const firma = firmaDeEstado(info)

  const ruta = resolve(dirTrabajo, `${prefijo}.png`)
  let bytes: Buffer | undefined
  try {
    const respuesta = await context.request.get(info.origen)
    if (!respuesta.ok()) return null
    bytes = await respuesta.body()
    writeFileSync(ruta, bytes)
  } catch {
    return null
  }
  if (!bytes) return null

  const celdasNormalizadas = celdas.map((c) => ({ col: Math.round(c.col), fila: Math.round(c.fila), grid }))
  const archivo4x4 =
    grid >= 4
      ? archivarTablero4x4(dirTrabajo, bytes, {
          portal: meta.portal ?? "",
          grid,
          consigna: meta.consigna ?? info.consigna,
          objetivo: meta.objetivo ?? "",
          firma,
          celdas: celdasNormalizadas,
        }) ?? undefined
      : undefined

  return { imagen: ruta, firma, celdas: celdasNormalizadas, archivo4x4 }
}

/** Archiva una copia del tablero 4×4 visible sin clasificarlo ni marcarlo. */
export async function archivarTablero4x4Visible(
  desafio: Frame,
  context: BrowserContext,
  opciones: OpcionesVision = {},
  etiqueta = "CAPTCHA",
): Promise<void> {
  try {
    if ((await gridDelTablero(desafio)) !== 4) return
    const consigna = await leerConsigna(desafio)
    const objetivo = consigna ? objetivoDeConsigna(consigna) : ""
    await capturarTablero(desafio, context, "tablero", opciones, { consigna, objetivo, portal: etiqueta })
  } catch {
    // El banco de tableros es diagnóstico: nunca debe afectar el flujo del CAPTCHA.
  }
}

/**
 * Verifica que el tablero no haya cambiado desde que se capturó.
 *
 * Los desafíos 4×4 se refrescan solos cada pocos segundos: si la imagen, los
 * recortes o la consigna cambiaron, las casillas calculadas ya no corresponden
 * y hay que volver a empezar.
 */
export async function tableroSinCambios(desafio: Frame, firma: string): Promise<boolean> {
  const actual = await firmaTablero(desafio)
  return actual === firma
}

async function leerSrcsTablero(desafio: Frame): Promise<string[]> {
  return desafio
    .evaluate(() =>
      [...document.querySelectorAll("#rc-imageselect-target td img")].map(
        (img) => (img as HTMLImageElement).src ?? "",
      ),
    )
    .catch(() => [] as string[])
}

/**
 * Marca las casillas indicadas y pulsa Verificar.
 *
 * Las casillas se pulsan una por una con el click de Playwright: reCAPTCHA
 * pinta el borde de selección y vuelve a pedir el tablero si el click no
 * registra, así que no sirve forzar el estado por JavaScript.
 */
export async function marcarTeselas(
  desafio: Frame,
  indices: number[],
  opciones: { firma?: string } = {},
): Promise<void> {
  for (const i of indices) {
    if (opciones.firma && !(await tableroSinCambios(desafio, opciones.firma))) return
    const celda = desafio.locator("#rc-imageselect-target td").nth(i)
    if ((await celda.count().catch(() => 0)) === 0) continue
    await celda.scrollIntoViewIfNeeded().catch(() => {})
    const ok = await celda.click({ timeout: 5_000 }).then(() => true, () => false)
    if (!ok) await celda.click({ timeout: 5_000, force: true }).catch(() => {})
    // Pausa corta: evita que Google agrupe los clicks como un solo gesto.
    await new Promise((r) => setTimeout(r, 120))
  }
}

/**
 * Comprueba que las casillas marcadas quedaron seleccionadas de verdad.
 *
 * En los desafíos dinámicos la casilla se recarga al pulsarla y el click puede
 * perderse: si no se verifica, se envía un tablero incompleto y el portal lo
 * rechaza. El índice se calcula por la posición del `td` en el tablero, no por
 * su `id` (que reCAPTCHA no siempre asigna o puede cambiar).
 */
export async function seleccionActual(desafio: Frame): Promise<number[]> {
  return desafio
    .evaluate(() => {
      const tds = [...document.querySelectorAll("#rc-imageselect-target td")]
      const marcadas = [
        ...document.querySelectorAll(
          "#rc-imageselect-target .rc-imageselect-tileselected, #rc-imageselect-target .rc-imageselect-dynamic-selected",
        ),
      ]
      return tds
        .map((td, idx) => (marcadas.some((m) => m === td || td.contains(m)) ? idx : -1))
        .filter((idx) => idx >= 0)
    })
    .catch(() => [])
}

/** true si la consigna pide encadenar reemplazos hasta que no quede ningún objeto. */
export function esConsignaDinamica(consigna: string): boolean {
  return /(?:hasta que no quede|cuando ya no quede|ya no quede ninguna|when there are none|until none|none remain|click verify once)/i.test(
    consigna,
  )
}

export interface Umbrales4x4 {
  dominante?: number
  segundo?: number
}

/**
 * Elige las casillas que contienen el objeto.
 *
 * El modelo entrega una probabilidad calibrada por clase (softmax), así que se
 * acepta la casilla cuando el objetivo es la clase dominante con confianza
 * suficiente, o cuando queda en segundo lugar con probabilidad relevante
 * (`>= 0.25`, ya que en un softmax la 2.ª clase nunca puede superar `0.50`).
 *
 * En tableros 4×4 (`clases.length === 16`), cada celda es un recorte pequeño
 * (`1/16` de la escena) que tiende a sobre-marcar por contexto: se exige mayor
 * confianza dominante (`>= 0.58`) y solo se acepta el 2.º lugar si el 1.º fue
 * `Other` con confianza `>= 0.35`.
 *
 * `Other` es la clase de descarte del modelo y nunca cuenta como coincidencia.
 */
export function elegirTeselas(
  clases: [string, number][][],
  objetivo: string,
  umbralDominante = 0.4,
  umbralSegundo = 0.25,
  umbrales4x4: Umbrales4x4 = {},
): number[] {
  const elegidas: number[] = []
  // `Other` no es un objeto: es la clase de descarte del modelo.
  if (objetivo === "Other") return elegidas

  const esCuatroPorCuatro = clases.length === 16
  const minDominante = esCuatroPorCuatro
    ? (umbrales4x4.dominante ?? Math.max(umbralDominante, 0.58))
    : umbralDominante
  const minSegundo = esCuatroPorCuatro
    ? (umbrales4x4.segundo ?? Math.max(umbralSegundo, 0.35))
    : umbralSegundo

  for (let i = 0; i < clases.length; i++) {
    const ranking = clases[i] ?? []
    const posicion = ranking.findIndex(([clase]) => clase === objetivo)
    if (posicion < 0) continue

    const confianza = ranking[posicion]?.[1] ?? 0
    const primero = ranking[0]?.[0] ?? ""
    if (posicion === 0 && confianza >= minDominante) {
      elegidas.push(i)
    } else if (posicion === 1 && confianza >= minSegundo && (!esCuatroPorCuatro || primero === "Other")) {
      elegidas.push(i)
    }
  }

  return elegidas
}

function umbrales4x4Efectivos(opciones: OpcionesVision): Umbrales4x4 {
  const porDefecto = umbrales4x4PorDefecto()
  return {
    dominante: opciones.umbral4x4 ?? porDefecto.dominante,
    segundo: opciones.umbralSegundo4x4 ?? porDefecto.segundo,
  }
}

export interface ResultadoDesafioImagenes {
  marcado: boolean
  consigna: string
  objetivo: string
  grid: number
  indices: number[]
  motivo?: ResultadoImagen
  detalle?: string
  confianzaMax?: number
  firma?: string
  archivo4x4?: TableroArchivado
}

/**
 * Resuelve un desafío de imágenes.
 *
 * Devuelve `marcado: true` si el tablero quedó marcado; la validación la hace
 * quien llama (pulsando Verificar y esperando el token). Incluye metadatos del
 * intento para métricas y evaluación.
 */
export async function resolverDesafioImagenes(
  desafio: Frame,
  context: BrowserContext,
  opciones: OpcionesVision = {},
  log: (mensaje: string) => void = () => {},
  etiqueta = "CAPTCHA",
): Promise<ResultadoDesafioImagenes> {
  // Al volver desde el audio bloqueado, el tablero tarda en montarse: sin esta
  // espera la consigna aún no existe y el desafío se descarta por error.
  await desafio
    .waitForSelector(".rc-imageselect-desc-wrapper, .rc-imageselect-desc-no-canonical, .rc-imageselect-desc", {
      timeout: 8_000,
    })
    .catch(() => {})

  const consigna = await leerConsigna(desafio)
  if (!consigna) {
    log(`${etiqueta}: no se pudo leer la consigna del desafío de imágenes`)
    return { marcado: false, consigna: "", objetivo: "", grid: 3, indices: [], motivo: "sin_consigna" }
  }
  const objetivo = objetivoDeConsigna(consigna)
  log(`${etiqueta}: desafío de imágenes «${objetivo}»`)

  const tablero = await capturarTablero(desafio, context, "tablero", opciones, {
    consigna,
    objetivo,
    portal: etiqueta,
  })
  if (!tablero) {
    log(`${etiqueta}: no se pudo capturar el tablero del desafío`)
    return { marcado: false, consigna, objetivo, grid: 3, indices: [], motivo: "sin_tablero" }
  }
  const grid = tablero.celdas[0]?.grid ?? 3
  const metaBase = {
    consigna,
    objetivo,
    grid,
    firma: tablero.firma,
    archivo4x4: tablero.archivo4x4,
  }

  let clasificacion: Clasificacion
  try {
    clasificacion = clasificarTeselas(objetivo, tablero, opciones)
  } catch (err) {
    log(`${etiqueta}: el clasificador de imágenes falló: ${mensajeError(err)}`)
    return { marcado: false, ...metaBase, indices: [], motivo: "error_clasificador" }
  }
  if (clasificacion.soportado === false || !CLASES_MODELO_VISION.has(clasificacion.objetivo)) {
    log(`${etiqueta}: consigna «${objetivo}» (${clasificacion.objetivo}) fuera de las clases del modelo; se recarga`)
    return { marcado: false, ...metaBase, indices: [], motivo: "no_soportado" }
  }

  const indices = elegirTeselas(
    clasificacion.clases,
    clasificacion.objetivo,
    opciones.umbral ?? 0.4,
    undefined,
    umbrales4x4Efectivos(opciones),
  )
  const detalle = clasificacion.clases
    .map((ranking, i) => {
      const [clase, p] = ranking[0] ?? ["?", 0]
      return `${i}:${clase}(${p.toFixed(2)})`
    })
    .join(" ")
  const confianzaMax = clasificacion.clases.reduce((max, ranking) => Math.max(max, ranking[0]?.[1] ?? 0), 0)
  log(`${etiqueta}: casillas ${indices.length ? indices.join(", ") : "ninguna"} — ${detalle}`)

  // El desafío pudo refrescarse mientras el modelo clasificaba: los índices
  // ya no valdrían y marcaríamos casillas equivocadas.
  if (!(await tableroSinCambios(desafio, tablero.firma))) {
    log(`${etiqueta}: el tablero cambió durante la clasificación; se reintenta`)
    return {
      marcado: false,
      ...metaBase,
      indices,
      detalle,
      confianzaMax,
      motivo: "tablero_cambiado",
    }
  }

  const dinamico = esConsignaDinamica(consigna)
  const srcsAntes = await leerSrcsTablero(desafio)

  // Sin casillas coincidentes el desafío se omite: reCAPTCHA lo acepta cuando
  // realmente no hay ningún objeto en el tablero.
  await marcarTeselas(desafio, indices, dinamico ? {} : { firma: tablero.firma })

  // Verificación: en desafíos dinámicos el click puede perderse al recargarse
  // la casilla. Si faltan selecciones se reintenta una vez antes de enviar.
  const seleccionadas = await seleccionActual(desafio)
  const faltan = indices.filter((i) => !seleccionadas.includes(i))
  if (faltan.length > 0) {
    log(`${etiqueta}: ${faltan.length} casilla(s) no quedaron marcadas; se reintenta`)
    await marcarTeselas(desafio, faltan, dinamico ? {} : { firma: tablero.firma })
    const trasReintento = await seleccionActual(desafio)
    const aunFaltan = faltan.filter((i) => !trasReintento.includes(i))
    if (aunFaltan.length > 0) {
      log(`${etiqueta}: no se pudieron marcar las casillas ${aunFaltan.join(", ")}; se recarga el desafío`)
      return { marcado: false, ...metaBase, indices, detalle, confianzaMax, motivo: "error_marcado" }
    }
  }

  // En tableros dinámicos (3×3 y 4×4) las casillas pulsadas pueden reemplazarse
  // por imágenes individuales nuevas; se resuelven hasta que no queden objetos.
  if (indices.length > 0 && (tablero.celdas.length === 9 || tablero.celdas.length === 16)) {
    await resolverReemplazosDinamicos(
      desafio,
      context,
      objetivo,
      tablero,
      indices,
      opciones,
      log,
      etiqueta,
      consigna,
      srcsAntes,
      dinamico,
    )
  }

  return { marcado: true, ...metaBase, indices, detalle, confianzaMax }
}

const MAX_RONDAS_DINAMICAS = 10
const MAX_LECTURAS_DINAMICAS = 30
const ESPERA_SONDEO_DINAMICO_MS = 400

interface EstadoCeldaTablero {
  src: string
  dinamico: boolean
}

async function leerEstadoCeldasTablero(desafio: Frame): Promise<EstadoCeldaTablero[]> {
  return desafio
    .evaluate(() =>
      [...document.querySelectorAll("#rc-imageselect-target td")].map((td) => {
        const img = td.querySelector("img") as HTMLImageElement | null
        return {
          src: img?.src ?? "",
          dinamico: td.classList.contains("rc-imageselect-dynamic-selected"),
        }
      }),
    )
    .catch(() => [] as EstadoCeldaTablero[])
}

async function resolverReemplazosDinamicos(
  desafio: Frame,
  context: BrowserContext,
  objetivo: string,
  tableroInicial: TableroCapturado,
  indicesPulsados: number[],
  opciones: OpcionesVision,
  log: (mensaje: string) => void,
  etiqueta = "CAPTCHA",
  consigna = "",
  srcsAntes: string[] = [],
  dinamico = esConsignaDinamica(consigna),
): Promise<void> {
  const dirTrabajo = dirTrabajoDe(opciones)
  mkdirSync(dirTrabajo, { recursive: true })
  const totalCeldas = tableroInicial.celdas.length
  const urlsDescargadas = new Set<string>()
  let srcsPrevios = [...srcsAntes]
  let candidatos = [...indicesPulsados]
  const maxLecturas = dinamico ? MAX_LECTURAS_DINAMICAS : 2

  for (let ronda = 1; ronda <= MAX_RONDAS_DINAMICAS && candidatos.length > 0; ronda++) {
    let celdas: EstadoCeldaTablero[] = []
    let cambio = false
    for (let lectura = 0; lectura < maxLecturas; lectura++) {
      await new Promise((r) => setTimeout(r, lectura === 0 ? ESPERA_SONDEO_DINAMICO_MS : ESPERA_SONDEO_DINAMICO_MS))
      celdas = await leerEstadoCeldasTablero(desafio)
      if (celdas.length !== totalCeldas) return
      cambio = candidatos.some((idx) => {
        const actual = celdas[idx]?.src ?? ""
        return Boolean(actual) && actual !== (srcsPrevios[idx] ?? "")
      })
      if (cambio) break
      const pendiente = candidatos.some((idx) => celdas[idx]?.dinamico)
      if (lectura >= 1 && !pendiente) return
      if (!dinamico && lectura >= 1) return
    }
    if (!cambio) return

    const nuevasCeldas: { indiceTablero: number; url: string; ruta: string }[] = []
    for (const idx of candidatos) {
      const src = celdas[idx]?.src ?? ""
      if (!src || src === (srcsPrevios[idx] ?? "") || urlsDescargadas.has(src)) continue
      urlsDescargadas.add(src)
      const ruta = resolve(dirTrabajo, `tablero_din_${ronda}_${idx}.png`)
      try {
        const resp = await context.request.get(src)
        if (!resp.ok()) continue
        writeFileSync(ruta, await resp.body())
        nuevasCeldas.push({ indiceTablero: idx, url: src, ruta })
      } catch {
        // Si falla la descarga de una casilla reemplazada, se ignora.
      }
    }

    if (nuevasCeldas.length === 0) return
    srcsPrevios = celdas.map((c) => c.src)

    try {
      const clasificacion = clasificarTeselas(
        objetivo,
        {
          imagen: nuevasCeldas[0]!.ruta,
          firma: nuevasCeldas[0]!.url,
          celdas: nuevasCeldas.map((c) => ({ col: 0, fila: 0, grid: 1, imagen: c.ruta })),
        },
        opciones,
      )
      const umbral = opciones.umbral ?? 0.4
      const elegidasRelativas = elegirTeselas(
        clasificacion.clases,
        clasificacion.objetivo,
        umbral,
        undefined,
        umbrales4x4Efectivos(opciones),
      )
      const nuevosIndices = elegidasRelativas.map((pos) => nuevasCeldas[pos]!.indiceTablero)
      if (nuevosIndices.length === 0) return
      const lado = Math.round(Math.sqrt(totalCeldas))
      log(`${etiqueta}: reemplazo dinámico ${lado}×${lado} (ronda ${ronda}): casillas ${nuevosIndices.join(", ")}`)
      await marcarTeselas(desafio, nuevosIndices)
      const seleccionadas = await seleccionActual(desafio)
      const faltan = nuevosIndices.filter((i) => !seleccionadas.includes(i))
      if (faltan.length > 0) {
        await marcarTeselas(desafio, faltan)
        const trasReintento = await seleccionActual(desafio)
        if (faltan.some((i) => !trasReintento.includes(i))) return
      }
      candidatos = nuevosIndices
    } catch {
      return
    }
  }
}
