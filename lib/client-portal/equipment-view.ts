/**
 * Lo que un mandante ve de un equipo. Módulo puro: lo usan el servicio, el portal y la pantalla de Chome que muestra lo
 * mismo que ve el mandante.
 *
 * `PortalEquipment` es la lista blanca de lo que sale a otra empresa. No lleva folios, motivos, observaciones, talleres,
 * nombres de personas ni costos: agregar un campo aquí es decidir mostrárselo al mandante.
 */
import type { PortalBlock } from "@/lib/client-portal/blocks"
import { civilDaysBetween, expiryState, type ExpiryStatus } from "@/lib/expiry"
import type { MantEquipmentStatus, MantUnit } from "@/lib/mantencion/types"

/** Los documentos de circulación que se muestran, en el orden de la tabla. */
export const PORTAL_DOCUMENTS = ["Permiso de circulación", "Revisión técnica", "SOAP"] as const
export type PortalDocumentType = (typeof PORTAL_DOCUMENTS)[number]

export interface PortalDocument {
  type: PortalDocumentType
  /** Null = no le corresponde: el equipo no tiene patente. */
  status: ExpiryStatus | null
}

export type PortalMaintenanceState = "vencida" | "proxima" | "al_dia" | "sin_informacion"

export interface PortalMaintenance {
  state: PortalMaintenanceState
  unit: MantUnit | null
  last: { date: string; reading: number } | null
  /** Lectura en que toca la próxima y cuánto falta (≤ 0 = pasada). */
  next: { reading: number; remaining: number } | null
}

export interface PortalWorkshop {
  /** Null = se sabe que está en taller, pero no por qué tipo de trabajo. */
  kind: "mantencion" | "reparacion" | null
  /** Día en que entró (`YYYY-MM-DD`), si se conoce. */
  since: string | null
  days: number | null
}

export interface PortalEquipment {
  id: string
  code: string | null
  /** Null = sin patente. */
  plate: string | null
  typeName: string
  brandModel: string | null
  year: number | null
  clientId: string
  contractId: string
  contractName: string
  worksiteName: string | null
  /** Null = operativo. */
  workshop: PortalWorkshop | null
  documents: PortalDocument[]
  maintenance: PortalMaintenance
  /** Preventivas ya hechas, la más reciente primero. */
  preventives: Array<{ date: string; reading: number }>
}

export const MAINTENANCE_LABEL: Record<PortalMaintenanceState, string> = {
  vencida: "Vencida",
  proxima: "Próxima",
  al_dia: "Al día",
  sin_informacion: "Sin información",
}

/**
 * Estado de la preventiva en palabras del mandante. «Sin pauta», «sin lecturas» y «sin preventiva» son tres pendientes
 * distintos de Chome; para quien mira de afuera significan lo mismo: no hay con qué decir cuándo toca.
 */
export function portalMaintenance(status: MantEquipmentStatus | null, unit: MantUnit | null): PortalMaintenance {
  const last = status?.lastPreventive ? { date: status.lastPreventive.date, reading: status.lastPreventive.reading } : null
  const known = status?.state === "vencida" || status?.state === "proxima" || status?.state === "al_dia"
  if (!status || !known) return { state: "sin_informacion", unit, last, next: null }
  return {
    state: status.state as PortalMaintenanceState,
    unit,
    last,
    next: status.nextReading !== null && status.remaining !== null ? { reading: status.nextReading, remaining: status.remaining } : null,
  }
}

/**
 * Los tres documentos con su vigencia. Un equipo sin patente no circula: si tampoco tiene fecha, el documento no le
 * corresponde, y decirle al mandante «sin información» sonaría a incumplimiento.
 */
export function portalDocuments(
  expiries: ReadonlyArray<{ documentType: string; expiresAt: string }>,
  options: { hasPlate: boolean; today: string; warningDays: number },
): PortalDocument[] {
  const byType = new Map(expiries.map((entry) => [entry.documentType, entry.expiresAt]))
  return PORTAL_DOCUMENTS.map((type) => {
    const expiresAt = byType.get(type) ?? null
    if (!expiresAt && !options.hasPlate) return { type, status: null }
    return { type, status: expiryState(expiresAt, options.today, options.warningDays) }
  })
}

/** Taller según las OT y correctivas abiertas y, si no hay, según el estado del equipo y desde cuándo lo tiene. */
export function portalWorkshop(input: {
  /** Taller que calcula Mantención (`FleetRow.workshop`). */
  open: { entryDate: string | null; daysStopped: number | null } | null
  operationalStatus: string
  /** Desde cuándo está en ese estado. */
  statusSince: string | null
  today: string
}): PortalWorkshop | null {
  const kind = input.operationalStatus === "mantencion" || input.operationalStatus === "reparacion" ? input.operationalStatus : null
  if (input.open) return { kind, since: input.open.entryDate, days: input.open.daysStopped }
  if (!kind) return null
  return { kind, since: input.statusSince, days: input.statusSince ? Math.max(0, civilDaysBetween(input.statusSince, input.today)) : null }
}

export function workshopText(workshop: PortalWorkshop): string {
  return workshop.kind === "mantencion" ? "En mantención" : workshop.kind === "reparacion" ? "En reparación" : "En taller"
}

export const hasExpiredDocument = (equipment: PortalEquipment) =>
  equipment.documents.some((document) => document.status?.state === "vencido")

/**
 * Deja en cada equipo sólo los bloques que el mandante ve. Se aplica al leer y no al pintar: lo que viaja al navegador se
 * puede leer aunque la pantalla no lo muestre.
 */
export function withVisibleBlocks(item: PortalEquipment, blocks: readonly PortalBlock[]): PortalEquipment {
  return {
    ...item,
    documents: blocks.includes("documentos") ? item.documents : [],
    ...(!blocks.includes("mantencion") && { maintenance: { state: "sin_informacion" as const, unit: null, last: null, next: null }, preventives: [] }),
  }
}

/** Los filtros que tienen sentido con esos bloques. */
export const filtersFor = (blocks: readonly PortalBlock[]): EquipmentFilter[] => EQUIPMENT_FILTERS.filter((filter) =>
  (filter !== "documentos" || blocks.includes("documentos")) && (filter !== "preventiva" || blocks.includes("mantencion")))

export const EQUIPMENT_FILTERS = ["todos", "taller", "documentos", "preventiva"] as const
export type EquipmentFilter = (typeof EQUIPMENT_FILTERS)[number]

export const EQUIPMENT_FILTER_LABEL: Record<EquipmentFilter, string> = {
  todos: "Todos",
  taller: "En taller",
  documentos: "Documentos vencidos",
  preventiva: "Preventiva vencida",
}

export function matchesEquipmentFilter(equipment: PortalEquipment, filter: EquipmentFilter): boolean {
  if (filter === "taller") return equipment.workshop !== null
  if (filter === "documentos") return hasExpiredDocument(equipment)
  if (filter === "preventiva") return equipment.maintenance.state === "vencida"
  return true
}

export function countEquipment(items: readonly PortalEquipment[]): Record<EquipmentFilter, number> {
  return Object.fromEntries(EQUIPMENT_FILTERS.map((filter) => [
    filter, items.filter((item) => matchesEquipmentFilter(item, filter)).length,
  ])) as Record<EquipmentFilter, number>
}

const label = (equipment: PortalEquipment) => equipment.code ?? equipment.plate ?? ""

/** Primero lo que está fuera de servicio y lo vencido; después, por código. */
export function sortEquipment(items: readonly PortalEquipment[]): PortalEquipment[] {
  const rank = (item: PortalEquipment) =>
    item.workshop ? 0 : hasExpiredDocument(item) ? 1 : item.maintenance.state === "vencida" ? 2 : 3
  return [...items].sort((a, b) => rank(a) - rank(b) || label(a).localeCompare(label(b), "es", { numeric: true }))
}
