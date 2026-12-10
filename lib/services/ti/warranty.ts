/* ── Estado de garantía de un activo ───────────────────────────────────────
 * Una sola regla para inventario, ficha y la pantalla de Garantías. Antes vivía
 * sólo en `warranty-table.tsx`: el inventario pintaba una garantía a 15 días
 * igual que una vigente y la ficha mostraba un escudo verde, mientras Garantías
 * decía "Vence en 15 d". El estado se comunica con texto, nunca sólo con color
 * (WCAG 1.4.1). Vocabulario puro, sin `@/db`: lo usan componentes de cliente.
 *
 * ── Un solo umbral (2026-12) ───────────────────────────────────────────────
 * «Por vencer» y la ventana SQL de aviso salen de `WARRANTY_EXPIRING_DAYS`
 * (configurable en `/admin/parametros/ti` como `ti.alerts.warranty_days`).
 * `warrantyWindowEndDate` es la única forma de calcular el borde derecho de esa
 * ventana, así el cron de alertas, el tablero y los filtros no repiten el
 * `(today::date + 30)::text` que antes vivía en cinco archivos.
 */

import type { StateMetaInput } from "@/components/states/state-badge"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { civilDaysUntil } from "./civil-dates"

/** Días antes del fin de la garantía en que se considera "por vencer". */
export const WARRANTY_EXPIRING_DAYS = 30
/** Ventana de aviso temprano: se muestra, pero sin urgencia. */
export const WARRANTY_NOTICE_DAYS = 90

export type WarrantyKind = "none" | "expired" | "expiring" | "notice" | "valid"

export interface WarrantyStatus extends StateMetaInput {
  kind: WarrantyKind
  /** Días civiles hasta el fin (negativo si ya venció); `null` sin fecha. */
  daysLeft: number | null
}

function daysLabel(days: number): string {
  if (days === 0) return "Vence hoy"
  return days === 1 ? "Vence mañana" : `Vence en ${days} días`
}

/**
 * Última fecha civil que entra en la ventana de aviso: hoy + `days`.
 *
 * Es la fuente única del borde derecho de la ventana de garantías. Devuelve un
 * `YYYY-MM-DD` comparable directamente contra las columnas de fecha (texto ISO)
 * y deja fuera el `::text` de Postgres, que agregaba «00:00:00» a la fecha.
 */
export function warrantyWindowEndDate(days: number = WARRANTY_EXPIRING_DAYS, today: string = todayInChile()): string {
  return addDaysToPlainDate(today, days)
}

/**
 * Estado de garantía. `expiringDays` es el umbral configurado de «por vencer»;
 * sin él, el default histórico. `noticeDays` es la ventana de aviso temprano,
 * que no es un aviso accionable y por eso no se configura.
 */
export function warrantyStatus(
  endDate: string | null | undefined,
  today: string = todayInChile(),
  expiringDays: number = WARRANTY_EXPIRING_DAYS,
): WarrantyStatus {
  if (!endDate) return { kind: "none", daysLeft: null, label: "Sin garantía", variant: "default" }
  const days = civilDaysUntil(endDate, today)
  if (days < 0) return { kind: "expired", daysLeft: days, label: "Vencida", variant: "danger" }
  if (days <= expiringDays) return { kind: "expiring", daysLeft: days, label: daysLabel(days), variant: "danger" }
  if (days <= WARRANTY_NOTICE_DAYS) return { kind: "notice", daysLeft: days, label: daysLabel(days), variant: "warning" }
  return { kind: "valid", daysLeft: days, label: "Vigente", variant: "success" }
}
