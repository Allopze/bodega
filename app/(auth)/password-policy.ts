/**
 * Regla única de la contraseña frente a los espacios del borde (UIUX-80).
 *
 * Antes el inicio de sesión recortaba la contraseña y el registro y el
 * restablecimiento la guardaban tal cual: quien la escribía con un espacio
 * final —o con un gestor de contraseñas que lo añade— quedaba con una cuenta
 * que sólo entraba en el auto-login del registro y fallaba al día siguiente.
 * Los tres puntos pasan por aquí, de modo que lo que se guarda es exactamente
 * lo que después se compara.
 */
export function normalizePassword(value: string): string {
  return value.trim()
}
