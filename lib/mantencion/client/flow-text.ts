import { formatHours } from "@/lib/mantencion/format"
import { parseQuantity, partsFilled } from "@/lib/mantencion/client/flow-validate"
import type { FlowDraft, FlowStep } from "@/lib/mantencion/client/flow-types"

/**
 * Textos y cálculos del registro que la app del mecánico y el registro desde el PC comparten (UI-TRV-7). Sólo lo que
 * es igual en los dos lados: cada uno conserva su JSX y su diseño. Lo leen `step-*` de la app y `record-step-*` del PC.
 */

/** Lo que se escribe cuando no hubo novedad en la pauta o en las fotos. */
export const NO_NEWS = "Sin novedad"

/** Nombre de cada paso del registro, como lo ve quien registra. */
export const STEP_TITLES: Record<FlowStep, string> = {
  equipo: "Equipo",
  lectura: "Lectura y fecha",
  pauta: "Pauta",
  trabajo: "Trabajo",
  fotos: "Fotos",
  revisar: "Revisar y firmar",
}

/** Nombres de un catálogo por id, en el orden dado. Un id que no está en el catálogo se muestra tal cual. */
export const names = (ids: readonly string[], list: ReadonlyArray<{ id: string; name: string }>): string[] =>
  ids.map((id) => list.find((item) => item.id === id)?.name ?? id)

type FlowJob = FlowDraft["jobs"][number]

/** Una línea del resumen de un trabajo: «Mecánica · 1,5 h · 2 × Filtro de aceite», o «sin repuestos». */
export function jobSummaryLine(job: FlowJob, workTypes: ReadonlyArray<{ id: string; name: string }>): string {
  const parts = job.noParts
    ? "sin repuestos"
    : partsFilled(job).map((part) => `${parseQuantity(part.quantity)} × ${part.description.trim()}`).join(", ")
  return `${names([job.workTypeId], workTypes).join("")} · ${formatHours(job.hours)} · ${parts}`
}
