/**
 * Clasificación de errores de la base en el consumo de repuestos (ADR 0001, NP-7).
 *
 * Un error de negocio (`Stock insuficiente…`, `PartsValidationError`) se le dice al
 * usuario tal cual. Un error del driver llega envuelto en un `DrizzleQueryError`
 * cuyo `.message` es `"Failed query: <SQL>\nparams: <valores>"`: no se muestra, se
 * registra y se devuelve un texto genérico. El SQLSTATE queda en `.cause`, así que
 * se busca en toda la cadena (igual que `isUniqueViolation` en `lib/action-error.ts`).
 */

/** SQLSTATE 40P01: `deadlock_detected`. Postgres aborta a una de las dos transacciones; reintentar es seguro. */
export const DEADLOCK_SQLSTATE = "40P01"

/** SQLSTATE de cinco caracteres del error de la base, si lo hay. */
export function sqlStateOf(error: unknown): string | null {
  let current: unknown = error
  for (let depth = 0; current && depth < 5; depth++) {
    const code = (current as { code?: unknown }).code
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code
    current = (current as { cause?: unknown }).cause
  }
  return null
}

/** Error que vino de la base (driver o Drizzle), no un error de negocio. */
export function isDatabaseError(error: unknown): boolean {
  if (sqlStateOf(error) !== null) return true
  return error instanceof Error && error.message.startsWith("Failed query:")
}

export function isDeadlockError(error: unknown): boolean {
  return sqlStateOf(error) === DEADLOCK_SQLSTATE
}
