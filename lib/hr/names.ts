/** Comparar nombres de una ficha y de una cuenta que nadie vinculó. */

export const nameTokens = (name: string): ReadonlySet<string> => new Set(
  name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().split(/[^a-z]+/).filter((token) => token.length > 2),
)

/** «Luis Campos» y «Luis Alberto Campos Pérez» pueden ser la misma persona: el nombre corto cabe entero en el largo. */
export function mayBeSamePerson(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const [short, long] = a.size <= b.size ? [a, b] : [b, a]
  return short.size >= 2 && [...short].every((token) => long.has(token))
}
