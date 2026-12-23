import { createHash } from "node:crypto"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import type { ContextoScraping, TransitoAdapter } from "./base"
import type { FuentePeaje } from "../dominio/cobertura"

/** Conserva los bytes usados al interpretar la fuente, antes de unir fuentes solapadas. */
export function registrarDetalle(
  ctx: ContextoScraping, nombre: string, desde: string, hasta: string, filas: TransitoAdapter[],
  contenido: Buffer | string, extra: Pick<FuentePeaje, "acreditaPeriodo" | "ceroExplicito" | "ceroPorConfirmar" | "documentosPortal" | "facturaSinDetalle" | "montoPortal" | "montoComparado" | "filasLeidas"> & { descartadas?: number } = {},
): void {
  if (!ctx.registrarFuente) return
  const hash = createHash("sha256").update(contenido).digest("hex")
  writeFileSync(join(ctx.dirDescargas, hash), contenido, { mode: 0o600 })
  const cuadratura = extra.montoPortal === undefined ? "detalle_oficial" : extra.montoPortal === extra.montoComparado ? "cuadra" : "descuadre"
  if (cuadratura === "descuadre") ctx.advertir(`La suma del detalle de ${nombre} difiere del total de peajes del portal.`)
  ctx.registrarFuente({
    nombre, desde, hasta, filas: filas.length, monto: filas.reduce((s, t) => s + t.monto, 0),
    filasLeidas: filas.length + (extra.descartadas ?? 0), descartadas: 0, respaldo: hash, cuadratura, ...extra,
  }, filas)
}

/** Deja registrado un mes sin movimientos que el runner debe contrastar con el facturador antes de aceptarlo. */
export function registrarCeroPorConfirmar(
  ctx: ContextoScraping, nombre: string, desde: string, hasta: string, contenido: string, documentosPortal?: string[],
): void {
  registrarDetalle(ctx, `${nombre} · Sin movimientos, por confirmar con el facturador`, desde, hasta, [], contenido, {
    ceroPorConfirmar: true, ...(documentosPortal ? { documentosPortal } : {}),
  })
}
