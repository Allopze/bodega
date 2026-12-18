import { formatHours, formatReading, parseReadingInput } from "@/lib/mantencion/format"
import type { MantCatalog } from "@/lib/mantencion/contracts"
import type { MantUnit } from "@/lib/mantencion/types"
import { parseQuantity, partsFilled } from "@/lib/mantencion/client/flow-validate"
import { totalHours, type FlowDraft, type FlowStep } from "@/lib/mantencion/client/flow-types"
import { findWorkOrder } from "@/lib/mantencion/client/ot-model"
import { formatDate } from "@/lib/utils"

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

/**
 * Nombre de un paso según el tipo de registro. En la preventiva el paso de fotos también exige las notas (con «Sin novedad»
 * basta), y el título lo dice para que un error de notas no aparezca en un paso que se llama «Fotos» (SIM-APP-10).
 */
export function stepTitle(kind: FlowDraft["kind"], step: FlowStep): string {
  return step === "fotos" && kind === "P" ? "Fotos y notas" : STEP_TITLES[step]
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

/** Una fila del resumen de «Revisar y firmar»: su nombre y una o más líneas de texto. `mono`: cifra que se lee en letra de máquina. */
export interface ReviewRow { label: string; lines: string[]; mono?: boolean }

/**
 * Un grupo del resumen. `step` es el paso al que lleva su único «Cambiar»; `null` en el grupo de arriba (tipo y orden de
 * trabajo), que no se edita desde aquí.
 */
export interface ReviewSection { step: FlowStep | null; title: string; rows: ReviewRow[] }

/**
 * El resumen de «Revisar y firmar», agrupado por el paso donde se ingresó cada dato: un «Cambiar» por grupo, no por fila
 * (SIM-APP-6). Sólo datos, sin JSX: la app dibuja con sus primitivas. La tarjeta «Resultado de la pauta» de la preventiva no
 * va aquí: tiene su propio gráfico y su propio «Revisar ítems».
 */
export function reviewSections(draft: FlowDraft, ctx: { catalog: MantCatalog | null | undefined; accountName: string; unit: MantUnit }): ReviewSection[] {
  const { catalog, unit } = ctx
  const reading = parseReadingInput(draft.readingText).value ?? 0
  const workOrder = draft.workOrderId ? { label: "Orden de trabajo", lines: [findWorkOrder(catalog, draft.workOrderId)?.folio ?? "Enlazada"], mono: true } satisfies ReviewRow : null
  const lectura: ReviewSection = { step: "lectura", title: stepTitle(draft.kind, "lectura"), rows: [] }

  if (draft.kind === "P") {
    const manual = draft.intervalValue !== null && draft.intervalValue !== draft.suggestedIntervalValue
    lectura.rows.push({ label: "Intervalo", lines: [`${draft.intervalValue ? formatReading(draft.intervalValue, unit) : "—"}${draft.skipNext ? " · decisión de jefatura: se hace en lugar de la pendiente" : manual ? " (elegido a mano)" : ""}`] })
    if (draft.skipNext) lectura.rows.push({ label: "Motivo", lines: [draft.intervalReason] })
    lectura.rows.push({ label: "Lectura", lines: [formatReading(reading, unit)], mono: true }, { label: "Fecha", lines: [formatDate(draft.workDate)] })
    return [
      { step: null, title: "", rows: [{ label: "Tipo", lines: ["Preventiva"] }, ...(workOrder ? [workOrder] : [])] },
      lectura,
      { step: "fotos", title: stepTitle("P", "fotos"), rows: [
        { label: "Fotos", lines: [`${[draft.photos.filtros, draft.photos.sticker].filter(Boolean).length} de 2`] },
        { label: "Notas", lines: [draft.notes] },
      ] },
    ]
  }

  const who = draft.executorKind === "yo"
    ? ctx.accountName
    : draft.executorKind === "otro_mecanico"
      ? names([draft.executorUserId], catalog?.mechanics ?? []).join("")
      : `${names([draft.executorWorkshopId], catalog?.workshops ?? []).join("")} (externo)`
  const oil = draft.noOilChange ? "No se cambió" : names(draft.oilIds, catalog?.oils ?? []).join(", ")
  const workTypes = catalog?.workTypes ?? []
  lectura.rows.push({ label: "Lectura", lines: [formatReading(reading, unit)], mono: true }, { label: "Fecha", lines: [formatDate(draft.workDate)] })
  const trabajo: ReviewSection = { step: "trabajo", title: stepTitle("C", "trabajo"), rows: [
    { label: "Hecho por", lines: [who] },
    { label: "Aceite", lines: [oil] },
    { label: "Detalle", lines: [draft.description] },
    // Un solo bloque para los trabajos y su total: antes eran tres filas que repetían lo mismo (UI-APP-27).
    { label: "Trabajos", lines: [...draft.jobs.map((job) => jobSummaryLine(job, workTypes)), `Total: ${formatHours(totalHours(draft.jobs))}`] },
  ] }
  // Con una OT, el taller lo lleva la orden; sin ella, «¿sigue en taller?» es un dato de este paso.
  if (!draft.workOrderId) trabajo.rows.push({ label: "En taller", lines: [draft.inWorkshop ? `Sí, desde ${formatDate(draft.workshopEntryDate)}. ${draft.workshopReason.trim()}` : "No"] })
  return [
    { step: null, title: "", rows: workOrder ? [workOrder] : [] },
    lectura,
    trabajo,
    { step: "fotos", title: stepTitle("C", "fotos"), rows: [{ label: "Fotos", lines: [String(draft.photos.correctiva.length)] }] },
  ]
}
