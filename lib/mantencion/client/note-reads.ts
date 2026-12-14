import { getMeta, setMeta } from "./meta"

/**
 * Qué notas de pedido cerradas con una línea rechazada ya leyó el mecánico («Entendido» en «Mis notas»). Se guarda en el
 * teléfono, en el almacén `meta`: es sólo para que la nota deje de pedir lectura, no un dato de negocio. Las claves son las de
 * `noteReadKey` (nota y última modificación) y se podan a las que el catálogo todavía trae, para que la lista no crezca.
 */

export async function loadReadNotes(): Promise<Set<string>> {
  try { return new Set((await getMeta("readNotes")) ?? []) } catch { return new Set() }
}

/** Guarda lo leído; `alive` son las claves de las notas que el catálogo aún trae (las demás se olvidan). */
export async function saveReadNotes(read: ReadonlySet<string>, alive: Iterable<string>): Promise<void> {
  const keep = new Set(alive)
  try { await setMeta("readNotes", [...read].filter((key) => keep.has(key))) } catch { /* sin almacenamiento: la nota vuelve a pedir lectura */ }
}
