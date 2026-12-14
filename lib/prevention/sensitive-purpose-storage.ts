/**
 * AR-3: el último «para qué la necesitas» de los datos reservados, por persona, en `sessionStorage`
 * (muere con la pestaña y se borra al cerrar sesión: `clearAllSensitivePurposes` en `use-sign-out`).
 * Solo precarga el campo para no teclearlo en cada carga: NUNCA se envía solo; abrir lo reservado
 * sigue exigiendo que la persona confirme (y queda auditado igual). Almacenamiento bloqueado no lanza.
 */
export const SENSITIVE_PURPOSE_KEY_PREFIX = "chome:sensitive-purpose:"

export function readSensitivePurpose(userId: string): string {
  try {
    return sessionStorage.getItem(`${SENSITIVE_PURPOSE_KEY_PREFIX}${userId}`) ?? ""
  } catch {
    return ""
  }
}

export function writeSensitivePurpose(userId: string, purpose: string): void {
  try {
    sessionStorage.setItem(`${SENSITIVE_PURPOSE_KEY_PREFIX}${userId}`, purpose)
  } catch {
    /* almacenamiento bloqueado: se vuelve a teclear */
  }
}

export function clearAllSensitivePurposes(): void {
  try {
    const stale: string[] = []
    for (let index = 0; index < sessionStorage.length; index++) {
      const key = sessionStorage.key(index)
      if (key !== null && key.startsWith(SENSITIVE_PURPOSE_KEY_PREFIX)) stale.push(key)
    }
    for (const key of stale) sessionStorage.removeItem(key)
  } catch {
    /* almacenamiento bloqueado: no es requisito */
  }
}
