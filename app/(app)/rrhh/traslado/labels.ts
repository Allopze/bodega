/** Palabras de la pantalla del traslado y de su Excel. Sin dependencias de servidor. */
import type { HrEntityCount, HrTransferSummary } from "@/lib/hr/types"
import type { TransferRunView } from "@/lib/integrations/talana/hr/hr-read"
import type { OutboxItemView } from "@/lib/services/hr/talana-outbox"
import { pluralize } from "@/lib/utils"

export const TRANSFER_PATH = "/rrhh/traslado"
export const TITLE = "Traslado desde Talana"
export const BREADCRUMB = [{ label: "Recursos Humanos" }, { label: TITLE }]

export const TRANSFER_VIEWS = ["resumen", "diferencias", "por-resolver", "anotar", "faenas", "historial"] as const
export type TransferView = (typeof TRANSFER_VIEWS)[number]

export const viewHref = (view: TransferView) => (view === "resumen" ? TRANSFER_PATH : `${TRANSFER_PATH}?vista=${view}`)
export const runHref = (runId: string) => `${viewHref("historial")}&traslado=${runId}`

export const RUN_STATUS_META = {
  running: { label: "En curso", variant: "info" },
  success: { label: "Terminó", variant: "success" },
  partial: { label: "Terminó con fallas", variant: "warning" },
  blocked: { label: "Se detuvo", variant: "warning" },
  failed: { label: "No terminó", variant: "danger" },
} as const satisfies Record<TransferRunView["status"], { label: string; variant: string }>

/** Todavía hay que pasarla a Talana. Las demás ya se anotaron y falta que el traslado lo vea. */
export const isToNote = ({ status }: OutboxItemView) => status === "pendiente" || status === "fallido"

type SummaryKey = Exclude<keyof HrTransferSummary, "balanceCheck" | "comparison" | "contactMasked" | "block" | "requests" | "durationMs">

/** Los cinco datos que se trasladan, en el orden en que se leen. */
export const SUMMARY_ROWS: ReadonlyArray<{ key: SummaryKey; label: string }> = [
  { key: "personas", label: "Personas" },
  { key: "contratos", label: "Contratos y anexos" },
  { key: "saldos", label: "Saldos de vacaciones" },
  { key: "vacaciones", label: "Vacaciones" },
  { key: "ausencias", label: "Permisos y licencias" },
]

const isFeminine = (key: SummaryKey) => key === "personas" || key === "vacaciones"

export const rejectedText = (rejected: number, key: SummaryKey) => `${rejected} ${pluralize(rejected, isFeminine(key) ? "rechazada" : "rechazado")}`

/** «3 nuevas, 2 con cambios, 1 que ya no está». */
export function changeText({ created, updated, voided }: HrEntityCount, key: SummaryKey): string {
  const parts = [
    created > 0 && `${created} ${pluralize(created, isFeminine(key) ? "nueva" : "nuevo")}`,
    // Un saldo avanza todos los días aunque nadie lo toque.
    updated > 0 && `${updated} ${key === "saldos" ? pluralize(updated, "renovado") : "con cambios"}`,
    voided > 0 && `${voided} que ya no ${voided === 1 ? "está" : "están"}`,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(", ") : "Sin cambios"
}
