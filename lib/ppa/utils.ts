/**
 * lib/ppa/utils.ts
 * Shared helpers for the PPA module.
 */

import type { WorksiteScope } from "@/lib/auth/scope"

/**
 * Convierte un WorksiteScope en el formato que esperan las funciones de servicio
 * PPA (`string[] | "all"`).
 */
export function scopeToIds(scope: WorksiteScope): string[] | "all" {
  if (scope.mode === "all") return "all"
  if (scope.mode === "none") return []
  return scope.ids
}

/**
 * Fecha y hora en que se llenó el PPA: la informada (envío encolado o cargado
 * con atraso) y, sin ella, la de recepción. Nunca posterior a la recepción.
 */
export function ppaOccurredAt(row: { createdAt: string; filledAt?: string | null }): string {
  if (!row.filledAt) return row.createdAt
  return Date.parse(row.filledAt) < Date.parse(row.createdAt) ? row.filledAt : row.createdAt
}
