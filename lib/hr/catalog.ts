/**
 * Catálogo de ausencias: nombres, permisos que da la ley y qué es dato de salud.
 *
 * Los plazos salen del Código del Trabajo (arts. 66, 66 bis, 66 ter, 195 y 207 bis), revisados el 2026-12-26.
 * Si la ley cambia, se cambia aquí: nada más los tiene escritos.
 */
import type { AbsenceStatus, AbsenceType, AbsenceUnit, ApproverLevel, HrContractStatus, HrContractType, HrDocumentKind, LegalKind } from "./types"

export const ABSENCE_TYPE_LABELS: Record<AbsenceType, string> = {
  vacaciones: "Vacaciones",
  permiso_con_goce: "Permiso con goce de sueldo",
  permiso_sin_goce: "Permiso sin goce de sueldo",
  licencia_medica: "Licencia médica",
  licencia_maternal: "Licencia maternal",
}

export const ABSENCE_STATUS_LABELS: Record<AbsenceStatus, string> = {
  solicitada: "Por resolver",
  aprobada: "Aprobada",
  rechazada: "Rechazada",
  anulada: "Anulada",
}

export const APPROVER_LEVEL_LABELS: Record<ApproverLevel, string> = {
  jefatura: "Jefatura directa",
  faena: "Administración de contrato",
  rrhh: "Recursos Humanos",
}

export const ABSENCE_UNIT_LABELS: Record<AbsenceUnit, string> = {
  dias: "Días completos",
  medio_dia: "Medio día",
  horas: "Por horas",
}

export const HR_CONTRACT_TYPE_LABELS: Record<HrContractType, string> = {
  indefinido: "Indefinido",
  plazo_fijo: "Plazo fijo",
  otro: "Otro",
}

export const HR_CONTRACT_STATUS_LABELS: Record<HrContractStatus, string> = {
  vigente: "Vigente",
  terminado: "Terminado",
  finiquitado: "Finiquitado",
}

export const HR_DOCUMENT_KIND_LABELS: Record<HrDocumentKind, string> = {
  comprobante_vacaciones: "Comprobante de vacaciones",
  certificado: "Certificado",
  contrato: "Contrato",
  anexo: "Anexo de contrato",
  liquidacion: "Liquidación de sueldo",
  otro: "Otro documento",
}

/** Lo que ve quien no puede saber de qué es una ausencia reservada. */
export const HIDDEN_ABSENCE_LABEL = "Ausente"

export interface LegalKindRule {
  label: string
  /** Artículo del Código del Trabajo; nulo en los que no da la ley. */
  article: string | null
  /** Cuánto dura. Nulo = lo decide quien lo pide. */
  length: { count: number; counting: "corridos" | "habiles" } | { counting: "medio_dia" } | null
  /** La persona elige días sueltos dentro del plazo en vez de tomarlo de corrido. */
  splittable?: { withinDays: number }
  /** Certificado que revisa RR. HH. Nulo = no se pide. */
  certificate: string | null
  /** Días de aviso que pide la ley. Con menos se avisa, no se impide. */
  noticeDays: number | null
  /** La persona lo puede elegir al pedir desde el teléfono. */
  selectable: boolean
}

export const LEGAL_KIND_RULES: Record<LegalKind, LegalKindRule> = {
  muerte_hijo: {
    label: "Muerte de un hijo o hija", article: "66", length: { count: 10, counting: "corridos" },
    certificate: "Certificado de defunción", noticeDays: null, selectable: true,
  },
  muerte_conyuge: {
    label: "Muerte del cónyuge o conviviente civil", article: "66", length: { count: 7, counting: "corridos" },
    certificate: "Certificado de defunción", noticeDays: null, selectable: true,
  },
  muerte_hijo_gestacion: {
    label: "Muerte de un hijo en gestación", article: "66", length: { count: 7, counting: "habiles" },
    certificate: "Certificado de defunción fetal", noticeDays: null, selectable: true,
  },
  muerte_padre_madre_hermano: {
    label: "Muerte de la madre, el padre, una hermana o un hermano", article: "66", length: { count: 4, counting: "habiles" },
    certificate: "Certificado de defunción", noticeDays: null, selectable: true,
  },
  // Talana no distingue el parentesco: queda para lo trasladado, no se ofrece.
  muerte_familiar: {
    label: "Muerte de un familiar", article: "66", length: null, certificate: "Certificado de defunción", noticeDays: null, selectable: false,
  },
  nacimiento: {
    label: "Nacimiento o adopción de un hijo o hija", article: "195", length: { count: 5, counting: "habiles" }, splittable: { withinDays: 30 },
    certificate: "Certificado de nacimiento o resolución de adopción", noticeDays: null, selectable: true,
  },
  matrimonio: {
    label: "Matrimonio o unión civil", article: "207 bis", length: { count: 5, counting: "habiles" },
    certificate: "Certificado de matrimonio o de unión civil", noticeDays: 30, selectable: true,
  },
  examenes_preventivos: {
    label: "Exámenes de medicina preventiva", article: "66 bis", length: { counting: "medio_dia" },
    certificate: "Comprobante del examen", noticeDays: 7, selectable: true,
  },
  vacunacion: {
    label: "Vacunación en una campaña pública", article: "66 ter", length: { counting: "medio_dia" },
    certificate: "Comprobante de vacunación", noticeDays: 2, selectable: true,
  },
  administrativo: { label: "Día administrativo", article: null, length: null, certificate: null, noticeDays: null, selectable: false },
  // Una hora médica, o lo que en Talana trae un motivo médico: se guarda que es de salud, no cuál.
  salud: { label: "Motivo de salud", article: null, length: null, certificate: null, noticeDays: null, selectable: true },
  otro: { label: "Otro motivo", article: null, length: null, certificate: null, noticeDays: null, selectable: true },
}

/** Permiso que da la ley: no se rechaza. RR. HH. revisa el certificado. */
export function isStatutoryKind(kind: LegalKind | null | undefined): boolean {
  return !!kind && LEGAL_KIND_RULES[kind].article !== null
}

const HEALTH_TYPES: ReadonlySet<AbsenceType> = new Set(["licencia_medica", "licencia_maternal"])
const HEALTH_KINDS: ReadonlySet<LegalKind> = new Set(["salud", "examenes_preventivos", "vacunacion", "muerte_hijo_gestacion"])

/** Dato de salud. Manda en qué se guarda y en qué documentos se abren. */
export function isHealthAbsence(absence: { type: AbsenceType; legalKind?: LegalKind | null }): boolean {
  return HEALTH_TYPES.has(absence.type) || (!!absence.legalKind && HEALTH_KINDS.has(absence.legalKind))
}

/**
 * Sin `rrhh:health:view` se muestra «Ausente» y nada más: lo de salud y los permisos que da la ley. Si sólo se ocultara
 * lo de salud, «Ausente» querría decir «salud».
 */
export function isReservedAbsence(absence: { type: AbsenceType; legalKind?: LegalKind | null }): boolean {
  return isHealthAbsence(absence) || isStatutoryKind(absence.legalKind)
}

/** Nombre completo de una ausencia para quien puede saber de qué es. */
export function absenceLabel(absence: { type: AbsenceType; legalKind?: LegalKind | null; vacationBucket?: string | null }): string {
  if (absence.type === "vacaciones") return absence.vacationBucket === "progresivo" ? "Vacaciones, días progresivos" : ABSENCE_TYPE_LABELS.vacaciones
  if (absence.legalKind && absence.legalKind !== "otro") return `Permiso: ${lowerFirst(LEGAL_KIND_RULES[absence.legalKind].label)}`
  return ABSENCE_TYPE_LABELS[absence.type]
}

/** Nombre de una ausencia según lo que puede saber quien mira. */
export function visibleAbsenceLabel(
  absence: { type: AbsenceType; legalKind?: LegalKind | null; vacationBucket?: string | null },
  canSeeHealth: boolean,
): string {
  return !canSeeHealth && isReservedAbsence(absence) ? HIDDEN_ABSENCE_LABEL : absenceLabel(absence)
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1)
}
