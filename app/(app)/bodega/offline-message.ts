function isOfflineFailure(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true
  return error instanceof TypeError && /failed to fetch|fetch failed|network|load failed/i.test(error.message)
}

export function isOfflineError(error: unknown): boolean {
  return isOfflineFailure(error)
}

export function offlineFailureMessage(error: unknown, fallback: string): string {
  if (isOfflineFailure(error)) {
    return "Sin conexión: no se pudieron cargar los datos. Revisa la señal e inténtalo de nuevo."
  }
  return error instanceof Error && error.message ? error.message : fallback
}
