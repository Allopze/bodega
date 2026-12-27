/** Qué archivo sirve como certificado. Sin dependencias: lo usan el teléfono, el escritorio y las acciones. */

export const CERTIFICATE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp"
/** Lado mayor de la foto al subirla: se lee la letra chica de una hoja y pesa cerca de 1 MB. */
export const CERTIFICATE_PHOTO_PIXELS = 2400
const CERTIFICATE_MAX_BYTES = 10 * 1024 * 1024

/** Por qué no se puede subir este archivo; nulo si se puede. */
export function certificateProblem(file: { size: number; type: string }): string | null {
  if (file.size === 0) return "El archivo está vacío. Elige otro."
  if (!CERTIFICATE_ACCEPT.split(",").includes(file.type)) return "Sólo se puede subir un PDF o una foto (JPG, PNG o WEBP)."
  if (file.size > CERTIFICATE_MAX_BYTES) return "El archivo pesa más de 10 MB. Elige uno más liviano."
  return null
}
