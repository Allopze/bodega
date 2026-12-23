/**
 * Normalización de patentes chilenas (PPU).
 *
 * Formatos admitidos tras normalizar (mayúsculas, sin guiones ni espacios):
 *   - AA1234   formato antiguo (autos, camiones, carros)
 *   - BBBB12   formato nuevo (desde 2007)
 *   - ABC12 / AB123 / ABC123   motos y remolques
 * Un dígito verificador final (ej. "TJ-8507-5") se descarta: las
 * concesionarias informan la patente sin DV.
 */

const FORMATOS = [/^[A-Z]{2}\d{4}$/, /^[A-Z]{4}\d{2}$/, /^[A-Z]{3}\d{2,3}$/, /^[A-Z]{2}\d{3}$/]

/** Valores que en el Excel significan "sin patente". */
const SIN_PATENTE = new Set(["SP", "SINPATENTE", "NA", "NOTIENE", ""])

export function limpiar(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
}

export function esPatenteValida(patente: string): boolean {
  return FORMATOS.some((re) => re.test(patente))
}

/**
 * Normaliza una patente. Devuelve null si el valor no es una patente válida.
 *   normalizarPatente("JGZH-29")   → "JGZH29"
 *   normalizarPatente("TJ-8507-5") → "TJ8507"
 *   normalizarPatente("S/P")       → null
 */
export function normalizarPatente(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null
  const p = limpiar(String(raw))
  if (SIN_PATENTE.has(p)) return null
  if (esPatenteValida(p)) return p
  // Patente con dígito verificador pegado: AA12345, AA1234K, BBBB123, BBBB12K
  const conDv = /^([A-Z]{2}\d{4}|[A-Z]{4}\d{2})[\dK]$/.exec(p)
  if (conDv?.[1]) return conDv[1]
  return null
}

export interface PatenteParseada {
  principal: string
  alias: string[]
}

/**
 * Interpreta una celda de patente del Excel de flota, que puede traer
 * patentes antiguas entre paréntesis:
 *   "PWTK-77 (ex JN-3337)" → { principal: "PWTK77", alias: ["JN3337"] }
 */
export function parsearCeldaPatente(raw: unknown): PatenteParseada | null {
  if (raw === null || raw === undefined) return null
  const texto = String(raw)
  const alias: string[] = []
  const sinParentesis = texto.replace(/\(([^)]*)\)/g, (_m, dentro: string) => {
    const candidato = normalizarPatente(dentro.replace(/^\s*ex\b/i, ""))
    if (candidato) alias.push(candidato)
    return " "
  })
  const principal = normalizarPatente(sinParentesis)
  if (!principal) return null
  return { principal, alias: alias.filter((a) => a !== principal) }
}

/** Formato de presentación con guion: "JGZH29" → "JGZH-29", "TJ8507" → "TJ-8507". */
export function formatearPatente(p: string): string {
  const m = /^([A-Z]+)(\d+)$/.exec(p)
  return m ? `${m[1]}-${m[2]}` : p
}

