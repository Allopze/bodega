/**
 * Interacciones preventivas con externos — etiquetas y reglas puras.
 * Sin I/O: todo lo de acá es testeable sin base de datos.
 */

export const ENGAGEMENT_KIND_LABELS: Record<string, string> = {
  coordinacion: "Coordinación preventiva",
  fiscalizacion: "Fiscalización",
  organismo_administrador: "Visita del organismo administrador",
}

export const ENGAGEMENT_DIRECTION_LABELS: Record<string, string> = {
  received: "Recibida",
  delivered: "Entregada",
}

export const COUNTERPARTY_TYPE_LABELS: Record<string, string> = {
  mandante: "Mandante",
  contratista: "Contratista",
  subcontratista: "Subcontratista",
  otra_empresa_faena: "Otra empresa en la faena",
  direccion_trabajo: "Dirección del Trabajo",
  seremi_salud: "SEREMI de Salud",
  organismo_administrador: "Organismo administrador",
  otro: "Otro",
}

/**
 * Lo que el art. 20 manda informarse mutuamente: riesgos existentes, medidas
 * preventivas y planes de emergencia. Sobre estos tres se mide la reciprocidad.
 */
export const ART20_INFO_TYPES = ["riesgos", "medidas", "plan_emergencia"] as const
export type Art20InfoType = typeof ART20_INFO_TYPES[number]

/**
 * Lo que además se intercambia cuando Chome es contratista de la faena
 * (DS 76 y Reglamento Especial del mandante). La lista exacta la fija el
 * mandante: se ofrece como lista de verificación, no como exigencia del art. 20.
 */
export const CONTRACTOR_INFO_TYPES = ["programa_trabajo", "dotacion", "accidentes"] as const
export type ContractorInfoType = typeof CONTRACTOR_INFO_TYPES[number]

/** Todo lo que puede marcarse como intercambiado en una coordinación. */
export const COORDINATION_INFO_TYPES = [...ART20_INFO_TYPES, ...CONTRACTOR_INFO_TYPES] as const
export type CoordinationInfoType = typeof COORDINATION_INFO_TYPES[number]

export const COORDINATION_INFO_LABELS: Record<CoordinationInfoType, string> = {
  riesgos: "Riesgos laborales existentes",
  medidas: "Medidas preventivas adoptadas",
  plan_emergencia: "Plan de emergencia, catástrofe o desastre",
  programa_trabajo: "Programa de trabajo preventivo",
  dotacion: "Dotación de la faena",
  accidentes: "Accidentes e incidentes ocurridos",
}

/** Misma lista de verificación para la ficha y el formulario: quién debe informar qué. */
export const COORDINATION_CHECKLIST_GROUPS = [
  { key: "art20", title: "Art. 20 DS 44: se informan mutuamente", types: ART20_INFO_TYPES },
  { key: "contratista", title: "Si Chome es contratista de la faena (DS 76)", types: CONTRACTOR_INFO_TYPES },
] as const

export const CONTRACTOR_CHECKLIST_NOTICE = "Confirma en el Reglamento Especial del mandante qué más debe entregarse."

/**
 * Quién prescribe las medidas de una interacción, para rotular la columna
 * (INC-09). «Medidas» a secas no decía de dónde venían.
 */
export function measuresOriginLabel(kind: string, counterpartyType: string): string {
  if (kind === "organismo_administrador") return "Prescritas por el organismo administrador"
  if (kind === "fiscalizacion") {
    if (counterpartyType === "direccion_trabajo") return "Prescritas por la IT"
    if (counterpartyType === "seremi_salud") return "Prescritas por la SEREMI de Salud"
    return "Prescritas en la fiscalización"
  }
  return "Compromisos de la coordinación"
}

export type ComplianceDeadlineState = "overdue" | "soon" | "ok"

/**
 * Alerta del plazo para cumplir lo prescrito. Cerrada la interacción no hay
 * alerta; vencido es vencido; «pronto» son los 7 días corridos que vienen.
 */
export function complianceDeadlineState(input: {
  complianceDueOn: string | null
  closed: boolean
  today: string
  soonDays?: number
}): ComplianceDeadlineState | null {
  if (!input.complianceDueOn || input.closed) return null
  if (input.complianceDueOn < input.today) return "overdue"
  const [y, m, d] = input.today.split("-").map(Number) as [number, number, number]
  const limit = new Date(Date.UTC(y, m - 1, d + (input.soonDays ?? 7))).toISOString().slice(0, 10)
  return input.complianceDueOn <= limit ? "soon" : "ok"
}

export type EngagementExtras = {
  receivedInfoTypes: string[] | null
  inspectorName: string | null
  actDate: string | null
  complianceDueOn: string | null
}

export type EngagementExtrasInput = {
  receivedInfoTypes?: readonly string[] | null
  inspectorName?: string | null
  actDate?: string | null
  complianceDueOn?: string | null
}

/**
 * Lo que 0418 suma al registro —qué se recibió de la contraparte y los datos
 * de la fiscalización— normalizado según el tipo de interacción: una
 * coordinación no lleva acta ni plazo, una fiscalización no lleva «recibido».
 * Devuelve el mensaje de error o los valores a guardar.
 */
export function normalizeEngagementExtras(
  kind: string,
  occurredOn: string,
  raw: EngagementExtrasInput,
): { ok: true; value: EngagementExtras } | { ok: false; message: string } {
  const coordination = kind === "coordinacion"
  const receivedInfoTypes = coordination && raw.receivedInfoTypes?.length ? [...new Set(raw.receivedInfoTypes)] : null
  const inspectorName = !coordination ? raw.inspectorName?.trim() || null : null
  const actDate = !coordination ? raw.actDate || null : null
  const complianceDueOn = !coordination ? raw.complianceDueOn || null : null
  if (actDate && actDate > occurredOn) return { ok: false, message: "La fecha del acta no puede ser posterior a la de la visita." }
  if (complianceDueOn && complianceDueOn < (actDate ?? occurredOn)) {
    return { ok: false, message: "El plazo de cumplimiento no puede ser anterior al acta." }
  }
  return { ok: true, value: { receivedInfoTypes, inspectorName, actDate, complianceDueOn } }
}

export function engagementKindBadgeVariant(kind: string): "info" | "warning" | "default" {
  if (kind === "fiscalizacion") return "warning"
  if (kind === "organismo_administrador") return "info"
  return "default"
}

export interface ReciprocityInput {
  kind: string
  direction: string
  infoTypes?: string[] | null
  /** Lo que se recibió de la contraparte en el mismo encuentro (0418). */
  receivedInfoTypes?: string[] | null
}

export interface ReciprocityAssessment {
  /** Tipos de información (art. 20) que se recibieron de alguna contraparte. */
  received: Art20InfoType[]
  /** Tipos de información (art. 20) que se entregaron a alguna contraparte. */
  delivered: Art20InfoType[]
  /** Recibidos sin su contraparte entregada: la mitad que suele faltar. */
  missingDelivery: Art20InfoType[]
  compliant: boolean
}

/**
 * Qué se entregó y qué se recibió en una coordinación. Un registro anterior a
 * 0418 dice una sola cosa (`infoTypes`) según su dirección; uno nuevo puede
 * decir las dos (`infoTypes` entregado y `receivedInfoTypes` recibido).
 */
export function coordinationExchange(record: ReciprocityInput): { delivered: string[]; received: string[] } {
  if (record.kind !== "coordinacion") return { delivered: [], received: [] }
  const informed = record.infoTypes ?? []
  return {
    delivered: record.direction === "delivered" ? informed : [],
    received: [...(record.direction === "received" ? informed : []), ...(record.receivedInfoTypes ?? [])],
  }
}

export interface ChecklistRow {
  type: CoordinationInfoType
  label: string
  delivered: boolean
  received: boolean
}

/** Lista de verificación de una faena: cada tipo, entregado y recibido (INC-09). */
export function buildCoordinationChecklist(records: readonly ReciprocityInput[]): Array<{
  key: string
  title: string
  rows: ChecklistRow[]
}> {
  const delivered = new Set<string>()
  const received = new Set<string>()
  for (const record of records) {
    const exchange = coordinationExchange(record)
    exchange.delivered.forEach((type) => delivered.add(type))
    exchange.received.forEach((type) => received.add(type))
  }
  return COORDINATION_CHECKLIST_GROUPS.map((group) => ({
    key: group.key,
    title: group.title,
    rows: group.types.map((type) => ({ type, label: COORDINATION_INFO_LABELS[type], delivered: delivered.has(type), received: received.has(type) })),
  }))
}

/**
 * El DS 44 art. 20 es simétrico: *"todas ellas tendrán el deber de coordinar y
 * cooperar... deberán informarse mutuamente de los riesgos laborales
 * existentes, las medidas preventivas adoptadas y de los planes de emergencia"*.
 *
 * En la práctica el mandante exige información y casi nadie registra la que
 * entregó. Una faena que sólo tiene registros `received` no cumple el artículo,
 * y ésta es la función que lo detecta.
 *
 * Sólo mira `coordinacion`: una fiscalización recibida no exige nada a cambio.
 */
export function assessArt20Reciprocity(records: readonly ReciprocityInput[]): ReciprocityAssessment {
  const received = new Set<Art20InfoType>()
  const delivered = new Set<Art20InfoType>()
  const isArt20 = (type: string): type is Art20InfoType => (ART20_INFO_TYPES as readonly string[]).includes(type)

  for (const record of records) {
    const exchange = coordinationExchange(record)
    exchange.delivered.filter(isArt20).forEach((type) => delivered.add(type))
    exchange.received.filter(isArt20).forEach((type) => received.add(type))
  }

  const missingDelivery = ART20_INFO_TYPES.filter((type) => received.has(type) && !delivered.has(type))
  return {
    received: ART20_INFO_TYPES.filter((type) => received.has(type)),
    delivered: ART20_INFO_TYPES.filter((type) => delivered.has(type)),
    missingDelivery,
    // Sin ningún registro no hay incumplimiento que declarar: puede que la
    // faena no comparta centro de trabajo con nadie.
    compliant: missingDelivery.length === 0,
  }
}

/**
 * Identificador estable de cada medida prescrita dentro de una visita.
 *
 * Alimenta `sourceItemId` de CAPA, que tiene índice único junto a `sourceType`:
 * reintentar el registro de la misma medida no duplica la acción correctiva.
 * El `n` debe ser monotónico por orden de creación — si se numerara por índice
 * de arreglo, reordenar las medidas dejaría CAPAs huérfanas apuntando a un
 * número que ahora corresponde a otra medida.
 */
export function engagementMeasureKey(engagementId: string, n: number): string {
  return `${engagementId}:${n}`
}
