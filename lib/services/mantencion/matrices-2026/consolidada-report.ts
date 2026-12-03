/**
 * Informe de la actualización a la planilla consolidada (tipos y formateador en español). PURO.
 *
 * `estado` dice en una palabra qué pasó: `invalida` (la planilla no pasó la validación: no se leyó producción), `bloqueada` (hay
 * diferencias no esperadas: no se escribió nada), `pendiente` (la simulación encontró cambios esperados), `aplicada` (se escribieron),
 * `al_dia` (no hay nada que cambiar), `revertida` y `nada_que_revertir`.
 */
import type { CambioCondicion, DesactivarPunto, NoEsperada } from "./consolidada-diff"

export type ConsolidadaModo = "simulacion" | "aplicacion" | "revertir_simulacion" | "revertir"

export type ConsolidadaEstado =
  | "invalida" | "bloqueada" | "pendiente" | "aplicada" | "al_dia" | "revertida" | "nada_que_revertir"

export interface ConsolidadaPautaInforme {
  pauta: string
  desactivar: number
  condicion: number
  noEsperadas: number
  sinCambio: number
  /** Versión publicada por la carga (null si no se publicó). */
  versionNueva: number | null
}

export interface ConsolidadaCaracteristicaInforme {
  codigo: string
  agregar: string[]
  antes: string[]
  despues: string[]
}

export interface ConsolidadaInforme {
  modo: ConsolidadaModo
  estado: ConsolidadaEstado
  actor: string
  sha256: string
  /** Problemas de la planilla (validación o lectura). Si hay, no se consultó producción. */
  errores: string[]
  /** Diferencias que la planilla no explica. Si hay, no se escribe nada. */
  noEsperadas: NoEsperada[]
  desactivar: DesactivarPunto[]
  condicion: CambioCondicion[]
  caracteristicas: ConsolidadaCaracteristicaInforme[]
  pautas: ConsolidadaPautaInforme[]
  /** Lubricación L0 y L1: no se cargan por decisión (N4). */
  noCargadas: { total: number; porPauta: Array<{ pauta: string; nivel: string; cantidad: number }> }
  sinCambio: number
  /** Puntos que la reversión reactiva o restaura (sólo en `revertir`). */
  restituidos: Array<{ pauta: string; itemKey: string; name: string; detalle: string }>
  /** Cambios que se escribieron (o se habrían escrito, en la simulación). */
  cambios: number
  /** Fecha de la última aplicación registrada (bitácora), si la hay. */
  ultimaAplicacion: string | null
}

/** Código de salida: 0 sin decisiones pendientes; 2 hay diferencias no esperadas; 1 la planilla no pasó la validación o hubo error. */
export function codigoDeSalida(informe: ConsolidadaInforme): number {
  if (informe.errores.length > 0) return 1
  return informe.noEsperadas.length > 0 ? 2 : 0
}

const ESTADO_TEXTO: Record<ConsolidadaEstado, string> = {
  invalida: "la planilla no pasó la validación: no se consultó producción",
  bloqueada: "hay diferencias no esperadas: no se escribió nada",
  pendiente: "hay cambios pendientes de escribir (simulación)",
  aplicada: "cambios aplicados",
  al_dia: "producción ya tiene la planilla: no hay nada que cambiar",
  revertida: "aplicación revertida",
  nada_que_revertir: "no hay una aplicación pendiente de revertir",
}

const MODO_TEXTO: Record<ConsolidadaModo, string> = {
  simulacion: "SIMULACIÓN (no escribe; la transacción se revierte)",
  aplicacion: "APLICACIÓN",
  revertir_simulacion: "REVERTIR, SIMULACIÓN (no escribe)",
  revertir: "REVERTIR",
}

/** Informe en texto, en español, para la consola y la bitácora de la corrida. */
export function formatConsolidadaInforme(informe: ConsolidadaInforme): string {
  const out: string[] = []
  out.push(`Pautas de mantención consolidadas (2026-12). Modo: ${MODO_TEXTO[informe.modo]}`)
  out.push(`Actor: ${informe.actor}   SHA-256 de la planilla: ${informe.sha256 || "—"}`)
  out.push(`Estado: ${ESTADO_TEXTO[informe.estado]}`)
  if (informe.ultimaAplicacion) out.push(`Última aplicación registrada: ${informe.ultimaAplicacion}`)

  if (informe.errores.length > 0) {
    out.push("", `Errores de la planilla (${informe.errores.length}):`)
    for (const error of informe.errores) out.push(`  - ${error}`)
  }

  out.push("", "Por pauta:")
  for (const pauta of informe.pautas) {
    const simulada = informe.modo === "simulacion" || informe.modo === "revertir_simulacion"
    const version = pauta.versionNueva === null ? "" : simulada ? `, se publicaría como versión ${pauta.versionNueva}` : `, publicada como versión ${pauta.versionNueva}`
    out.push(`  ${pauta.pauta}: ${pauta.desactivar} a desactivar, ${pauta.condicion} condición, ${pauta.sinCambio} sin cambio, ${pauta.noEsperadas} no esperadas${version}`)
  }

  if (informe.desactivar.length > 0) {
    out.push("", `Puntos a desactivar (${informe.desactivar.length}):`)
    for (const item of informe.desactivar) out.push(`  - ${item.pauta} · ${item.itemKey} «${item.name}»`)
  }
  if (informe.condicion.length > 0) {
    out.push("", `Condiciones y detalles a cambiar (${informe.condicion.length}):`)
    for (const item of informe.condicion) {
      const antes = `[${item.antes.requires.join(", ") || "siempre"}]${item.antes.detail ? ` · «${item.antes.detail}»` : ""}`
      const despues = `[${item.despues.requires.join(", ") || "siempre"}]${item.despues.detail ? ` · «${item.despues.detail}»` : ""}`
      out.push(`  - ${item.pauta} · ${item.itemKey} «${item.name}»: ${antes} → ${despues}`)
    }
  }
  if (informe.caracteristicas.length > 0) {
    out.push("", `Características de equipo a sumar (${informe.caracteristicas.length}):`)
    for (const item of informe.caracteristicas) {
      out.push(`  - ${item.codigo}: + ${item.agregar.join(", ")} (quedan: ${item.despues.join(", ")})`)
    }
  }

  if (informe.restituidos.length > 0) {
    out.push("", `Restituido por la reversión (${informe.restituidos.length}):`)
    for (const item of informe.restituidos) out.push(`  - ${item.pauta} · ${item.itemKey} «${item.name}»: ${item.detalle}`)
  }
  if (informe.noEsperadas.length > 0) {
    out.push("", `DIFERENCIAS NO ESPERADAS (${informe.noEsperadas.length}): la carga no escribe mientras existan.`)
    for (const item of informe.noEsperadas) {
      const punto = item.itemKey ? ` · ${item.itemKey}` : ""
      out.push(`  - ${item.pauta}${punto} [${item.tipo}]: ${item.caso}`)
    }
  }

  out.push("", `Lubricación L0 y L1 no cargada por decisión (N4): ${informe.noCargadas.total} filas.`)
  for (const grupo of informe.noCargadas.porPauta) out.push(`  - ${grupo.pauta}, ${grupo.nivel}: ${grupo.cantidad}`)
  out.push("", `Puntos comparados sin diferencia: ${informe.sinCambio}.`)
  out.push(`Cambios ${informe.modo === "aplicacion" || informe.modo === "revertir" ? "escritos" : "pendientes de escribir"}: ${informe.cambios}.`)
  return out.join("\n")
}
