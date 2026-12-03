/**
 * Planilla de prueba y publicación de referencia, PURAS (sin base de datos). La planilla sale de las matrices generadas
 * (`data.generated.ts`) con las reglas de la planilla real: E2 en el texto de «Aplica» y sin los puntos 15.3 y 15.6. La publicación
 * de referencia es lo que carga `applyMatrices` (las especificaciones), que es lo que tiene producción en la versión 1.
 */
import * as G from "@/lib/services/mantencion/matrices-2026/data.generated"
import { MATRIX_PAUTAS } from "@/lib/services/mantencion/matrices-2026/specs"
import { MARCA_DE_COLUMNA } from "@/lib/services/mantencion/matrices-2026/consolidada-expected"
import {
  CONSOLIDADA_ENCABEZADOS, type ConsolidadaItem, type ConsolidadaNota, type ConsolidadaResumenFila, type ConsolidadaSource,
} from "@/lib/services/mantencion/matrices-2026/consolidada-source"
import type { MantScheduleSnapshot } from "@/lib/mantencion/types"
import { nameKey } from "@/lib/mantencion/normalize"

/** Id de una marca del catálogo de prueba (el mismo que usa la base). */
export const marcaId = (name: string) => `b-${nameKey(name).replace(/\s+/g, "-")}`

/** Filas de la matriz de camiones: «Aplica a» → texto de la planilla. Los 15.3 y 15.6 no están en la planilla (E1). */
const APLICA_CAMION: Record<string, string> = {
  Todos: "Sí",
  Tracto: "Solo tracto",
  "Equipo montado": "Solo aljibe / recolector (ampliroll y pluma: en su propia pauta)",
}
const PUNTOS_QUITADOS = ["15.3", "15.6"]
const FRECUENCIA_KM = ["Camión / tracto", "Ampliroll", "Batea", "Carro de arrastre"]
const APLICA_E2 = ["6.5", "15.1", "15.2", "15.4", "15.5"]

/**
 * Planilla de prueba, con la forma y los textos de la planilla real: 12 pautas, sus ítems, las cifras de «Resumen» recalculadas desde
 * las filas, una flota mínima (un grupo por pauta) y la especificación por marca. Pasa `validateConsolidada`.
 */
export function planillaDesdeMatrices(): ConsolidadaSource {
  const items: ConsolidadaItem[] = []
  const add = (pauta: string, tarea: string, nivel: string, sistema: string, punto: string, aplica: string, n: string, matriz: string, metodo = "") => {
    items.push({
      fila: items.length + 2, pauta, tarea, nivel, sistema, punto, accion: "", aplica, frecH: "", frecKm: "", lubricante: "", metodo, n, matriz,
    })
  }
  const CAM = "Camiones"
  const REM = "Ampliroll, bateas y carros"
  const GRU = "Grúas rodantes"
  const MAQ = "Maquinaria CAT y tractores"
  const columna = (sheet: { columns: readonly string[] }, nombre: string) => {
    const index = sheet.columns.indexOf(nombre)
    if (index < 0) throw new Error(`Falta la columna «${nombre}» en la matriz generada`)
    return index
  }

  for (const row of G.CAMIONES.rows) {
    if (PUNTOS_QUITADOS.includes(row.n)) continue
    const texto = APLICA_CAMION[row.values[0] ?? ""]
    if (!texto) throw new Error(`«Aplica a» desconocido en la matriz de camiones: ${row.values[0]}`)
    if ((row.values[0] === "Equipo montado") !== APLICA_E2.includes(row.n)) throw new Error(`Punto ${row.n} con «Equipo montado» fuera de E2`)
    add("Camión / tracto", "Mantención", row.level, row.system, row.point, texto, row.n, CAM)
  }
  for (const row of G.REMOLQUES.rows) {
    const amp = row.values[columna(G.REMOLQUES, "AMPLIROLL")] ?? "No aplica"
    const bat = row.values[columna(G.REMOLQUES, "BATEA")] ?? "No aplica"
    const car = row.values[columna(G.REMOLQUES, "CARRO")] ?? "No aplica"
    if (amp !== "No aplica") add("Ampliroll", "Mantención", row.level, row.system, row.point, amp, row.n, REM)
    if (bat !== "No aplica") add("Batea", "Mantención", row.level, row.system, row.point, bat, row.n, REM)
    if (car !== "No aplica") add("Carro de arrastre", "Mantención", row.level, row.system, row.point, car, row.n, REM)
  }
  for (const row of G.LUBRICACION_REMOLQUES.rows) {
    const amp = row.values[columna(G.LUBRICACION_REMOLQUES, "AMPLIROLL")] ?? "No aplica"
    const bat = row.values[columna(G.LUBRICACION_REMOLQUES, "BATEA")] ?? "No aplica"
    const car = row.values[columna(G.LUBRICACION_REMOLQUES, "CARRO")] ?? "No aplica"
    if (amp !== "No aplica") add("Ampliroll", "Lubricación", row.level, row.group, row.point, amp, row.n, REM, row.method)
    if (bat !== "No aplica") add("Batea", "Lubricación", row.level, row.group, row.point, bat, row.n, REM, row.method)
    if (car !== "No aplica") add("Carro de arrastre", "Lubricación", row.level, row.group, row.point, car, row.n, REM, row.method)
  }
  for (const row of G.GRUAS.rows) {
    const horquilla = row.values[columna(G.GRUAS, "GRÚA HORQUILLA")] ?? "No aplica"
    const pluma = row.values[columna(G.GRUAS, "GRÚA PLUMA")] ?? "No aplica"
    if (horquilla !== "No aplica") add("Grúa horquilla", "Mantención", row.level, row.system, row.point, horquilla, row.n, GRU)
    if (pluma !== "No aplica") add("Grúa pluma", "Mantención", row.level, row.system, row.point, pluma, row.n, GRU)
  }
  for (const row of G.LUBRICACION_GRUAS.rows) {
    const horquilla = row.values[columna(G.LUBRICACION_GRUAS, "GRÚA HORQUILLA")] ?? "No aplica"
    const pluma = row.values[columna(G.LUBRICACION_GRUAS, "GRÚA PLUMA")] ?? "No aplica"
    if (horquilla !== "No aplica") add("Grúa horquilla", "Lubricación", row.level, row.group, row.point, horquilla, row.n, GRU, row.method)
    if (pluma !== "No aplica") add("Grúa pluma", "Lubricación", row.level, row.group, row.point, pluma, row.n, GRU, row.method)
  }
  const maquinaria: Array<[string, string]> = [
    ["CARGADOR", "Cargador frontal"], ["EXCAVADORA", "Excavadora"], ["BULLDOZER", "Bulldozer"], ["RETROEXCAVADORA", "Retroexcavadora"],
    ["MINICARGADOR", "Minicargador"], ["TRACTOR", "Tractor agrícola"],
  ]
  for (const [columnName, pauta] of maquinaria) {
    for (const row of G.MAQUINARIA.rows) {
      const celda = row.values[columna(G.MAQUINARIA, columnName)] ?? "No aplica"
      if (celda !== "No aplica") add(pauta, "Mantención", row.level, row.system, row.point, celda, row.n, MAQ)
    }
    for (const row of G.LUBRICACION_MAQUINARIA.rows) {
      const celda = row.values[columna(G.LUBRICACION_MAQUINARIA, columnName)] ?? "No aplica"
      if (celda !== "No aplica") add(pauta, "Lubricación", row.level, row.group, row.point, celda, row.n, MAQ, row.method)
    }
  }

  const pautas = [...new Map(items.map((item) => [item.pauta, item.matriz])).entries()]
  const resumen: ConsolidadaResumenFila[] = pautas.map(([pauta, matriz]) => {
    const delPauta = items.filter((item) => item.pauta === pauta)
    const cuenta = (filtro: (item: ConsolidadaItem) => boolean) => delPauta.filter(filtro).length
    const niveles = { A: 0, B: 0, C: 0, S: 0, L0: 0, L1: 0, L2: 0, L3: 0 } as ConsolidadaResumenFila["niveles"]
    for (const item of delPauta) niveles[item.nivel as keyof typeof niveles] += 1
    const mantencion = cuenta((item) => item.tarea === "Mantención")
    const lubricacion = cuenta((item) => item.tarea === "Lubricación")
    return {
      pauta, frecuencia: FRECUENCIA_KM.includes(pauta) ? "300 h / 40.000 km" : "300 h",
      equipos: 1, mantencion, lubricacion, total: mantencion + lubricacion, niveles, matriz,
    }
  })
  const sumaNiveles = Object.fromEntries(Object.keys(resumen[0]!.niveles).map((nivel) => [nivel, resumen.reduce((total, fila) => total + fila.niveles[nivel as keyof typeof fila.niveles], 0)])) as ConsolidadaResumenFila["niveles"]
  const notas: ConsolidadaNota[] = []
  const marcas = G.CAMIONES.columns.slice(1)
  G.CAMIONES.rows.forEach((row, index) => {
    marcas.forEach((marca, column) => {
      const nota = row.values[column + 1] ?? ""
      if (nota && nota !== "Estándar") notas.push({ fila: index + 2, n: row.n, marca, nota })
    })
  })
  return {
    sha256: "ab".repeat(32),
    encabezados: {
      resumen: [...CONSOLIDADA_ENCABEZADOS.resumen], advertencias: [...CONSOLIDADA_ENCABEZADOS.advertencias], items: [...CONSOLIDADA_ENCABEZADOS.items],
      flota: [...CONSOLIDADA_ENCABEZADOS.flota], especificacion: [...CONSOLIDADA_ENCABEZADOS.especificacion],
    },
    lectura: [],
    resumen,
    totalResumen: {
      equipos: resumen.length, mantencion: resumen.reduce((t, f) => t + f.mantencion, 0), lubricacion: resumen.reduce((t, f) => t + f.lubricacion, 0),
      total: resumen.reduce((t, f) => t + f.total, 0), niveles: sumaNiveles,
    },
    cabecera: { pautas: resumen.length, items: items.length, equiposAsignados: resumen.length },
    items,
    flota: resumen.map((fila) => ({ pauta: fila.pauta, unidad: "HORAS", equipos: 1 })),
    especificacion: notas,
    especificacionFilas: G.CAMIONES.rows.length,
  }
}


/** Publicación de referencia: las 10 pautas como `applyMatrices` las deja en la versión 1, por nombre de pauta. */
export function publicadasDesdeSpecs(): { publicadas: Map<string, MantScheduleSnapshot | null>; brandNames: Map<string, string> } {
  const brandNames = new Map(Object.values(MARCA_DE_COLUMNA).map((name) => [marcaId(name), name]))
  const publicadas = new Map<string, MantScheduleSnapshot | null>()
  for (const spec of MATRIX_PAUTAS) {
    publicadas.set(spec.name, {
      id: `sch-${nameKey(spec.name)}`,
      name: spec.name,
      unit: spec.unit,
      version: 1,
      intervals: [...spec.intervals],
      cyclic: true,
      groups: spec.groups.map((group) => ({
        name: group.name,
        items: group.items.map((item) => ({
          key: item.key,
          name: item.name,
          applies: [...item.applies],
          ...(item.detail ? { detail: item.detail } : {}),
          ...(item.requires.length ? { requires: [...item.requires] } : {}),
        })),
      })),
      brandRules: spec.brandNotes.map((note) => ({
        itemKey: note.itemKey,
        brandId: marcaId(note.brand),
        value: "A",
        ...(note.note ? { note: note.note } : {}),
      })),
    })
  }
  return { publicadas, brandNames }
}
