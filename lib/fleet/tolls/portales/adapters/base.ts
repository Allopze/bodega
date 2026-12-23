import type { BrowserContext, Page } from "patchright"
import type { CuentaConfig } from "../config"
import type { Transito } from "../dominio/modelos"

/**
 * Tránsito devuelto por un adapter antes de completar `concesionaria` y `cuentaId`.
 */
export type TransitoAdapter = Omit<Transito, "concesionaria" | "cuentaId">

export interface ContextoScraping {
  /** Registra evidencia de la consulta autenticada, incluso si termina parcial. */
  registrarFuente?: (fuente: import("../dominio/cobertura").FuentePeaje, filas: TransitoAdapter[]) => void
  registrarControl?: (control: import("../dominio/cobertura").ControlCobertura) => void
  readonly cuenta: CuentaConfig
  /** Página de Playwright lista para navegar (disponible cuando `usaNavegador = true`). */
  readonly page: Page
  readonly browserContext: BrowserContext
  /** Carpeta temporal para descargas de esta cuenta. */
  readonly dirDescargas: string
  /**
   * Estado privado de esta cuenta durante la ejecución (ej. token de API obtenido en `login`
   * y usado en `obtenerTransitos`). Se descarta al terminar la cuenta.
   */
  readonly sesion: Record<string, unknown>
  /** Deja un paso de la consulta en el registro del servicio. */
  log(mensaje: string): void
  /**
   * Algo falló o es sospechoso, pero no impide terminar la cuenta (un anexo que no bajó, una
   * suma que no calza). Con avisos la consulta queda incompleta y no reemplaza a una aceptada.
   */
  advertir(mensaje: string): void
  /** Lee del buzón configurado el código que el portal envió por correo; ausente si no hay buzón. */
  leerCodigoCorreo?(desde: Date): Promise<string | null>
  /** Guarda captura y HTML en la carpeta del servicio, para diagnóstico. */
  guardarEvidencia(etiqueta: string): Promise<string | null>
}

export interface AdapterConcesionaria {
  /** Clave del portal, en snake_case. */
  readonly clave: string
  /** Nombre legible de la concesionaria o portal unificado. */
  readonly nombre: string
  readonly urlLogin: string

  /** Inicia sesión en la oficina virtual con el RUT/usuario y clave de la empresa. */
  login(ctx: ContextoScraping, usuario: string, clave: string): Promise<void>

  /**
   * Obtiene los tránsitos del rango `[desde, hasta]` (fechas `AAAA-MM-DD`, inclusive).
   * Debe preferir la descarga oficial de Excel/CSV del portal si existe, o extraer la tabla HTML.
   */
  obtenerTransitos(ctx: ContextoScraping, desde: string, hasta: string): Promise<TransitoAdapter[]>
}
