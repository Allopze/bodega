import { chileDateParts } from "@/lib/utils"
export const COMMITTEE_STATUS_LABELS: Record<string, string> = {
  active: "Vigente",
  dissolved: "Disuelto",
  expired: "Mandato vencido",
}

export const REPRESENTATION_LABELS: Record<string, string> = {
  company: "Representante de la empresa",
  workers: "Representante de las personas trabajadoras",
}

export const SEAT_LABELS: Record<string, string> = {
  titular: "Titular",
  suplente: "Suplente",
}

export const MEMBER_ROLE_LABELS: Record<string, string> = {
  presidente: "Presidente",
  secretario: "Secretario",
  integrante: "Integrante",
}

export const MEMBER_STATUS_LABELS: Record<string, string> = {
  active: "Activo",
  replaced: "Reemplazado",
  resigned: "Renunció",
}

/* Sin `held`: el CHECK ya no lo admite. La sesión va de convocada a acta
 * cerrada, o se cancela. */
export const COMMITTEE_MEETING_STATUS_LABELS: Record<string, string> = {
  scheduled: "Convocada",
  closed: "Acta cerrada",
  cancelled: "Cancelada",
}

export const MEETING_TYPE_LABELS: Record<string, string> = {
  ordinary: "Ordinaria",
  extraordinary: "Extraordinaria",
}

export const MANAGEMENT_REVIEW_STATUS_LABELS: Record<string, string> = {
  draft: "En preparación",
  closed: "Cerrada",
}

export function committeeStatusBadgeVariant(status: string): "success" | "warning" | "outline" {
  if (status === "active") return "success"
  if (status === "expired") return "warning"
  return "outline"
}

export interface CommitteeMemberRow {
  id: string
  representation: string
  seat: string
  role: string | null
  status: string
  /** `workers.sex` de la persona; `null` o ausente = nadie lo registró. */
  sex?: string | null
}

export interface ParityIssue {
  kind: "no_titulars" | "parity_mismatch" | "missing_role" | "duplicate_role"
    | "incomplete_legal_composition" | "missing_substitutes" | "gender_parity"
  detail: string
}

/**
 * Composición legal del CPHS según el **DS 44** (que incorporó esta materia y
 * derogó el DS 54 desde el 1 de febrero de 2025): tres representantes titulares
 * del empleador, tres de las personas trabajadoras, y un suplente por titular.
 */
export const CPHS_TITULARS_PER_REPRESENTATION = 3

export interface CommitteeCompositionAssessment {
  /** Compatibilidad: `valid` sigue significando "sin ningún hallazgo". */
  valid: boolean
  issues: ParityIssue[]
  /** El comité alcanza la composición reglamentaria completa (3+3 con suplentes). */
  legalCompositionComplete: boolean
  /** Hay paridad y al menos un titular: puede sesionar aunque falten cupos. */
  sessionQuorumValid: boolean
  /** Faltan integrantes respecto de la composición legal: hay que reemplazar. */
  vacanciesPendingReplacement: boolean
}

/**
 * Evalúa la composición del comité en TRES dimensiones que la ley distingue y
 * que antes se resolvían con una sola bandera de paridad:
 *
 * 1. **Composición legal** (DS 44): 3 titulares por representación y un suplente
 *    por titular. Un comité constituido con 1+1 y sin suplentes NO está
 *    legalmente constituido, aunque sea paritario.
 * 2. **Quórum de funcionamiento**: basta representación de ambas partes, así que
 *    un comité con vacancias sobrevinientes SIGUE pudiendo sesionar. Bloquearlo
 *    empujaría a registrar las sesiones fuera del sistema.
 * 3. **Vacancias pendientes**: faltan cupos respecto de la composición legal y
 *    corresponde iniciar el reemplazo.
 *
 * Un comité correctamente constituido que pierde un integrante queda con
 * `legalCompositionComplete = false`, `sessionQuorumValid = true` y
 * `vacanciesPendingReplacement = true`: incumplimiento visible, operación viva.
 */
/** Prefijo con que la certificación distingue «Verificar» de «No cumple». */
export const VERIFY_DETAIL_PREFIX = "Verificar:"

const GENDER_PARITY_RULE = "Art. 29 DS 44: paridad de género en los titulares."

/**
 * Texto para mostrar: «Verificar:» es la marca interna con que la certificación
 * distingue el estado; quien lee no la necesita. Se quita en cualquier posición
 * (el detalle de «Composición» junta varios hallazgos con un espacio) y la
 * frase que seguía a la marca arranca con mayúscula.
 */
export function parityIssueMessage(detail: string): string {
  if (!detail.includes(VERIFY_DETAIL_PREFIX)) return detail
  return detail
    .split(VERIFY_DETAIL_PREFIX)
    .map((part, index) => {
      const text = part.replace(/\s+/g, " ").trim()
      return index === 0 ? text : text.charAt(0).toLocaleUpperCase("es-CL") + text.slice(1)
    })
    .filter(Boolean)
    .join(" ")
}

export function assessCommitteeParity(
  members: CommitteeMemberRow[],
  options: { parityNote?: string | null } = {},
): CommitteeCompositionAssessment {
  const active = members.filter((member) => member.status === "active")
  const titulars = active.filter((member) => member.seat === "titular")
  const substitutes = active.filter((member) => member.seat === "suplente")
  const companyTitulars = titulars.filter((member) => member.representation === "company").length
  const workerTitulars = titulars.filter((member) => member.representation === "workers").length
  const companySubstitutes = substitutes.filter((member) => member.representation === "company").length
  const workerSubstitutes = substitutes.filter((member) => member.representation === "workers").length
  const issues: ParityIssue[] = []

  if (titulars.length === 0) {
    issues.push({ kind: "no_titulars", detail: "El comité no tiene integrantes titulares activos." })
  } else if (companyTitulars !== workerTitulars) {
    issues.push({
      kind: "parity_mismatch",
      detail: `El comité no es paritario: ${companyTitulars} titular(es) de la empresa contra ${workerTitulars} de las personas trabajadoras.`,
    })
  }

  const expected = CPHS_TITULARS_PER_REPRESENTATION
  const titularsComplete = companyTitulars === expected && workerTitulars === expected
  if (titulars.length > 0 && !titularsComplete) {
    issues.push({
      kind: "incomplete_legal_composition",
      detail: `La composición legal exige ${expected} titulares por representación (DS 44); hay ${companyTitulars} de la empresa y ${workerTitulars} de las personas trabajadoras.`,
    })
  }

  const substitutesComplete = companySubstitutes >= companyTitulars && workerSubstitutes >= workerTitulars
  if (titulars.length > 0 && !substitutesComplete) {
    issues.push({
      kind: "missing_substitutes",
      detail: `Falta un suplente por cada titular: ${companySubstitutes} suplente(s) de la empresa para ${companyTitulars} titular(es), y ${workerSubstitutes} para ${workerTitulars}.`,
    })
  }

  // Paridad de género (art. 29 DS 44): sobre los titulares de las personas
  // trabajadoras. El alcance exacto no está verificado, por eso el texto lo
  // dice y, sin dato de sexo, el resultado es «Verificar» y no «Cumple». Una
  // justificación registrada (`parityNote`) cierra el hallazgo.
  const workerTitularRows = titulars.filter((member) => member.representation === "workers")
  const genderJustified = Boolean(options.parityNote?.trim())
  if (workerTitularRows.length > 0 && !genderJustified) {
    const hasMale = workerTitularRows.some((member) => member.sex === "male")
    const hasFemale = workerTitularRows.some((member) => member.sex === "female")
    const missingSex = workerTitularRows.some((member) => !member.sex)
    if (!(hasMale && hasFemale)) {
      issues.push({
        kind: "gender_parity",
        detail: missingSex
          ? `${VERIFY_DETAIL_PREFIX} falta el sexo registrado de al menos un titular de las personas trabajadoras. ${GENDER_PARITY_RULE}`
          : `${VERIFY_DETAIL_PREFIX} entre los titulares de las personas trabajadoras no hay al menos un hombre y una mujer. ${GENDER_PARITY_RULE}`,
      })
    }
  }

  for (const role of ["presidente", "secretario"] as const) {
    const holders = active.filter((member) => member.role === role)
    if (holders.length === 0) {
      issues.push({ kind: "missing_role", detail: `El comité no tiene ${role} designado.` })
    } else if (holders.length > 1) {
      issues.push({ kind: "duplicate_role", detail: `El comité tiene ${holders.length} personas designadas como ${role}.` })
    }
  }

  const legalCompositionComplete = titularsComplete && substitutesComplete
  return {
    valid: issues.length === 0,
    issues,
    legalCompositionComplete,
    // Sesiona con ambas representaciones presentes en el padrón, aunque falten
    // cupos: es la diferencia entre "no puede funcionar" y "debe recomponerse".
    sessionQuorumValid: companyTitulars > 0 && workerTitulars > 0,
    vacanciesPendingReplacement: titulars.length > 0 && !legalCompositionComplete,
  }
}

/**
 * Quórum del comité. La regla proviene del DS 54 art. 17, cuya materia quedó
 * incorporada al **DS 44** (vigente desde el 1 de febrero de 2025): «El Comité
 * Paritario de Higiene y Seguridad
 * podrá funcionar siempre que concurran un representante patronal y un
 * representante de los trabajadores».
 *
 * O sea: basta UNO por cada parte. **No hay exigencia de mayoría** — y el mismo
 * artículo lo confirma al resolver la asimetría por la vía de los votos y no del
 * quórum: «cuando a las sesiones no concurran todos los representantes
 * patronales o de los trabajadores, se entenderá que los asistentes disponen de
 * la totalidad de los votos de su respectiva representación».
 *
 * Exigir además mayoría de titulares —como se hizo en una primera pasada, por
 * criterio conservador y sin el texto a la vista— **bloqueaba sesiones que la
 * norma declara válidas**: un comité de 3+3 que junta 1+1, que es el caso
 * corriente, no habría podido cerrar acta. Un guard más estricto que la ley no
 * es más seguro: impide operar y empuja a registrar fuera del sistema.
 *
 * `required`/`effective` se conservan porque el acta los informa, pero **no
 * deciden** el quórum: lo decide `missingRepresentations`.
 *
 * El quórum se calcula sobre INTEGRANTES, no sobre filas de asistencia: un
 * invitado nunca lo altera. Un suplente presente cubre al titular ausente de su
 * misma representación, que es la razón de existir de la suplencia.
 */
export function assessQuorum(args: {
  members: CommitteeMemberRow[]
  attendedMemberIds: string[]
}): {
  reached: boolean
  required: number
  effective: number
  /** Representaciones sin ningún presente efectivo, para poder nombrarlas. */
  missingRepresentations: Array<"company" | "workers">
} {
  const active = args.members.filter((member) => member.status === "active")
  const titulars = active.filter((member) => member.seat === "titular")
  const attended = new Set(args.attendedMemberIds)
  const required = Math.ceil(titulars.length / 2)

  let effective = 0
  const missingRepresentations: Array<"company" | "workers"> = []
  for (const representation of ["company", "workers"] as const) {
    const ownTitulars = titulars.filter((member) => member.representation === representation)
    const presentTitulars = ownTitulars.filter((member) => attended.has(member.id)).length
    const presentSubstitutes = active.filter((member) =>
      member.seat === "suplente" && member.representation === representation && attended.has(member.id)).length
    const covered = presentTitulars + Math.min(ownTitulars.length - presentTitulars, presentSubstitutes)
    if (covered === 0) missingRepresentations.push(representation)
    effective += covered
  }

  return {
    // Concurriendo un representante de cada parte, el comité sesiona (regla del
    // DS 54 art. 17, hoy incorporada al DS 44).
    // `effective >= required` (mayoría) queda deliberadamente FUERA de la condición.
    reached: titulars.length > 0 && missingRepresentations.length === 0,
    required,
    effective,
    missingRepresentations,
  }
}

export interface MeetingCadenceStatus {
  /** Meses calendario transcurridos sin sesión cerrada. */
  monthsWithoutMeeting: number
  overdue: boolean
}

/**
 * El comité sesiona al menos una vez al mes. Sin sesión cerrada en el mes en
 * curso ni en el anterior, la cadencia se reporta vencida.
 */
export function assessMeetingCadence(lastClosedMeetingAt: string | null, asOf: string): MeetingCadenceStatus {
  if (!lastClosedMeetingAt) return { monthsWithoutMeeting: Number.POSITIVE_INFINITY, overdue: true }
  // Meses del calendario CHILENO. Con `getUTC*` una sesión del 1 de febrero a
  // las 21:00 de Chile se contaba como de febrero UTC y una evaluación del 31 de
  // marzo a las 21:00 como de abril: daba 2 meses y emitía un aviso falso de
  // "el comité no sesiona hace dos meses o más" con el comité al día.
  const last = chileDateParts(lastClosedMeetingAt)
  const now = chileDateParts(asOf)
  const months = (now.year - last.year) * 12 + (now.month - last.month)
  return { monthsWithoutMeeting: months, overdue: months >= 2 }
}

/** Un mandato vencido invalida al comité aunque su estado siga en `active`. */
export function isMandateExpired(mandateEndsOn: string, asOf: string) {
  return mandateEndsOn < asOf
}

/* ── Funciones del comité (art. 47 DS 44) ─────────────────────────────────────
 * La skill de prevención respalda que el comité investiga los accidentes y
 * decide si hubo negligencia inexcusable (art. 47; FUF 38). El resto de la
 * enumeración del artículo no está respaldado con su texto: va rotulada
 * «Verificar» hasta contrastarla con LeyChile.
 */
export interface CommitteeFunction {
  key: string
  label: string
  description: string
  /** Pantalla donde se ejerce; `{committeeId}` se reemplaza al armar el enlace. */
  href: string
  hrefLabel: string
}

export const COMMITTEE_FUNCTIONS: readonly CommitteeFunction[] = [
  {
    key: "investigar",
    label: "Investigar los accidentes y enfermedades profesionales",
    description: "Participa en la investigación con la metodología que indique el organismo administrador.",
    href: "/prevencion/incidentes",
    hrefLabel: "Ir a Incidentes",
  },
  {
    key: "negligencia",
    label: "Decidir si hubo negligencia inexcusable",
    description: "El pronunciamiento queda como acuerdo del acta, con su decisión y observaciones.",
    href: "/prevencion/cphs/{committeeId}#sesiones",
    hrefLabel: "Registrar en un acta",
  },
  {
    key: "epp",
    label: "Asesorar en el uso de los elementos de protección personal",
    description: "Revisa la entrega y el uso de EPP de la faena.",
    href: "/prevencion/epp-preventivo",
    hrefLabel: "Ir a EPP preventivo",
  },
  {
    key: "vigilar",
    label: "Vigilar el cumplimiento de las medidas de prevención",
    description: "Origina inspecciones y sigue los acuerdos hasta su cierre.",
    href: "/prevencion/inspecciones",
    hrefLabel: "Ir a Inspecciones",
  },
  {
    key: "medidas",
    label: "Indicar medidas de prevención y seguridad",
    description: "Los acuerdos con responsable y plazo se derivan a acciones correctivas.",
    href: "/prevencion/capa",
    hrefLabel: "Ir a Acciones correctivas",
  },
  {
    key: "capacitacion",
    label: "Promover la capacitación de las personas trabajadoras",
    description: "Revisa que los cursos del programa se cumplan.",
    href: "/prevencion/capacitacion",
    hrefLabel: "Ir a Capacitación",
  },
]

export const COMMITTEE_FUNCTIONS_BASIS = "Art. 47 DS 44."

/** Pronunciamiento del comité sobre negligencia inexcusable (art. 47): se guarda como acuerdo tipificado del acta. */
export const NEGLIGENCE_AGREEMENT_PREFIX = "[Negligencia inexcusable]"

export const NEGLIGENCE_DECISIONS = ["hubo", "no_hubo", "pendiente"] as const
export type NegligenceDecision = (typeof NEGLIGENCE_DECISIONS)[number]

export const NEGLIGENCE_DECISION_LABELS: Record<NegligenceDecision, string> = {
  hubo: "Hubo negligencia inexcusable",
  no_hubo: "No hubo negligencia inexcusable",
  pendiente: "Pendiente de determinar",
}

export function formatNegligenceAgreement(args: { decision: NegligenceDecision; subject: string; note?: string | null }): string {
  const note = args.note?.trim()
  return `${NEGLIGENCE_AGREEMENT_PREFIX} ${NEGLIGENCE_DECISION_LABELS[args.decision]} · ${args.subject.trim()}${note ? ` · ${note}` : ""}`
}

export function isNegligenceAgreement(description: string): boolean {
  return description.startsWith(NEGLIGENCE_AGREEMENT_PREFIX)
}

/* ── CTL-09: acta firmada al cerrar ───────────────────────────────────────────
 * Las reuniones creadas desde este corte exigen el acta firmada (escaneo o
 * impresa y firmada) al cerrarse. Las anteriores conservan el cierre de antes.
 */
export const CPHS_SIGNED_MINUTES_REQUIRED_FROM = "2026-12-11"

export const CPHS_SIGNED_MINUTES_PATH = /^storage\/cphs-evidence\/[A-Za-z0-9_-]+\.[a-z0-9]+$/

/** `createdAt` es un instante ISO; el corte se mide por día calendario en UTC. */
export function meetingRequiresSignedMinutes(createdAt: string): boolean {
  return createdAt.slice(0, 10) >= CPHS_SIGNED_MINUTES_REQUIRED_FROM
}

/* ── CTL-11: pronunciamiento ligado al incidente ──────────────────────────── */

const INCIDENT_TRIGGER_REF = /^incident:(.+)$/

/** Id del incidente que gatilló la reunión (`triggerRef` = `incident:<id>`), o `null`. */
export function incidentIdFromTriggerRef(triggerRef: string | null | undefined): string | null {
  const match = triggerRef ? INCIDENT_TRIGGER_REF.exec(triggerRef.trim()) : null
  return match?.[1]?.trim() || null
}

/* ── CTL-06: mandato del comité ───────────────────────────────────────────────
 * La skill de prevención dice «Mandato de 2 años» (§7.16) sin citar el artículo:
 * el artículo exacto queda por verificar en LeyChile.
 */
export const CPHS_MANDATE_MONTHS = 24
export const CPHS_MANDATE_BASIS = "El mandato dura 2 años."

export const ELECTION_MODALITIES = ["presencial", "electronica", "mixta"] as const
export type ElectionModality = (typeof ELECTION_MODALITIES)[number]
export const ELECTION_MODALITY_LABELS: Record<ElectionModality, string> = {
  presencial: "Presencial",
  electronica: "Electrónica",
  mixta: "Mixta",
}

/** Anticipación mínima de la convocatoria a elección (arts. 26-27 DS 44, §7.16 de la skill). */
export const ELECTION_CONVENING_DAYS = 15
