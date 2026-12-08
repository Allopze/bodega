import bcrypt from "bcryptjs"
import { normalizePassword, passwordCandidates } from "./password-policy"

/** Costo de bcrypt de toda clave que guarda la plataforma. */
export const PASSWORD_HASH_ROUNDS = 12

/** Hash de una clave nueva: siempre normalizada (M23). */
export function hashPassword(value: string): Promise<string> {
  return bcrypt.hash(normalizePassword(value), PASSWORD_HASH_ROUNDS)
}

/**
 * Compara una clave escrita con el hash guardado con la misma regla en el login
 * principal, en la app del mecánico y en Mi perfil (ver `passwordCandidates`).
 * El número de comparaciones depende sólo de lo escrito, no de si la cuenta
 * existe: con el hash de relleno de `authorize` el tiempo no delata cuentas.
 */
export async function verifyPassword(value: string, hashedPassword: string): Promise<boolean> {
  for (const candidate of passwordCandidates(value)) {
    if (await bcrypt.compare(candidate, hashedPassword)) return true
  }
  return false
}
