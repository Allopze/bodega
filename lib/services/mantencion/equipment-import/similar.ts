/** Parecido entre nombres de marca: sugerencia ante un probable error de escritura. */

import { nameKey } from "@/lib/mantencion/normalize"

/** Distancia de edición (Levenshtein) entre dos claves cortas. */
function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = current
    }
  }
  return row[b.length]!
}

/**
 * La existente que probablemente quiso escribir: una contiene a la otra como
 * palabra inicial («Mercedes Benz» ~ «Mercedes», «Ford» ~ «Ford Cargo») o están
 * a 1–2 letras («Sinotruck» ~ «Sinotruk»). `null` si no hay una sola candidata clara.
 */
export function similarName(typed: string, existing: readonly string[]): string | null {
  const key = nameKey(typed).replace(/[^a-z0-9 ]/g, "")
  const hits = existing.filter((name) => {
    const other = nameKey(name).replace(/[^a-z0-9 ]/g, "")
    if (!other || other === key) return false
    if (other.startsWith(`${key} `) || key.startsWith(`${other} `)) return true
    return Math.min(key.length, other.length) >= 4 && editDistance(key, other) <= (Math.max(key.length, other.length) >= 8 ? 2 : 1)
  })
  return hits.length === 1 ? hits[0]! : null
}
