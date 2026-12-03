/**
 * Diferencias entre la planilla consolidada y las versiones PUBLICADAS de las 10 pautas. PURO: recibe los snapshots y devuelve la
 * lista de lo que la carga debe cambiar y de lo que NO puede explicar. Nada se aproxima: el emparejamiento es por la clave de
 * producción (prefijo + N.º en matriz como texto).
 *
 * Lo esperado (aprobado el 2026-12-03, `PLAN_ACTUALIZACION_PAUTAS.md`) son dos listas cerradas:
 * - E1: desactivar `cam-15.3` y `cam-15.6` en las tres pautas con puntos de camión (horas, km y pluma).
 * - E2: en esas mismas pautas, la condición de `cam-6.5`, `cam-15.1`, `cam-15.2`, `cam-15.4` y `cam-15.5` pasa de
 *   [ampliroll, pluma, aljibe, recolector] a [aljibe, recolector], con el texto de «Aplica» como detalle. Sólo se clasifica como
 *   E2 un punto que todavía tiene ese estado anterior: una vez aplicado, no vuelve a aparecer.
 * Todo lo demás (texto, nivel, condición, detalle, puntos que faltan o sobran, notas de marca, unidad, hitos, borrador sin publicar)
 * es `noEsperadas`, con su caso. La carga no escribe si hay alguna.
 *
 * Remolques (rem/rlub): se compara existencia, texto, detalle y nivel; no la condición, que en producción mezcla batea y carro.
 * Lubricación L0 y L1 no entra en la comparación: sale en `noCargadas` (decisión N4).
 */
import type { MantScheduleSnapshot } from "@/lib/mantencion/types"
import { PAUTA_NAMES, S_LEVEL_DETAIL } from "./specs"
import { buildExpected, type ExpectedItem, type NoCargada } from "./consolidada-expected"
import type { ConsolidadaSource } from "./consolidada-source"

/** E1: puntos de camión que la planilla quita, en las pautas que los llevan. */
export const E1_DESACTIVAR: readonly string[] = ["cam-15.3", "cam-15.6"]
export const E1_E2_PAUTAS: readonly string[] = [PAUTA_NAMES.camionesHoras, PAUTA_NAMES.camionesKm, PAUTA_NAMES.pluma]
/** E2: puntos de camión cuya condición pasa a «Solo aljibe / recolector». */
export const E2_CONDICION: readonly string[] = ["cam-6.5", "cam-15.1", "cam-15.2", "cam-15.4", "cam-15.5"]
/** Condición anterior de los puntos E2 (antes de la planilla): ampliroll, pluma, aljibe o recolector, sin detalle. */
export const E2_CONDICION_ANTERIOR: readonly string[] = ["ampliroll", "pluma", "aljibe", "recolector"]

export type TipoNoEsperada =
  | "pauta" | "unidad" | "hitos" | "borrador" | "lectura" | "caracteristica" | "reversion" | "faltante" | "sobrante" | "texto" | "nivel" | "condicion" | "detalle" | "marca"

export interface NoEsperada {
  pauta: string
  /** Clave del punto, o null si la diferencia es de la pauta entera. */
  itemKey: string | null
  tipo: TipoNoEsperada
  /** Qué fila y por qué, en español: es lo que muestra el aborto. */
  caso: string
}

/** Estado de un punto en una u otra fuente: lo que la carga cambia. */
export interface EstadoPunto {
  requires: string[]
  detail: string | null
}

export interface CambioCondicion {
  pauta: string
  itemKey: string
  name: string
  antes: EstadoPunto
  despues: EstadoPunto
}

export interface DesactivarPunto {
  pauta: string
  itemKey: string
  name: string
}

export interface ConsolidadaDiff {
  desactivar: DesactivarPunto[]
  condicion: CambioCondicion[]
  noEsperadas: NoEsperada[]
  noCargadas: NoCargada[]
  /** Puntos comparados sin ninguna diferencia. */
  sinCambio: number
  pautas: Array<{ pauta: string; desactivar: number; condicion: number; noEsperadas: number; sinCambio: number }>
}

export interface DiffInput {
  source: ConsolidadaSource
  /** Snapshot PUBLICADO de cada pauta de producción, por nombre (null = la pauta no existe). */
  published: ReadonlyMap<string, MantScheduleSnapshot | null>
  /** Nombre de cada marca del catálogo, por id. Sirve para comparar las notas. */
  brandNames: ReadonlyMap<string, string>
  /** Pautas con cambios sin publicar en el borrador: no se escribe sobre ellas. */
  borrador?: ReadonlySet<string>
}

interface PuntoPublicado {
  key: string
  name: string
  applies: boolean[]
  detail: string | null
  requires: string[]
}

const same = (a: readonly unknown[], b: readonly unknown[]) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Nivel de un punto publicado: A con los cuatro hitos (S si el detalle lleva la instrucción de nivel S), B con el 2.º y 4.º, C con
 * el 4.º. Lo que no calza con ninguno es «?», y así no coincide con ningún nivel de la planilla.
 */
function nivelDe(applies: readonly boolean[], detail: string | null): string {
  if (same(applies, [true, true, true, true])) return (detail ?? "").includes(S_LEVEL_DETAIL) ? "S" : "A"
  if (same(applies, [false, true, false, true])) return "B"
  if (same(applies, [false, false, false, true])) return "C"
  return "?"
}

function puntosDe(snapshot: MantScheduleSnapshot): Map<string, PuntoPublicado> {
  const out = new Map<string, PuntoPublicado>()
  for (const group of snapshot.groups) {
    for (const item of group.items) {
      out.set(item.key, {
        key: item.key, name: item.name, applies: [...item.applies], detail: item.detail ?? null, requires: [...(item.requires ?? [])],
      })
    }
  }
  return out
}

/** Notas de marca como texto comparable: punto, marca, valor y nota. */
function marcasPublicadas(snapshot: MantScheduleSnapshot, brandNames: ReadonlyMap<string, string>): string[] {
  return snapshot.brandRules
    .filter((rule) => !E1_DESACTIVAR.includes(rule.itemKey))
    .map((rule) => `${rule.itemKey}|${brandNames.get(rule.brandId) ?? rule.brandId}|${rule.value}|${rule.note ?? ""}`)
    .sort()
}

/**
 * Compara la planilla con lo publicado. Devuelve lo que la carga cambia (E1 y E2) y todo lo que no puede explicar. Sin
 * `noEsperadas`, la base ya tiene la planilla (salvo E1 y E2 pendientes).
 */
export function diffConsolidada(input: DiffInput): ConsolidadaDiff {
  const expected = buildExpected(input.source)
  const desactivar: DesactivarPunto[] = []
  const condicion: CambioCondicion[] = []
  const noEsperadas: NoEsperada[] = expected.errores.map((error) => ({ pauta: "—", itemKey: null, tipo: "lectura" as const, caso: error }))
  const resumen: ConsolidadaDiff["pautas"] = []
  let sinCambio = 0

  for (const [nombre, exp] of expected.pautas) {
    const pautaNoEsperadas = noEsperadas.length
    let pautaDesactivar = 0
    let pautaCondicion = 0
    let pautaSinCambio = 0
    const snapshot = input.published.get(nombre) ?? null
    const noEsperada = (itemKey: string | null, tipo: TipoNoEsperada, caso: string) => noEsperadas.push({ pauta: nombre, itemKey, tipo, caso })

    if (!snapshot) {
      noEsperada(null, "pauta", `no existe la pauta «${nombre}» publicada: no se puede comparar`)
    } else {
      if (input.borrador?.has(nombre)) noEsperada(null, "borrador", "el borrador tiene cambios sin publicar: no se escribe sobre una pauta así")
      if (snapshot.unit !== exp.unidad) noEsperada(null, "unidad", `unidad ${snapshot.unit} (la planilla dice ${exp.unidad})`)
      if (snapshot.intervals.join(",") !== exp.intervalos.join(",")) {
        noEsperada(null, "hitos", `hitos ${snapshot.intervals.join(", ")} (la planilla dice ${exp.intervalos.join(", ")})`)
      }
      const publicados = puntosDe(snapshot)
      for (const [key, punto] of publicados) {
        const esperado = exp.items.get(key)
        if (!esperado) {
          if (E1_E2_PAUTAS.includes(nombre) && E1_DESACTIVAR.includes(key)) {
            desactivar.push({ pauta: nombre, itemKey: key, name: punto.name })
            pautaDesactivar += 1
          } else {
            noEsperada(key, "sobrante", `el punto ${key} «${punto.name}» está publicado y la planilla no lo tiene`)
          }
          continue
        }
        const diferencias = comparar(nombre, key, punto, esperado, noEsperada)
        if (diferencias.cambio) {
          condicion.push({ pauta: nombre, itemKey: key, name: punto.name, antes: diferencias.antes, despues: diferencias.despues })
          pautaCondicion += 1
        } else if (!diferencias.diferente) {
          pautaSinCambio += 1
        }
      }
      for (const [key, esperado] of exp.items) {
        if (!publicados.has(key)) noEsperada(key, "faltante", `falta el punto ${key} «${esperado.name}» (${esperado.origen})`)
      }
      if (E1_E2_PAUTAS.includes(nombre)) compararMarcas(nombre, exp.marcas, marcasPublicadas(snapshot, input.brandNames), noEsperada)
    }
    sinCambio += pautaSinCambio
    resumen.push({
      pauta: nombre, desactivar: pautaDesactivar, condicion: pautaCondicion,
      noEsperadas: noEsperadas.length - pautaNoEsperadas, sinCambio: pautaSinCambio,
    })
  }

  return {
    desactivar,
    condicion,
    noEsperadas: noEsperadas.sort((a, b) => `${a.pauta}|${a.itemKey ?? ""}`.localeCompare(`${b.pauta}|${b.itemKey ?? ""}`, "es")),
    noCargadas: expected.noCargadas,
    sinCambio,
    pautas: resumen,
  }
}

/** Un punto que está en las dos fuentes: texto, nivel, condición y detalle. Devuelve si cambia (E2) o si es diferente. */
function comparar(
  pauta: string,
  key: string,
  punto: PuntoPublicado,
  esperado: ExpectedItem,
  noEsperada: (itemKey: string | null, tipo: TipoNoEsperada, caso: string) => void,
): { cambio: boolean; diferente: boolean; antes: EstadoPunto; despues: EstadoPunto } {
  const antes: EstadoPunto = { requires: punto.requires, detail: punto.detail }
  const despues: EstadoPunto = { requires: [...esperado.requires], detail: esperado.detail }
  let diferente = false
  if (punto.name !== esperado.name) {
    noEsperada(key, "texto", `texto distinto: publicado «${punto.name}», planilla «${esperado.name}» (${esperado.origen})`)
    diferente = true
  }
  const nivelPublicado = nivelDe(punto.applies, punto.detail)
  if (nivelPublicado !== esperado.nivel || !same(punto.applies, esperado.applies)) {
    noEsperada(key, "nivel", `nivel distinto: publicado ${nivelPublicado}, planilla ${esperado.nivel} (${esperado.origen})`)
    diferente = true
  }
  const condicionDistinta = !esperado.condicionLibre && !same(punto.requires, esperado.requires)
  const detalleDistinto = punto.detail !== esperado.detail
  if (!condicionDistinta && !detalleDistinto) return { cambio: false, diferente, antes, despues }

  const esE2 = E2_CONDICION.includes(key) && E1_E2_PAUTAS.includes(pauta) && same(punto.requires, E2_CONDICION_ANTERIOR) && punto.detail === null
  if (esE2 && !esperado.condicionLibre && same(esperado.requires, ["aljibe", "recolector"]) && esperado.detail !== null) {
    return { cambio: true, diferente, antes, despues }
  }
  if (condicionDistinta) {
    noEsperada(key, "condicion", `condición distinta: publicada [${punto.requires.join(", ") || "siempre"}], planilla [${esperado.requires.join(", ") || "siempre"}]`)
  }
  if (detalleDistinto) {
    noEsperada(key, "detalle", `detalle distinto: publicado «${punto.detail ?? "sin detalle"}», planilla «${esperado.detail ?? "sin detalle"}»`)
  }
  return { cambio: false, diferente: true, antes, despues }
}

/** Notas de marca de camión: lo esperado contra lo publicado, como conjuntos. Cualquier diferencia es una `noEsperada`. */
function compararMarcas(
  pauta: string,
  marcas: ReadonlyArray<{ itemKey: string; marca: string; nota: string }>,
  publicadas: string[],
  noEsperada: (itemKey: string | null, tipo: TipoNoEsperada, caso: string) => void,
) {
  const esperadas = marcas.map((marca) => `${marca.itemKey}|${marca.marca}|A|${marca.nota}`).sort()
  const restar = (a: string[], b: string[]) => {
    const resto = [...b]
    return a.filter((item) => {
      const at = resto.indexOf(item)
      if (at < 0) return true
      resto.splice(at, 1)
      return false
    })
  }
  for (const falta of restar(esperadas, publicadas)) {
    const [itemKey] = falta.split("|")
    noEsperada(itemKey ?? null, "marca", `nota de marca que falta en producción: ${falta.replace(/\|/g, " · ")}`)
  }
  for (const sobra of restar(publicadas, esperadas)) {
    const [itemKey] = sobra.split("|")
    noEsperada(itemKey ?? null, "marca", `nota de marca publicada que la planilla no tiene: ${sobra.replace(/\|/g, " · ")} (${pauta})`)
  }
}
