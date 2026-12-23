import { resolve } from "node:path"

/**
 * Carpeta de trabajo del servicio de Peajes: perfiles de navegador, descargas y evidencia.
 *
 * Guarda cookies de los portales, así que en producción es un volumen propio del servicio
 * (`PEAJES_DATA_DIR`) y no entra en los respaldos. En desarrollo cae en `.tmp/`, que git ignora.
 */
export const DIR_DATA = resolve(process.env.PEAJES_DATA_DIR?.trim() || ".tmp/peajes")

/** Scripts Python de los resolvers; en la imagen del servicio se copian junto al worker. */
export const DIR_CAPTCHA = resolve(process.env.CAPTCHA_DIR?.trim() || "lib/fleet/tolls/portales/captcha")

/** Lo que un lector necesita saber de la cuenta. Usuario y clave viajan aparte. */
export interface CuentaConfig {
  id: string
  concesionaria: string
  nombre: string
}
