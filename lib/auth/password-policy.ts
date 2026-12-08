/**
 * Regla única de la contraseña frente a los espacios del borde (UIUX-80, M23).
 *
 * Antes el inicio de sesión recortaba la contraseña en el cliente y el resto
 * (`authorize`, Mi perfil, la app del mecánico) la usaba tal cual: quien
 * guardaba `"abcd1234 "` en Mi perfil no entraba después por el login
 * principal. Ahora toda clave que se **fija** (registro, restablecimiento, Mi
 * perfil) se guarda normalizada, y toda clave que se **verifica** se compara
 * primero normalizada (`verifyPassword` en `./password-hash`).
 *
 * Este módulo no importa bcrypt a propósito: lo usan formularios de cliente.
 */
export function normalizePassword(value: string): string {
  return value.trim()
}

/**
 * Qué se compara contra el hash guardado, en orden. Primero la normalizada,
 * que es como se guarda toda clave nueva. Después, si difiere, la escrita tal
 * cual: hasta M23 Mi perfil guardaba la clave cruda, y una cuenta que la fijó
 * con un espacio en el borde no puede quedar fuera. Las dos candidatas son
 * cosas que la persona escribió; no se acepta ninguna clave distinta de la que
 * fijó o de su forma normalizada.
 */
export function passwordCandidates(value: string): string[] {
  const normalized = normalizePassword(value)
  return normalized === value ? [value] : [normalized, value]
}
