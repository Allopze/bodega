// Reusa el addMonths con clamping de fin de mes: la versión local con
// setUTCMonth desbordaba (31 ene + 1 mes → 3 mar) y retrasaba días la
// detección de EPP vencido.
import { addDaysToPlainDate, addMonths } from "@/lib/utils"

export const EPP_REQUIREMENT_SCOPE_LABELS: Record<string, string> = {
  global: "Toda la organización",
  worksite: "Faena",
  position: "Cargo",
  // Se conserva sólo para rotular filas históricas: ver EPP_REQUIREMENT_INPUT_SCOPES.
  task: "Tarea",
}

/**
 * Alcances que se pueden crear. `"task"` queda fuera porque
 * `requirementApplies` lo descarta y el requisito no aplicaría a nadie: el
 * `requirementSchema` del servicio usa esta misma lista, así que el formulario
 * y la validación no pueden divergir (antes la UI lo filtraba por su cuenta y
 * el servidor lo aceptaba).
 */
export const EPP_REQUIREMENT_INPUT_SCOPES = ["global", "worksite", "position"] as const

/**
 * Condición única del alta de requisito, compartida por el header de la página
 * y el estado vacío: además de `prevention:epp:manage` hace falta un tipo de EPP
 * y, para quien sólo puede declarar por faena (sin alcance total, ver
 * `requireRequirementScope`), al menos una faena en su alcance.
 */
export function canCreateEppRequirement({ canManage, eppTypes, worksites, allowOrgWideScopes }: {
  canManage: boolean
  eppTypes: readonly unknown[]
  worksites: readonly unknown[]
  allowOrgWideScopes: boolean
}): boolean {
  return canManage && eppTypes.length > 0 && (allowOrgWideScopes || worksites.length > 0)
}

/** Un alcance persistido que el cálculo no sabe evaluar todavía. */
export function isEvaluableScope(scopeType: string): boolean {
  return (EPP_REQUIREMENT_INPUT_SCOPES as readonly string[]).includes(scopeType)
}

/**
 * PER-08: «Bloqueante» prometía impedir la asignación y ninguna asignación
 * consulta la brecha, así que se rotula por lo que sí hace: marca la brecha
 * como algo que hay que regularizar. El valor guardado sigue siendo
 * `blocking` / `warning`.
 */
export const EPP_ENFORCEMENT_LABELS: Record<"blocking" | "warning", string> = {
  blocking: "Exige regularizar",
  warning: "Advertencia",
}

/** Etiqueta de un valor guardado de exigibilidad (cualquier valor desconocido se trata como advertencia). */
export function eppEnforcementLabel(value: string): string {
  return value === "blocking" ? EPP_ENFORCEMENT_LABELS.blocking : EPP_ENFORCEMENT_LABELS.warning
}

/**
 * PER-21: plazo sugerido para las CAPA que abre «Escalar brechas». No es un
 * plazo legal: es una sugerencia de la plataforma [BP] que la persona puede
 * cambiar antes de confirmar.
 */
export const EPP_CAPA_SUGGESTED_DAYS = 15

export function suggestedEppCapaDate(today: string): string {
  return addDaysToPlainDate(today, EPP_CAPA_SUGGESTED_DAYS)
}

export const EPP_GAP_TYPE_LABELS: Record<"missing" | "expired", string> = {
  missing: "Nunca entregado",
  expired: "Vencido",
}

export interface EppWorkerRow {
  id: string
  firstName: string
  lastName: string
  /** Texto declarado del cargo («compatibilidad temporal»): sólo se usa si la persona no tiene cargo del catálogo. */
  position: string | null
  /** Cargo del catálogo `worker_positions`. */
  positionId?: string | null
  worksiteId: string
  /** Para agrupar la brecha en pantalla; sin él se muestra el id. */
  worksiteName?: string | null
  isActive: boolean
}

export interface EppRequirementRow {
  id: string
  eppTypeId: string
  eppTypeLabel: string
  scopeType: string
  scopeValue: string | null
  /** PER-08: cargo del catálogo al que aplica. Los requisitos antiguos por texto no lo tienen. */
  positionId?: string | null
  worksiteId: string | null
  enforcement: string
  reason: string
  isActive: boolean
}

/** Una entrega real del EPP exigido, con la vida útil de la familia entregada (si la declara). */
export interface EppDeliveryRow {
  workerId: string
  eppTypeId: string
  deliveredAt: string
  lifespanMonths: number | null
}

export interface EppCoverageGap {
  workerId: string
  workerName: string
  worksiteId: string
  worksiteName: string
  position: string | null
  eppTypeId: string
  eppTypeLabel: string
  requirementId: string
  enforcement: "blocking" | "warning"
  reason: string
  gapType: "missing" | "expired"
  lastDeliveredAt: string | null
}

function normalize(value: string | null | undefined) {
  return (value ?? "").trim().toLocaleLowerCase("es-CL")
}

/**
 * Mismo criterio de alcance que `requirementApplies` de Capacitación: un
 * requisito por tarea no se resuelve contra la dotación estática, sino al
 * asignar la tarea — mismo diferimiento ya aceptado ahí, no una omisión
 * nueva de esta capacidad.
 */
export function requirementApplies(requirement: EppRequirementRow, worker: EppWorkerRow) {
  if (!requirement.isActive) return false
  switch (requirement.scopeType) {
    case "global":
      return true
    case "worksite":
      return requirement.worksiteId === worker.worksiteId
    case "position": {
      // FR-13: un requisito por cargo puede llevar faena (el prevencionista de
      // una faena lo declara para la suya): entonces no aplica fuera de ella.
      if (requirement.worksiteId && requirement.worksiteId !== worker.worksiteId) return false
      // PER-08: por cargo del catálogo. Si la persona aún no tiene cargo del
      // catálogo, se cae al texto (el nombre del cargo va en `scopeValue`).
      if (requirement.positionId && worker.positionId) return requirement.positionId === worker.positionId
      return normalize(requirement.scopeValue) !== "" && normalize(requirement.scopeValue) === normalize(worker.position)
    }
    default:
      return false
  }
}


/**
 * Cruza dotación activa × requisitos vigentes × entregas reales y devuelve
 * las brechas de cobertura. Se compara contra la entrega más reciente del
 * tipo de EPP exigido: una entrega sin vida útil declarada en la familia se
 * trata como vigente indefinidamente (no genera brecha por vencimiento) — a
 * diferencia del criterio "no comparable ≠ cumple" de higiene, porque la
 * ausencia de vida útil es el estado normal de mucho EPP (cascos, arneses
 * sin fecha fija) y forzar brecha perpetua sería ruido, no protección.
 */
export function computeEppCoverageGaps(args: {
  workers: EppWorkerRow[]
  requirements: EppRequirementRow[]
  deliveries: EppDeliveryRow[]
  asOf: string
}): EppCoverageGap[] {
  const latestByWorkerType = new Map<string, EppDeliveryRow>()
  for (const delivery of args.deliveries) {
    const key = `${delivery.workerId}:${delivery.eppTypeId}`
    const current = latestByWorkerType.get(key)
    if (!current || delivery.deliveredAt > current.deliveredAt) latestByWorkerType.set(key, delivery)
  }

  const gaps: EppCoverageGap[] = []
  for (const worker of args.workers) {
    if (!worker.isActive) continue
    for (const requirement of args.requirements) {
      if (!requirementApplies(requirement, worker)) continue
      const delivery = latestByWorkerType.get(`${worker.id}:${requirement.eppTypeId}`)

      let gapType: "missing" | "expired" | null = null
      if (!delivery) {
        gapType = "missing"
      } else if (delivery.lifespanMonths !== null && addMonths(delivery.deliveredAt.slice(0, 10), delivery.lifespanMonths) < args.asOf) {
        gapType = "expired"
      }
      if (!gapType) continue

      gaps.push({
        workerId: worker.id,
        workerName: `${worker.firstName} ${worker.lastName}`.trim(),
        worksiteId: worker.worksiteId,
        worksiteName: worker.worksiteName ?? worker.worksiteId,
        position: worker.position,
        eppTypeId: requirement.eppTypeId,
        eppTypeLabel: requirement.eppTypeLabel,
        requirementId: requirement.id,
        enforcement: requirement.enforcement === "blocking" ? "blocking" : "warning",
        reason: requirement.reason,
        gapType,
        lastDeliveredAt: delivery?.deliveredAt ?? null,
      })
    }
  }
  return gaps
}

/** Un requisito por cargo que todavía compara texto: hay que pasarlo al cargo del catálogo. */
export function isLegacyPositionRequirement(requirement: { scopeType: string; positionId?: string | null }): boolean {
  return requirement.scopeType === "position" && !requirement.positionId
}

export type EppGapGrouping = "worksite" | "position" | "none"

export const EPP_GAP_GROUPING_LABELS: Record<EppGapGrouping, string> = {
  worksite: "Por faena",
  position: "Por cargo",
  none: "Sin agrupar",
}

export function eppGapGroupLabel(gap: Pick<EppCoverageGap, "worksiteName" | "position">, grouping: EppGapGrouping): string {
  if (grouping === "worksite") return gap.worksiteName
  if (grouping === "position") return gap.position?.trim() || "Sin cargo"
  return ""
}

/**
 * PER-20: ordena las brechas por su grupo (faena o cargo) y por persona, y las
 * corta en páginas de `pageSize` filas. Cada fila lleva `groupStart` con el
 * rótulo y el total de su grupo cuando abre uno nuevo EN ESA PÁGINA, para que
 * una página que arranca a mitad de un grupo repita el encabezado.
 */
export function paginateEppGaps(
  gaps: readonly EppCoverageGap[],
  options: { grouping: EppGapGrouping; page: number; pageSize: number },
): {
  total: number
  totalPages: number
  page: number
  rows: Array<{ gap: EppCoverageGap; groupStart: { label: string; count: number } | null }>
  groupCount: number
} {
  const { grouping, pageSize } = options
  const sorted = [...gaps].sort((a, b) => {
    const byGroup = eppGapGroupLabel(a, grouping).localeCompare(eppGapGroupLabel(b, grouping), "es")
    if (byGroup !== 0) return byGroup
    const byWorker = a.workerName.localeCompare(b.workerName, "es")
    return byWorker !== 0 ? byWorker : a.eppTypeLabel.localeCompare(b.eppTypeLabel, "es")
  })
  const counts = new Map<string, number>()
  for (const gap of sorted) {
    const label = eppGapGroupLabel(gap, grouping)
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const page = Math.min(Math.max(1, options.page), totalPages)
  const slice = sorted.slice((page - 1) * pageSize, page * pageSize)
  let previous: string | null = null
  const rows = slice.map((gap) => {
    const label = eppGapGroupLabel(gap, grouping)
    const opens = grouping !== "none" && label !== previous
    previous = label
    return { gap, groupStart: opens ? { label, count: counts.get(label) ?? 0 } : null }
  })
  return { total: sorted.length, totalPages, page, rows, groupCount: grouping === "none" ? 0 : counts.size }
}

/** Un cargo del catálogo con sus sinónimos, para el selector del requisito. */
export interface EppPositionOption {
  id: string
  name: string
  aliases: string[]
}

function foldKey(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-CL").replace(/\s+/g, " ").trim()
}

/**
 * PER-08 / FR-12: propone el cargo del catálogo equivalente a un texto antiguo.
 * Orden: nombre o sinónimo idéntico; después el que lo contiene o está contenido
 * («Mecánico» ↔ «Mecánico de taller»). Devuelve a lo más `limit` cargos; nunca
 * elige por la persona: el que convierte confirma.
 */
export function suggestPositionsForText(text: string | null | undefined, positions: readonly EppPositionOption[], limit = 5): EppPositionOption[] {
  const key = foldKey(text ?? "")
  if (key.length < 2) return []
  const scored: Array<{ position: EppPositionOption; score: number }> = []
  for (const position of positions) {
    const names = [position.name, ...position.aliases].map(foldKey)
    if (names.includes(key)) { scored.push({ position, score: 0 }); continue }
    if (names.some((name) => name.startsWith(`${key} `) || key.startsWith(`${name} `))) { scored.push({ position, score: 1 }); continue }
    if (names.some((name) => name.includes(key) || key.includes(name))) scored.push({ position, score: 2 })
  }
  return scored
    .sort((a, b) => a.score - b.score || a.position.name.localeCompare(b.position.name, "es"))
    .slice(0, limit)
    .map((entry) => entry.position)
}

/**
 * PER-09 / PER-10: «Marca X · Modelo Y · Cert. Z» de los EPP de una entrega
 * (FUF 16: el registro de entrega identifica marca, modelo y certificación) y
 * si alguno no tiene certificación registrada. Lo que no es EPP no cuenta.
 */
export function eppDeliveryDetails(items: ReadonlyArray<{
  isEpp: boolean | null
  brand: string | null
  model: string | null
  certification: string | null
}>): { details: string | null; missingCertification: boolean } {
  const epp = items.filter((item) => item.isEpp)
  const parts = epp
    .map((item) => [
      item.brand?.trim() ? `Marca ${item.brand.trim()}` : null,
      item.model?.trim() ? `Modelo ${item.model.trim()}` : null,
      item.certification?.trim() ? `Cert. ${item.certification.trim()}` : null,
    ].filter(Boolean).join(" · "))
    .filter((part) => part.length > 0)
  return {
    details: parts.length > 0 ? [...new Set(parts)].join(" / ") : null,
    missingCertification: epp.some((item) => !item.certification?.trim()),
  }
}
