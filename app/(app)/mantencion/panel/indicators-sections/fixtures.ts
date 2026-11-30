import type { MantEquipmentState } from "@/lib/mantencion/types"

/** Fixtures compartidos por los tests de las secciones de los Indicadores (sin mocks: cada test lleva los suyos). */

// Un mes (1–13 nov) con la ventana de los gráficos de seis meses: las series usan `chart`, lo demás el período.
export const common = {
  from: "2026-11-01",
  to: "2026-11-13",
  granularity: "day" as const,
  chart: { from: "2026-06-01", to: "2026-11-13", granularity: "month" as const, isHistory: true },
  chartNote: "Últimos 6 meses, hasta noviembre de 2026 · todas las faenas",
  worksiteId: null,
  scopeNote: "01-11-2026 al 13-11-2026 · todas las faenas",
  canExport: false,
}

export const point = (key: string, over: Record<string, unknown> = {}) => ({
  key, created: 0, closed: 0, backlog: 0, repairOnly: 0, maintenanceOnly: 0, both: 0, partial: false, ...over,
})
export const counts = (over: Partial<Record<MantEquipmentState, number>> = {}): Record<MantEquipmentState, number> => ({
  vencida: 0, proxima: 0, sin_preventiva: 0, al_dia: 0, sin_lecturas: 0, sin_pauta: 0, baja: 0, ...over,
})
