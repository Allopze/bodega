#!/usr/bin/env node
/**
 * Descarga el modelo del lector LOCAL de letra manuscrita (Reportes de turno):
 * Qwen3-VL-2B-Instruct en GGUF, los archivos oficiales de Qwen en Hugging Face
 * (licencia Apache-2.0). Los sirve el servicio `lector-manuscrito`
 * (llama.cpp) de docker-compose.yml; las fotos de los reportes nunca salen del
 * servidor.
 *
 * Son los mismos archivos que se midieron el 2026-12-10 contra 56 páginas
 * reales transcritas a mano (ver docs/deploy/LECTOR_MANUSCRITO.md). Se verifica
 * el sha256 de cada uno: un binario que cambió sin que nadie lo midiera no se
 * acepta.
 *
 * Lo corre `deploy:prod` en cada deploy antes de levantar el lector: la primera
 * vez descarga ≈1,9 GB; después, si los archivos no cambiaron, termina sin
 * volver a leerlos (la verificación queda anotada en `<archivo>.sha256`).
 *
 * Uso (host o contenedor):
 *   node scripts/install-paper-reader-model.mjs
 *   docker compose --profile lector run --rm install-paper-reader-model
 */

import { createHash } from "node:crypto"
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { join, resolve } from "node:path"

const REPO = "https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/resolve/main"

/** Nombre, tamaño en bytes y sha256 de cada archivo publicado (verificados el 2026-12-10). */
const FILES = [
  {
    name: "Qwen3VL-2B-Instruct-Q4_K_M.gguf",
    size: 1_107_409_952,
    sha256: "089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae",
  },
  {
    name: "mmproj-Qwen3VL-2B-Instruct-F16.gguf",
    size: 819_394_848,
    sha256: "c3d5afbef5287953acd57b4043d2269456e5761a4eaccb3b71b062996970aea5",
  },
]

const DESTINO = resolve(process.env.PAPER_READER_MODELS_DIR?.trim() || "/models")

function log(mensaje) {
  console.log(`[lector-manuscrito] ${mensaje}`)
}

async function sha256De(ruta) {
  const hash = createHash("sha256")
  await pipeline(createReadStream(ruta), hash)
  return hash.digest("hex")
}

/** La verificación anotada sigue valiendo si el archivo no se tocó después de anotarla. */
function verificadoAntes(ruta, archivo) {
  const marca = `${ruta}.sha256`
  if (!existsSync(marca)) return false
  return readFileSync(marca, "utf8").trim() === archivo.sha256 && statSync(marca).mtimeMs >= statSync(ruta).mtimeMs
}

function anotarVerificado(ruta, archivo) {
  writeFileSync(`${ruta}.sha256`, `${archivo.sha256}\n`, { mode: 0o644 })
}

async function instalar(archivo) {
  const ruta = join(DESTINO, archivo.name)
  if (existsSync(ruta) && statSync(ruta).size === archivo.size) {
    if (verificadoAntes(ruta, archivo)) {
      log(`ya instalado: ${archivo.name}`)
      return
    }
    if ((await sha256De(ruta)) === archivo.sha256) {
      anotarVerificado(ruta, archivo)
      log(`ya instalado (verificado): ${archivo.name}`)
      return
    }
    log(`${archivo.name} no coincide con el sha256 esperado; se vuelve a descargar`)
  }
  rmSync(`${ruta}.sha256`, { force: true })

  log(`descargando ${archivo.name} (${(archivo.size / 1024 / 1024).toFixed(0)} MB)…`)
  const respuesta = await fetch(`${REPO}/${archivo.name}`)
  if (!respuesta.ok || !respuesta.body) throw new Error(`la descarga de ${archivo.name} falló con HTTP ${respuesta.status}`)

  const temporal = `${ruta}.parcial`
  const hash = createHash("sha256")
  const conHash = new Transform({
    transform(trozo, _codificacion, listo) {
      hash.update(trozo)
      listo(null, trozo)
    },
  })
  try {
    await pipeline(Readable.fromWeb(respuesta.body), conHash, createWriteStream(temporal, { mode: 0o644 }))
    const tamano = statSync(temporal).size
    if (tamano !== archivo.size) throw new Error(`${archivo.name} quedó con ${tamano} bytes (se esperaban ${archivo.size})`)
    const obtenido = hash.digest("hex")
    if (obtenido !== archivo.sha256) throw new Error(`${archivo.name}: sha256 ${obtenido} no es el esperado ${archivo.sha256}`)
    renameSync(temporal, ruta)
    anotarVerificado(ruta, archivo)
  } catch (error) {
    rmSync(temporal, { force: true })
    throw error
  }
  log(`instalado: ${archivo.name}`)
}

async function main() {
  mkdirSync(DESTINO, { recursive: true })
  for (const archivo of FILES) await instalar(archivo)
  log(`listo en ${DESTINO}`)
}

main().catch((error) => {
  console.error(`[lector-manuscrito] ERROR: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
