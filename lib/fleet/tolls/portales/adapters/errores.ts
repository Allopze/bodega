/** El portal pidió algo que el servicio no pudo resolver solo (CAPTCHA, código por correo). */
export class IngresoPendienteError extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = "IngresoPendienteError"
  }
}

/** El portal o Google rechazan la conexión de este equipo: repetir el ingreso de inmediato no sirve. */
export class ErrorEgresoBloqueado extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = "ErrorEgresoBloqueado"
  }
}

/** Cierre común de los errores por una cuenta mal escrita. Nunca se repite el dato guardado. */
export const CORREGIR_CUENTA = "Corrígelo en Administración › Portales de peajes."
