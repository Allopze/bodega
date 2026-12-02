import { formatNumber } from "@/lib/mantencion/format"
import { formatDate } from "@/lib/utils"

/**
 * Informe de la carga de las matrices de mantención 2026-12 (`apply.ts`). Es la forma estructurada (JSON) y el texto en español
 * que jefatura lee antes de aplicar. Sirve igual para el plan (sin escribir), la simulación (revertida) y la aplicación: cada
 * equipo que se examina queda con su acción o con su motivo, y nada se descarta en silencio.
 */

export type MatricesMode = "plan" | "simulacion" | "aplicacion"
export type MatricesPautaEstado = "creada" | "sin_cambios" | "distinta"

export interface MatricesPautaInforme {
  nombre: string
  estado: MatricesPautaEstado
  unidad: "km" | "h"
  hitos: number[]
  puntos: number
  reglasPorMarca: number
  /** Diferencias con lo que está publicado (solo si la pauta existe y es distinta). */
  diferencias: string[]
}

export interface MatricesOmitido {
  codigo: string
  motivo: string
}

export interface MatricesUnidadInforme {
  codigo: string
  de: string
  a: string
  pauta: string
  /** Lectura inicial que se pierde al cambiar la unidad (la de la unidad vieja). */
  lecturaInicialPerdida: { valor: number; fecha: string | null } | null
}

export interface MatricesAsignacionInforme {
  pauta: string
  asignados: string[]
  cambianDePauta: Array<{ codigo: string; desde: string }>
  conservados: MatricesOmitido[]
  omitidos: MatricesOmitido[]
}

export interface MatricesCaracteristicaInforme {
  codigo: string
  agregar: string[]
}

export interface MatricesReanclajeInforme {
  codigo: string
  pauta: string
  unidad: "km" | "h"
  hito: number
  servicioAnterior: number
  servicioNuevo: number
}

export interface MatricesFilaInforme {
  codigo: string
  tipo: string
  estado: "cambia" | "sin_cambio" | "omitido"
  acciones: string[]
  motivo: string | null
}

export interface MatricesInforme {
  modo: MatricesMode
  actor: string
  pautas: MatricesPautaInforme[]
  unidades: MatricesUnidadInforme[]
  unidadesOmitidas: MatricesOmitido[]
  asignaciones: MatricesAsignacionInforme[]
  caracteristicas: MatricesCaracteristicaInforme[]
  caracteristicasOmitidas: MatricesOmitido[]
  reanclajes: MatricesReanclajeInforme[]
  reanclajesOmitidos: MatricesOmitido[]
  retiradas: string[]
  conservadas: Array<{ pauta: string; equipos: string[] }>
  porConfirmar: {
    ampliroll: string[]
    combustibleGruas: string[]
    remolques: string[]
    noExisten: MatricesOmitido[]
  }
  filas: MatricesFilaInforme[]
  /** Cambios de la corrida (planeados en `plan`, escritos en `aplicacion`). Una segunda corrida da 0. */
  cambios: number
}

const LIMIT = 40

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

function list(items: readonly string[], empty = "ninguno"): string {
  if (items.length === 0) return empty
  if (items.length <= LIMIT) return items.join(", ")
  return `${items.slice(0, LIMIT).join(", ")} y ${items.length - LIMIT} más`
}

function omitidoLines(items: readonly MatricesOmitido[]): string[] {
  return items.map((item) => `      - ${item.codigo}: ${item.motivo}`)
}

function modoTitulo(modo: MatricesMode): string {
  if (modo === "aplicacion") return "APLICADA"
  if (modo === "simulacion") return "SIMULACIÓN (nada se escribió: la transacción se revirtió)"
  return "PLAN (solo lectura: nada se escribió)"
}

/** Texto para leer en consola o pegar en el informe a jefatura. */
export function formatMatricesInforme(informe: MatricesInforme): string {
  const lines: string[] = []
  lines.push(`Matrices de mantención 2026-12 · ${modoTitulo(informe.modo)}`)
  lines.push(`Actor: ${informe.actor || "(sin actor)"}`)
  lines.push("")

  lines.push("1. Pautas")
  for (const pauta of informe.pautas) {
    const hitos = pauta.hitos.map((value) => formatNumber(value)).join(" / ")
    lines.push(`   · ${pauta.nombre}: ${pauta.estado} (${pauta.puntos} puntos, ${pauta.reglasPorMarca} notas por marca, hitos ${hitos} ${pauta.unidad})`)
    for (const difference of pauta.diferencias) lines.push(`       diferencia: ${difference}`)
  }
  lines.push("")

  lines.push(`2. Unidades: ${informe.unidades.length} ${plural(informe.unidades.length, "cambia", "cambian")}, ${informe.unidadesOmitidas.length} ${plural(informe.unidadesOmitidas.length, "omitida", "omitidas")}`)
  for (const unit of informe.unidades) {
    const lost = unit.lecturaInicialPerdida
      ? ` · pierde la lectura inicial ${formatNumber(unit.lecturaInicialPerdida.valor)} (${unit.lecturaInicialPerdida.fecha ? formatDate(unit.lecturaInicialPerdida.fecha) : "sin fecha"})`
      : ""
    lines.push(`   · ${unit.codigo}: ${unit.de} → ${unit.a} · pauta «${unit.pauta}»${lost}`)
  }
  for (const item of informe.unidadesOmitidas) lines.push(`   · omitida ${item.codigo}: ${item.motivo}`)
  lines.push("")

  lines.push("3. Asignación por tipo")
  for (const asignacion of informe.asignaciones) {
    lines.push(`   · «${asignacion.pauta}»: ${asignacion.asignados.length} ${plural(asignacion.asignados.length, "asignado", "asignados")} (${list(asignacion.asignados)})`)
    if (asignacion.cambianDePauta.length > 0) {
      lines.push(`       cambian de pauta: ${asignacion.cambianDePauta.map((item) => `${item.codigo} (desde «${item.desde}»)`).join(", ")}`)
    }
    if (asignacion.conservados.length > 0) lines.push("       conservados:", ...omitidoLines(asignacion.conservados))
    if (asignacion.omitidos.length > 0) lines.push("       omitidos:", ...omitidoLines(asignacion.omitidos))
  }
  lines.push("")

  lines.push(`4. Características: ${informe.caracteristicas.length} ${plural(informe.caracteristicas.length, "equipo", "equipos")} con cambios`)
  for (const feature of informe.caracteristicas) lines.push(`   · ${feature.codigo}: + ${feature.agregar.join(", ")}`)
  if (informe.caracteristicasOmitidas.length > 0) lines.push("   omitidas:", ...omitidoLines(informe.caracteristicasOmitidas))
  lines.push("")

  lines.push(`5. Re-anclaje de preventivas declaradas: ${informe.reanclajes.length} cambian`)
  for (const anchor of informe.reanclajes) {
    lines.push(`   · ${anchor.codigo} (hito ${formatNumber(anchor.hito)} ${anchor.unidad}): servicio ${formatNumber(anchor.servicioAnterior)} → ${formatNumber(anchor.servicioNuevo)} en «${anchor.pauta}»`)
  }
  if (informe.reanclajesOmitidos.length > 0) lines.push("   omitidos:", ...omitidoLines(informe.reanclajesOmitidos))
  lines.push("")

  lines.push(`6. Retiro de pautas: ${informe.retiradas.length} se retiran`)
  for (const name of informe.retiradas) lines.push(`   · se retira «${name}» (sin equipos)`)
  for (const kept of informe.conservadas) {
    lines.push(`   · NO se retira «${kept.pauta}»: conserva ${kept.equipos.length} ${plural(kept.equipos.length, "equipo", "equipos")} (${list(kept.equipos)})`)
  }
  lines.push("")

  lines.push("7. Para jefatura (datos, sin código)")
  lines.push(`   · Ampliroll por confirmar (KA sin aljibe ni recolector): ${list(informe.porConfirmar.ampliroll)}`)
  lines.push(`   · Grúas horquilla sin combustible marcado: ${list(informe.porConfirmar.combustibleGruas)}`)
  lines.push(`   · Camiones y tractos sin remolque marcado: ${list(informe.porConfirmar.remolques)}`)
  for (const missing of informe.porConfirmar.noExisten) lines.push(`   · ${missing.codigo}: ${missing.motivo}`)
  lines.push("")

  const count = (estado: MatricesFilaInforme["estado"]) => informe.filas.filter((row) => row.estado === estado).length
  lines.push(`8. Equipos examinados: ${informe.filas.length} (cambian ${count("cambia")}, sin cambio ${count("sin_cambio")}, omitidos ${count("omitido")})`)
  const withMotive = informe.filas.filter((row) => row.motivo !== null)
  const ordered = [...withMotive.filter((row) => row.estado === "omitido"), ...withMotive.filter((row) => row.estado !== "omitido")]
  for (const row of ordered) {
    const estado = row.estado === "omitido" ? "omitido" : row.estado === "cambia" ? "cambia" : "sin cambio"
    lines.push(`   · ${row.codigo} (${row.tipo}) [${estado}]: ${row.motivo}`)
  }
  lines.push("")
  lines.push(`Cambios de esta corrida: ${informe.cambios}${informe.cambios === 0 ? " (la base ya estaba como dicen las matrices)" : ""}`)
  return lines.join("\n")
}
