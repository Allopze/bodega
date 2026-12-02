import { formatNumber } from "@/lib/mantencion/format"
import { formatDate } from "@/lib/utils"

/**
 * Informe de la carga de las matrices de mantención 2026-12 (`apply.ts`). Es la forma estructurada (JSON) y el texto en español
 * que jefatura lee antes de aplicar. Sirve igual para el plan (sin escribir), la simulación (revertida) y la aplicación: cada
 * equipo que se examina queda con su acción o con su motivo, y nada se descarta en silencio.
 */

export type MatricesMode = "plan" | "simulacion" | "aplicacion"
/**
 * `distinta`: lo PUBLICADO no es la matriz (no recibe equipos). `borrador_sin_publicar`: lo publicado es la matriz, pero el borrador vivo
 * tiene cambios sin publicar (tampoco recibe equipos hasta que jefatura publique o descarte).
 */
export type MatricesPautaEstado = "creada" | "sin_cambios" | "distinta" | "borrador_sin_publicar"

export interface MatricesPautaInforme {
  nombre: string
  estado: MatricesPautaEstado
  unidad: "km" | "h"
  hitos: number[]
  puntos: number
  reglasPorMarca: number
  /** Diferencias con lo que está publicado, o del borrador con lo publicado (solo si la pauta existe y no coincide). */
  diferencias: string[]
}

/**
 * Una pauta viva que la carga no retira: `con_equipos` (la matriz la reemplaza, pero todavía tiene equipos) o `no_prevista` (no es de
 * las matrices: se conserva tenga o no equipos).
 */
export interface MatricesConservada {
  pauta: string
  motivo: "con_equipos" | "no_prevista"
  equipos: string[]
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
  /** Lectura inicial en la unidad nueva, de una planilla (con su fuente). */
  lecturaInicialNueva: { valor: number; fecha: string; fuente: string } | null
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
  conservadas: MatricesConservada[]
  /** Equipos con ficha cuyo tipo no tiene pauta de matriz (p. ej. «Camión 3/4», «Grúa»), agrupados por tipo. Conservan su pauta. */
  tiposSinMatriz: Array<{ tipo: string; equipos: string[] }>
  porConfirmar: {
    ampliroll: string[]
    combustibleGruas: string[]
    remolques: string[]
    noExisten: MatricesOmitido[]
  }
  filas: MatricesFilaInforme[]
  /** Cambios de la corrida (planeados en `plan`, escritos en `aplicacion`). Una segunda corrida da 0. */
  cambios: number
  /** Fecha de la carga anterior que dejó cambios (bitácora `mant_schedule_matrices`), o null si nunca se aplicó. */
  aplicadaEl: string | null
}

/**
 * Lo que queda por decidir después de la carga (sin escribir nada más): pautas que no reciben equipos, pautas conservadas, equipos
 * omitidos y datos que jefatura debe confirmar. El script sale con código 2 si la lista no está vacía.
 */
export function pendientesDeDecision(informe: MatricesInforme): string[] {
  const out: string[] = []
  for (const pauta of informe.pautas) {
    if (pauta.estado === "distinta") out.push(`pauta «${pauta.nombre}» con contenido distinto: no recibe equipos`)
    if (pauta.estado === "borrador_sin_publicar") out.push(`pauta «${pauta.nombre}» con borrador sin publicar: no recibe equipos`)
  }
  for (const kept of informe.conservadas) {
    out.push(kept.motivo === "con_equipos"
      ? `pauta «${kept.pauta}» conservada: tiene ${kept.equipos.length} ${kept.equipos.length === 1 ? "equipo" : "equipos"}`
      : `pauta «${kept.pauta}»: no prevista, se conserva`)
  }
  const omitidos = informe.filas.filter((row) => row.estado === "omitido").length
  if (omitidos > 0) out.push(`${omitidos} ${omitidos === 1 ? "equipo omitido" : "equipos omitidos"}`)
  if (informe.porConfirmar.ampliroll.length > 0) out.push(`ampliroll por confirmar: ${informe.porConfirmar.ampliroll.length}`)
  if (informe.porConfirmar.combustibleGruas.length > 0) out.push(`combustible por confirmar en grúas horquilla: ${informe.porConfirmar.combustibleGruas.length}`)
  if (informe.porConfirmar.remolques.length > 0) out.push(`remolques por confirmar: ${informe.porConfirmar.remolques.length}`)
  if (informe.porConfirmar.noExisten.length > 0) out.push(`equipos de las planillas que no existen en la flota: ${informe.porConfirmar.noExisten.length}`)
  return out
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

const ESTADO_PAUTA: Record<MatricesPautaEstado, string> = {
  creada: "se crea",
  sin_cambios: "sin cambios",
  distinta: "distinta de la matriz (no recibe equipos)",
  borrador_sin_publicar: "borrador sin publicar (no recibe equipos)",
}

/** Texto para leer en consola o pegar en el informe a jefatura. */
export function formatMatricesInforme(informe: MatricesInforme): string {
  const lines: string[] = []
  lines.push(`Matrices de mantención 2026-12 · ${modoTitulo(informe.modo)}`)
  lines.push(`Actor: ${informe.actor || "(sin actor)"}`)
  if (informe.aplicadaEl) {
    lines.push(`Ya aplicada el ${formatDate(informe.aplicadaEl)}: una aplicación nueva necesita --force.`)
  }
  lines.push("")

  lines.push("1. Pautas")
  for (const pauta of informe.pautas) {
    const hitos = pauta.hitos.map((value) => formatNumber(value)).join(" / ")
    lines.push(`   · ${pauta.nombre}: ${ESTADO_PAUTA[pauta.estado]} (${pauta.puntos} puntos, ${pauta.reglasPorMarca} notas por marca, hitos ${hitos} ${pauta.unidad})`)
    for (const difference of pauta.diferencias) lines.push(`       diferencia: ${difference}`)
  }
  lines.push("")

  lines.push(`2. Unidades: ${informe.unidades.length} ${plural(informe.unidades.length, "cambia", "cambian")}, ${informe.unidadesOmitidas.length} ${plural(informe.unidadesOmitidas.length, "omitida", "omitidas")}`)
  for (const unit of informe.unidades) {
    const lost = unit.lecturaInicialPerdida
      ? ` · pierde la lectura inicial ${formatNumber(unit.lecturaInicialPerdida.valor)} (${unit.lecturaInicialPerdida.fecha ? formatDate(unit.lecturaInicialPerdida.fecha) : "sin fecha"})`
      : ""
    const nueva = unit.lecturaInicialNueva
      ? ` · lectura inicial ${formatNumber(unit.lecturaInicialNueva.valor)} (${formatDate(unit.lecturaInicialNueva.fecha)}, ${unit.lecturaInicialNueva.fuente})`
      : ""
    lines.push(`   · ${unit.codigo}: ${unit.de} → ${unit.a} · pauta «${unit.pauta}»${lost}${nueva}`)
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
    lines.push(kept.motivo === "con_equipos"
      ? `   · NO se retira «${kept.pauta}»: conserva ${kept.equipos.length} ${plural(kept.equipos.length, "equipo", "equipos")} (${list(kept.equipos)})`
      : `   · NO se retira «${kept.pauta}»: no prevista, se conserva${kept.equipos.length > 0 ? ` (${kept.equipos.length} ${plural(kept.equipos.length, "equipo", "equipos")}: ${list(kept.equipos)})` : " (sin equipos)"}`)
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
  lines.push("9. Tipos de equipo sin matriz (conservan su pauta actual)")
  if (informe.tiposSinMatriz.length === 0) lines.push("   ninguno")
  for (const tipo of informe.tiposSinMatriz) {
    lines.push(`   · ${tipo.tipo}: ${tipo.equipos.length} ${plural(tipo.equipos.length, "equipo", "equipos")} (${list(tipo.equipos)})`)
  }
  lines.push("")
  const pendientes = pendientesDeDecision(informe)
  lines.push(`10. Pendientes de decisión: ${pendientes.length === 0 ? "ninguno" : pendientes.length}`)
  for (const item of pendientes) lines.push(`   · ${item}`)
  lines.push("")
  lines.push(`Cambios de esta corrida: ${informe.cambios}${informe.cambios === 0 ? " (la base ya estaba como dicen las matrices)" : ""}`)
  return lines.join("\n")
}
