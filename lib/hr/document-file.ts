/** Qué archivos se pueden subir. Sin dependencias: lo usan el teléfono, el escritorio, las acciones y el servicio. */

export const HR_FILE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp"
/** Lado mayor de la foto de un certificado al subirla: se lee la letra chica de una hoja y pesa cerca de 1 MB. */
export const CERTIFICATE_PHOTO_PIXELS = 2400
export const HR_FILE_MAX_BYTES = 10 * 1024 * 1024

/** Por qué no se puede subir este archivo; nulo si se puede. El contenido lo revisa el servicio. */
export function hrFileProblem(file: { name: string; size: number; type: string }): string | null {
  // Un campo de archivo sin elegir viaja como un archivo sin nombre.
  if (!file.name) return "Elige un archivo."
  if (file.size === 0) return "El archivo está vacío. Elige otro."
  // Algunos teléfonos no dicen el tipo: ahí decide el contenido.
  if (file.type && !HR_FILE_ACCEPT.split(",").includes(file.type)) return "Sólo se puede subir un PDF o una foto (JPG, PNG o WEBP)."
  if (file.size > HR_FILE_MAX_BYTES) return "El archivo pesa más de 10 MB. Elige uno más liviano."
  return null
}
