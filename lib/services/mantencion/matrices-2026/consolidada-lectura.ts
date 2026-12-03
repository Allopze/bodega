/**
 * Lectura de los puntos de la planilla hacia la forma de producción (PURO). Lo usa `consolidada-expected.ts`: la condición y el
 * detalle de cada punto, el nivel en hitos, los puntos de camión (E2) y el emparejamiento de remolques batea y carro.
 */
import { readCell, S_LEVEL_DETAIL, type MatrixPautaFeature } from "./specs"
import type { ConsolidadaItem } from "./consolidada-source"
import type { ExpectedItem, ExpectedNivel } from "./consolidada-expected"

const BATEA = "Batea"
const T = true
const F = false
export const APPLIES: Record<ExpectedNivel, boolean[]> = { A: [T, T, T, T], S: [T, T, T, T], B: [F, T, F, T], C: [F, F, F, T] }
const NIVEL_LUBRICACION: Record<string, ExpectedNivel> = { L2: "A", L3: "C" }

/** Planilla «Aplica» de un punto de camión: «Sí» = sin condición; «Solo tracto»; «Solo aljibe / recolector (…)». */
export const ALJIBE_RECOLECTOR = "Solo aljibe / recolector"

/** Mismo texto de detalle que `specs.ts`: detalle de la celda, método de la lubricación y, si el nivel es S, la instrucción. */
function combineDetail(parts: Array<string | null | undefined>): string | null {
  const present = parts.filter((part): part is string => typeof part === "string" && part !== "")
  return present.length > 0 ? present.join(" · ") : null
}

export const signature = (punto: string, applies: boolean[]) => JSON.stringify([punto, applies])

/** Nivel de una fila: A/B/C/S en mantención; L2 y L3 en lubricación; L0 y L1 «no cargada»; cualquier otro, null (error). */
export function nivelDe(row: ConsolidadaItem): ExpectedNivel | "no-cargada" | null {
  if (row.tarea === "Mantención") return row.nivel === "A" || row.nivel === "B" || row.nivel === "C" || row.nivel === "S" ? row.nivel : null
  if (row.tarea !== "Lubricación") return null
  if (row.nivel === "L0" || row.nivel === "L1") return "no-cargada"
  return NIVEL_LUBRICACION[row.nivel] ?? null
}

/** Un punto leído: condición y detalle según la planilla. Lanza si la celda no dice algo que `specs.ts` sepa leer. */
export function leerPunto(row: ConsolidadaItem, nivel: ExpectedNivel, defaults: MatrixPautaFeature[]): { requires: MatrixPautaFeature[]; detail: string | null } {
  const cell = readCell(row.aplica, defaults)
  if (!cell) throw new Error(`«No aplica» en una fila de la planilla («${row.aplica}»): no debería estar en «Ítems de pauta».`)
  const extra = row.tarea === "Lubricación" ? row.metodo || undefined : undefined
  return { requires: cell.requires, detail: combineDetail([cell.detail, extra, nivel === "S" ? S_LEVEL_DETAIL : null]) }
}

export function leerCamion(row: ConsolidadaItem, nivel: ExpectedNivel): { requires: MatrixPautaFeature[]; detail: string | null } {
  if (row.aplica === "Sí") return { requires: [], detail: combineDetail([nivel === "S" ? S_LEVEL_DETAIL : null]) }
  if (row.aplica === "Solo tracto") return { requires: ["tracto"], detail: combineDetail([nivel === "S" ? S_LEVEL_DETAIL : null]) }
  if (row.aplica.startsWith(ALJIBE_RECOLECTOR)) {
    return { requires: ["aljibe", "recolector"], detail: combineDetail([row.aplica, nivel === "S" ? S_LEVEL_DETAIL : null]) }
  }
  throw new Error(`«Aplica» desconocido en Camión / tracto: «${row.aplica}».`)
}

export function itemDe(key: string, row: ConsolidadaItem, nivel: ExpectedNivel, lectura: { requires: MatrixPautaFeature[]; detail: string | null }, condicionLibre: boolean): ExpectedItem {
  return {
    key, name: row.punto, detail: lectura.detail, requires: lectura.requires, applies: [...APPLIES[nivel]], nivel,
    condicionLibre, origen: `${row.pauta}, N.º ${row.n}, fila ${row.fila}`,
  }
}

/**
 * Remolques (batea y carro): la misma regla que `trailerDrafts` en `specs.ts`. Si en una fila batea y carro dicen lo mismo, es un
 * punto (`rem-N`); si dicen distinto, dos (`rem-Nb` y `rem-Nc`); si sólo está uno, `rem-N`.
 */
export function emparejarRemolques(
  filas: Array<{ row: ConsolidadaItem; nivel: ExpectedNivel }>,
  prefijo: string,
  errores: string[],
): Array<{ key: string; item: ExpectedItem }> {
  const porN = new Map<string, { batea?: { row: ConsolidadaItem; nivel: ExpectedNivel }; carro?: { row: ConsolidadaItem; nivel: ExpectedNivel } }>()
  for (const fila of filas) {
    const entrada = porN.get(fila.row.n) ?? {}
    if (fila.row.pauta === BATEA) entrada.batea = fila
    else entrada.carro = fila
    porN.set(fila.row.n, entrada)
  }
  const out: Array<{ key: string; item: ExpectedItem }> = []
  for (const [n, par] of porN) {
    const unica = par.batea ?? par.carro
    if (!unica) continue
    if (par.batea && par.carro) {
      if (par.batea.row.punto !== par.carro.row.punto || par.batea.nivel !== par.carro.nivel) {
        errores.push(`Remolques N.º ${n}: batea y carro no tienen el mismo punto o nivel en la planilla (filas ${par.batea.row.fila} y ${par.carro.row.fila}).`)
        continue
      }
      if (par.batea.row.aplica === par.carro.row.aplica) {
        // Mismo texto: un punto con la unión de las condiciones de batea y carro (como `trailerDrafts`).
        const batea = leerPunto(par.batea.row, par.batea.nivel, ["remolque_batea"])
        const carro = leerPunto(par.carro.row, par.carro.nivel, ["remolque_carro"])
        const requires = [...new Set<MatrixPautaFeature>([...batea.requires, ...carro.requires])]
        out.push({ key: `${prefijo}-${n}`, item: itemDe(`${prefijo}-${n}`, par.batea.row, par.batea.nivel, { requires, detail: batea.detail }, true) })
        continue
      }
      const b = leerPunto(par.batea.row, par.batea.nivel, ["remolque_batea"])
      const c = leerPunto(par.carro.row, par.carro.nivel, ["remolque_carro"])
      out.push({ key: `${prefijo}-${n}b`, item: itemDe(`${prefijo}-${n}b`, par.batea.row, par.batea.nivel, b, true) })
      out.push({ key: `${prefijo}-${n}c`, item: itemDe(`${prefijo}-${n}c`, par.carro.row, par.carro.nivel, c, true) })
      continue
    }
    const defaults: MatrixPautaFeature[] = par.batea ? ["remolque_batea"] : ["remolque_carro"]
    const { row, nivel } = unica
    out.push({ key: `${prefijo}-${n}`, item: itemDe(`${prefijo}-${n}`, row, nivel, leerPunto(row, nivel, defaults), true) })
  }
  return out
}

