import { createHash } from "node:crypto"
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { dirname, resolve } from "node:path"
import { DIR_DATA } from "../config"

export type ResultadoImagen =
  | "aceptado"
  | "rechazado"
  | "tablero_cambiado"
  | "sin_clases"
  | "no_soportado"
  | "sin_consigna"
  | "sin_tablero"
  | "error_clasificador"
  | "error_marcado"

export interface EventoImagen {
  fecha: string
  portal: string
  grid: number
  consigna: string
  objetivo: string
  indices: number[]
  resultado: ResultadoImagen
  duracionMs?: number
  confianzaMax?: number
  detalle?: string
  archivo4x4?: string
}

export interface MetaArchivo4x4 {
  portal: string
  grid: number
  consigna: string
  objetivo: string
  firma: string
  celdas: unknown
}

export interface TableroArchivado {
  id: string
  imagen: string
  json: string
}

const MAX_BYTES_METRICAS = 5 * 1024 * 1024

function deshabilitado(): boolean {
  const valor = process.env.CAPTCHA_METRICAS?.trim().toLowerCase()
  return Boolean(valor && ["off", "0", "false", "no"].includes(valor))
}

export function archivoMetricasImagenes(): string {
  return process.env.CAPTCHA_METRICAS_ARCHIVO?.trim() || resolve(DIR_DATA, "captcha", "metricas-imagenes.jsonl")
}

/** Agrega una línea JSON con el resultado de un desafío de imágenes. Nunca lanza. */
export function registrarEventoImagen(evento: EventoImagen, archivo = archivoMetricasImagenes()): void {
  if (deshabilitado()) return
  try {
    mkdirSync(dirname(archivo), { recursive: true })
    if (existsSync(archivo) && statSync(archivo).size > MAX_BYTES_METRICAS) {
      renameSync(archivo, `${archivo}.old`)
    }
    appendFileSync(archivo, `${JSON.stringify(evento)}\n`, "utf8")
  } catch {
    // Las métricas son diagnóstico: un fallo no debe afectar la resolución.
  }
}

function maxTableros4x4(): number {
  const valor = Number(process.env.CAPTCHA_MAX_TABLEROS_4X4)
  return Number.isInteger(valor) && valor > 0 ? valor : 100
}

function podarTableros4x4(dir: string): void {
  try {
    const max = maxTableros4x4()
    const archivos = readdirSync(dir)
      .filter((nombre) => nombre.endsWith(".json"))
      .map((nombre) => {
        const ruta = resolve(dir, nombre)
        return { ruta, mtime: statSync(ruta).mtimeMs }
      })
      .sort((a, b) => a.mtime - b.mtime)
    while (archivos.length > max) {
      const viejo = archivos.shift()
      if (!viejo) break
      try {
        unlinkSync(viejo.ruta)
        unlinkSync(viejo.ruta.replace(/\.json$/, ".png"))
      } catch {
        // Si ya no existe, se sigue con el siguiente.
      }
    }
  } catch {
    // La poda es best-effort.
  }
}

/** Guarda una copia del tablero 4×4 y su sidecar JSON. Devuelve null si falla. */
export function archivarTablero4x4(
  dirTrabajo: string,
  bytes: Buffer,
  meta: MetaArchivo4x4,
): TableroArchivado | null {
  if (deshabilitado()) return null
  try {
    const dir = resolve(dirTrabajo, "4x4")
    mkdirSync(dir, { recursive: true })
    const id = createHash("sha256").update(bytes).digest("hex").slice(0, 16)
    const imagen = resolve(dir, `tablero-${id}.png`)
    const json = resolve(dir, `tablero-${id}.json`)
    if (!existsSync(imagen)) writeFileSync(imagen, bytes)
    if (!existsSync(json)) {
      writeFileSync(
        json,
        JSON.stringify(
          {
            id,
            imagen: `tablero-${id}.png`,
            fecha: new Date().toISOString(),
            portal: meta.portal,
            grid: meta.grid,
            consigna: meta.consigna,
            objetivo: meta.objetivo,
            firma: meta.firma,
            celdas: meta.celdas,
            resultado: null,
          },
          null,
          2,
        ),
      )
    }
    podarTableros4x4(dir)
    return { id, imagen, json }
  } catch {
    return null
  }
}

/** Completa el sidecar del tablero con el resultado observado. */
export function actualizarTablero4x4(
  dirTrabajo: string,
  id: string,
  datos: {
    resultado?: ResultadoImagen
    indices?: number[]
    confianzaMax?: number
    detalle?: string
    },
): void {
  if (deshabilitado() || !id) return
  try {
    const ruta = resolve(dirTrabajo, "4x4", `tablero-${id}.json`)
    if (!existsSync(ruta)) return
    const actual = JSON.parse(readFileSync(ruta, "utf8")) as Record<string, unknown>
    writeFileSync(ruta, JSON.stringify({ ...actual, ...datos }, null, 2))
  } catch {
    // La actualización del sidecar es best-effort.
  }
}
