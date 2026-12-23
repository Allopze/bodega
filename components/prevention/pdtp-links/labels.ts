/**
 * components/prevention/pdtp-links/labels.ts
 *
 * Los nombres y formatos que comparten los seis componentes de vinculación. Es puro y no toca
 * la base de datos: lo importan componentes cliente y pruebas por igual.
 *
 * Un solo vocabulario para los dos lados (actividad del PDTP e instrumento del submódulo):
 * «vincular», «cambiar», «desvincular». «Compatibilidad» y «binding» son del modelo interno
 * y no llegan a la pantalla.
 */

import { formatDate } from "@/lib/utils"
import type { PdtpReconciliationStatus } from "@/lib/services/pdtp/link-reconciliation"
import type {
  PdtpInstrumentKind,
  PdtpInstrumentStatus,
  PdtpInstrumentSummary,
  PdtpLinkOrigin,
  PdtpLinkState,
} from "@/lib/services/pdtp/instrument-links-contract"

export const ALL_WORKSITES_LABEL = "Todas las faenas"

/**
 * ¿Quien mira puede vincular «todas las faenas»? El servidor lo exige (alcance global) y manda
 * `canLinkAllWorksites` en los payloads de lectura. Mientras el campo no esté en el tipo del
 * contrato se lee así; ausente se asume que sí y el servidor sigue siendo quien rechaza.
 */
export function canLinkAllOf(data: object | null | undefined): boolean {
  return (data as { canLinkAllWorksites?: boolean } | null | undefined)?.canLinkAllWorksites !== false
}

/**
 * La faena propia de un instrumento que pertenece a una sola (un plan de emergencia), cuando el
 * servidor la manda en `ownWorksite`. Acepta `{ id, name }` o `{ worksiteId, worksiteName }`; sin ella
 * (o mientras el campo no exista) devuelve `null` y el formulario se comporta como siempre.
 */
export function ownWorksiteOf(data: object | null | undefined): { id: string; name: string } | null {
  const raw = (data as { ownWorksite?: unknown } | null | undefined)?.ownWorksite
  if (!raw || typeof raw !== "object") return null
  const record = raw as Record<string, unknown>
  const id = typeof record.id === "string" ? record.id : typeof record.worksiteId === "string" ? record.worksiteId : null
  const name = typeof record.name === "string" ? record.name : typeof record.worksiteName === "string" ? record.worksiteName : null
  return id && name ? { id, name } : null
}

/** Quita la puntuación final de una frase para poder seguirla con «:» sin que quede «.:». */
export function withoutTrailingPunctuation(text: string): string {
  return text.replace(/[\s.:;,]+$/, "")
}

/** «Vinculado en todas las faenas» / «Vinculado en Biodiversa»: el alcance de lo que se acaba de hacer. */
export function linkedScopeText(worksiteName: string | null): string {
  return worksiteName ? `Vinculado en ${worksiteName}` : "Vinculado en todas las faenas"
}

export function programLabel(year: number, version: number): string {
  return `${year} · v${version}`
}

export function lowerKind(label: string): string {
  return label.toLocaleLowerCase("es-CL")
}

/** «CUR-012 · Inducción»; sin código, sólo el nombre. */
export function instrumentHeading(instrument: Pick<PdtpInstrumentSummary, "code" | "name">): string {
  return instrument.code ? `${instrument.code} · ${instrument.name}` : instrument.name
}

/** La faena de un vínculo, dicha como la persona la entiende. */
export function worksiteScopeLabel(name: string | null | undefined): string {
  return name ?? ALL_WORKSITES_LABEL
}

/** Faenas donde el instrumento rige: `null` = corporativo. */
export function instrumentWorksitesText(names: string[] | null): string | null {
  if (names === null) return ALL_WORKSITES_LABEL
  if (names.length === 0) return null
  if (names.length <= 2) return names.join(" y ")
  return `${names.length} faenas`
}

/** «Desde 21-12-2026» o «Del 21-12-2026 al 30-12-2026» (fechas con valor legal: absolutas, TB7). */
export function validityLabel(validFrom: string, validUntil: string | null): string {
  if (!validUntil) return `Desde ${formatDate(validFrom)}`
  return `Del ${formatDate(validFrom)} al ${formatDate(validUntil)}`
}

export const LINK_ORIGIN_LABELS: Record<PdtpLinkOrigin, string> = {
  manual: "Vinculada a mano",
  batch: "Vinculada en lote",
  copy: "Copiada del programa anterior",
  revision: "Heredada de la revisión anterior",
  legacy_migration: "Migrada del cableado anterior",
}

export function instrumentStatusVariant(status: PdtpInstrumentStatus): "success" | "warning" | "neutral" {
  if (status === "usable") return "success"
  if (status === "draft") return "warning"
  return "neutral"
}

/**
 * El estado que le corresponde a un vínculo visto desde el instrumento: si el instrumento ya
 * puede acreditar, el vínculo está configurado; si no, falta habilitarlo.
 */
export function linkStateOfInstrument(status: PdtpInstrumentStatus): PdtpLinkState {
  return status === "usable" ? "configured" : "pending_enablement"
}

export function kindKey(kind: Pick<PdtpInstrumentKind, "sourceType" | "eventType">): string {
  return `${kind.sourceType}:${kind.eventType}`
}

/** La clase de un instrumento ya resuelto, para pasarla a un selector sin pedirla al servidor. */
export function kindOfInstrument(instrument: PdtpInstrumentSummary): PdtpInstrumentKind {
  return {
    sourceType: instrument.ref.sourceType,
    eventType: instrument.ref.eventType,
    label: instrument.kindLabel,
    eventLabel: instrument.eventLabel,
  }
}

/** «Pídeselo a Jefatura de Prevención o Prevencionista». */
export function askRolesText(roleLabels: readonly string[]): string {
  return roleLabels.length > 0
    ? `Pídeselo a ${roleLabels.join(" o ")}`
    : "Pídeselo a quien administra este módulo"
}

/**
 * «Se imputará a …»: lo que va a pasar al confirmar, dicho en una frase para que la persona lo
 * lea antes de pulsar «Vincular». Nombra la actividad, la faena y cuándo acredita.
 */
export function linkImputationText(input: {
  activityLabel: string
  worksiteName: string | null
  eventLabel: string | null
}): string {
  const where = input.worksiteName ? `la faena ${input.worksiteName}` : "todas las faenas del programa"
  const when = input.eventLabel ? ` Acreditará la actividad ${input.eventLabel}.` : ""
  return `Se imputará a ${input.activityLabel}, en ${where}.${when}`
}

/**
 * Los rótulos de la reconciliación, copiados de `link-reconciliation.ts`: ese módulo es de
 * servidor (importa la base de datos) y un componente cliente sólo puede importarle tipos. El
 * `Record` completo hace que un estado nuevo en el servicio no compile sin su rótulo aquí.
 */
export const RECONCILIATION_STATUS_LABELS: Record<PdtpReconciliationStatus, string> = {
  eligible: "Se puede contar",
  closed_period: "Período cerrado",
  already_counted: "Ya cuenta",
  other_version: "Otra versión del programa",
  out_of_scope: "Fuera de tu alcance",
}

/** De lo que se puede hacer algo a lo que sólo se informa. */
export const RECONCILIATION_STATUS_ORDER: readonly PdtpReconciliationStatus[] = [
  "eligible",
  "already_counted",
  "closed_period",
  "other_version",
  "out_of_scope",
]

/** Qué significa cada estado, en una frase: el rótulo solo no dice por qué no se cuenta. */
export const RECONCILIATION_STATUS_HINTS: Record<PdtpReconciliationStatus, string> = {
  eligible: "Pasó dentro de la vigencia del vínculo y todavía no cuenta para esta actividad.",
  closed_period: "Su mes ya tiene informe cerrado: nunca se modifica.",
  already_counted: "La actividad ya tiene este registro.",
  other_version: "Pertenece a otra versión del programa; lo cuenta el vínculo de esa versión.",
  out_of_scope: "Está en una faena fuera de tu alcance; sólo se cuenta, sin mostrar más.",
}
