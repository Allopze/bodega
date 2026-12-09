/**
 * Evaluación de una carpeta documental exigida por una actividad del PDTP
 * (N°19, "Mantener carpetas de requisitos legales").
 *
 * Puro: recibe los requisitos y los documentos candidatos ya cargados y decide,
 * requisito por requisito, si la faena lo tiene al día. No sabe de base de
 * datos ni de programa; el conector (`legal-folder-connector.ts`) arma la
 * entrada y decide qué hacer con el resultado.
 */

export type LegalFolderRequirement = {
  documentTypeId: string
  documentTypeName: string
  scope: "faena" | "corporativo"
  /** El documento cuenta sólo si es posterior (o del mismo día) al vigente de este tipo. */
  mustFollowDocumentTypeId: string | null
}

export type LegalFolderCandidate = {
  documentId: string
  title: string
  typeId: string
  worksiteId: string | null
  /** Estado del documento (`vigente`, `borrador`, `archivado`…). */
  status: string
  expiresAt: string | null
  /** Versión vigente, si el documento tiene una. */
  currentVersion: {
    id: string
    version: number
    status: string
    /** Día civil desde el que rige: `effectiveFrom`, o el día en que quedó vigente. */
    effectiveDate: string
    checksum: string
  } | null
  /** Hay una versión cargada que todavía no queda vigente (borrador, revisión, aprobada). */
  hasVersionInProgress: boolean
}

/**
 * `vigente`       el requisito se cumple.
 * `desactualizado` hay un documento vigente, pero es anterior al del tipo que
 *                 debe seguir (una carta conductora de un RIOHS anterior).
 * `vencido`       el documento vigente ya venció.
 * `en_tramite`    hay una versión cargada que todavía no queda vigente.
 * `falta`         no hay ningún documento de ese tipo para la faena.
 */
export type LegalFolderItemState = "vigente" | "desactualizado" | "vencido" | "en_tramite" | "falta"

export type LegalFolderItem = {
  requirement: LegalFolderRequirement
  state: LegalFolderItemState
  document: {
    documentId: string
    title: string
    worksiteId: string | null
    versionId: string | null
    version: number | null
    effectiveDate: string | null
    expiresAt: string | null
    checksum: string | null
  } | null
}

export type LegalFolderAssessment = {
  items: LegalFolderItem[]
  satisfied: number
  total: number
  /** Todos los requisitos vigentes. Una carpeta sin requisitos nunca está completa. */
  complete: boolean
}

const STATE_RANK: Record<LegalFolderItemState, number> = {
  vigente: 0,
  desactualizado: 1,
  vencido: 2,
  en_tramite: 3,
  falta: 4,
}

/** Un documento es de la carpeta de la faena si es suyo o, en requisitos corporativos, de la empresa. */
function belongsToFolder(candidate: LegalFolderCandidate, requirement: Pick<LegalFolderRequirement, "scope">, worksiteId: string): boolean {
  if (candidate.worksiteId === worksiteId) return true
  return requirement.scope === "corporativo" && candidate.worksiteId === null
}

function isCurrentlyValid(candidate: LegalFolderCandidate, today: string): boolean {
  return candidate.status === "vigente"
    && candidate.currentVersion?.status === "vigente"
    && !(candidate.expiresAt && candidate.expiresAt < today)
}

/**
 * El mejor documento de un tipo para la faena: vigente antes que vencido, y
 * entre dos del mismo estado, el más reciente. Un documento archivado no
 * cuenta nunca.
 */
function bestCandidate(
  candidates: LegalFolderCandidate[],
  requirement: Pick<LegalFolderRequirement, "documentTypeId" | "scope">,
  worksiteId: string,
  today: string,
) {
  const own = candidates.filter((candidate) => candidate.typeId === requirement.documentTypeId
    && candidate.status !== "archivado"
    && belongsToFolder(candidate, requirement, worksiteId))
  const scored = own.map((candidate) => {
    const state: Exclude<LegalFolderItemState, "desactualizado"> = isCurrentlyValid(candidate, today)
      ? "vigente"
      : candidate.status === "vigente" && candidate.currentVersion?.status === "vigente"
        ? "vencido"
        : candidate.hasVersionInProgress
          ? "en_tramite"
          : "falta"
    return { candidate, state }
  })
  scored.sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state]
    || (b.candidate.currentVersion?.effectiveDate ?? "").localeCompare(a.candidate.currentVersion?.effectiveDate ?? ""))
  return scored[0] ?? null
}

export function assessLegalFolder(input: {
  requirements: LegalFolderRequirement[]
  candidates: LegalFolderCandidate[]
  worksiteId: string
  /** Día civil chileno "YYYY-MM-DD". */
  today: string
}): LegalFolderAssessment {
  const requirementByType = new Map(input.requirements.map((requirement) => [requirement.documentTypeId, requirement]))

  // Fecha del documento vigente de cada tipo "ancla" (el RIOHS), resuelta con
  // el alcance que ese tipo tiene en la carpeta o, si no está en ella, con
  // alcance corporativo.
  const anchorDate = (typeId: string): string | null => {
    const anchorRequirement = requirementByType.get(typeId) ?? { documentTypeId: typeId, scope: "corporativo" as const }
    const best = bestCandidate(input.candidates, anchorRequirement, input.worksiteId, input.today)
    return best && best.state === "vigente" ? best.candidate.currentVersion?.effectiveDate ?? null : null
  }

  const items: LegalFolderItem[] = input.requirements.map((requirement) => {
    const best = bestCandidate(input.candidates, requirement, input.worksiteId, input.today)
    if (!best) return { requirement, state: "falta", document: null }
    let state: LegalFolderItemState = best.state
    if (state === "vigente" && requirement.mustFollowDocumentTypeId) {
      const anchor = anchorDate(requirement.mustFollowDocumentTypeId)
      const own = best.candidate.currentVersion?.effectiveDate ?? null
      // Sin ancla vigente no hay contra qué comparar: la carpeta ya está
      // incompleta por el ancla misma si la exige, y si no la exige, el
      // documento vale por sí solo.
      if (anchor && own && own < anchor) state = "desactualizado"
    }
    const version = best.candidate.currentVersion
    return {
      requirement,
      state,
      document: {
        documentId: best.candidate.documentId,
        title: best.candidate.title,
        worksiteId: best.candidate.worksiteId,
        versionId: version?.id ?? null,
        version: version?.version ?? null,
        effectiveDate: version?.effectiveDate ?? null,
        expiresAt: best.candidate.expiresAt,
        checksum: version?.checksum ?? null,
      },
    }
  })

  const satisfied = items.filter((item) => item.state === "vigente").length
  return {
    items,
    satisfied,
    total: items.length,
    complete: items.length > 0 && satisfied === items.length,
  }
}

const STATE_LABEL: Record<LegalFolderItemState, string> = {
  vigente: "Vigente",
  desactualizado: "Anterior al RIOHS vigente",
  vencido: "Vencido",
  en_tramite: "En trámite",
  falta: "Falta",
}

export function legalFolderItemStateLabel(state: LegalFolderItemState): string {
  return STATE_LABEL[state]
}

/**
 * Texto de evidencia de una carpeta completa: qué documento y qué versión
 * sostuvieron la acreditación. Va en `evidenceRef` porque es lo único que el
 * libro de cumplimiento conserva al reintentar.
 */
export function describeLegalFolderEvidence(assessment: LegalFolderAssessment, asOf: string): string {
  const lines = assessment.items.map((item) => {
    const doc = item.document
    const detail = doc
      ? `${doc.title} v${doc.version ?? "?"}${doc.expiresAt ? ` (vence ${doc.expiresAt})` : ""}`
      : "sin documento"
    return `${item.requirement.documentTypeName}: ${detail}`
  })
  return `Carpeta de requisitos legales completa al ${asOf}. ${lines.join("; ")}.`.slice(0, 2000)
}

/* ── Carpeta para fiscalización o mandante (GOB-05) ──────────────────────────
 *
 * La carpeta N°19 de arriba responde «¿tiene la faena los documentos que el
 * programa declara?». Esta capa responde la pregunta de quien llega a mirar
 * —un fiscalizador de la DT o la SEREMI, o el mandante—: «¿qué exigencias
 * cumple la faena hoy y dónde está la prueba?». Cada exigencia sale con un
 * estado de cuatro valores, el documento o la pantalla que la respalda y su
 * fuente. Pura: el servicio (`prevention-legal-folder-export.ts`) junta los
 * datos de cada módulo y estas funciones sólo los ordenan y los rotulan.
 */

/** Vigente, Vencida o Falta, más lo que la plataforma no lleva (nunca se finge). */
export type FolderStatus = "vigente" | "vencida" | "falta" | "fuera_plataforma" | "sin_acceso"

export const FOLDER_STATUS_LABEL: Record<FolderStatus, string> = {
  vigente: "Vigente",
  vencida: "Vencida",
  falta: "Falta",
  fuera_plataforma: "Fuera de la plataforma",
  sin_acceso: "Sin acceso a este módulo",
}

/** Quién la pide: el fiscalizador (FUF, DS 44), el mandante, o los dos. */
export type FolderOrigin = "fiscalizacion" | "mandante" | "ambos"

export const FOLDER_ORIGIN_LABEL: Record<FolderOrigin, string> = {
  fiscalizacion: "Fiscalización",
  mandante: "Mandante",
  ambos: "Fiscalización y mandante",
}

/** Mandantes que la plataforma conoce. Sólo la lista de Arauco está verificada en la skill (7.23). */
export const FOLDER_MANDANTES = [
  { value: "arauco", label: "Arauco", verified: true },
  { value: "masisa", label: "Masisa", verified: false },
  { value: "cmpc", label: "CMPC", verified: false },
  { value: "biodiversa", label: "Biodiversa", verified: false },
] as const

export type FolderMandante = (typeof FOLDER_MANDANTES)[number]["value"]

export function parseFolderMandante(raw: string | null | undefined): FolderMandante | null {
  return FOLDER_MANDANTES.find((mandante) => mandante.value === raw)?.value ?? null
}

export type FolderDocumentRef = {
  documentId: string
  title: string
  version: number | null
  /** Día civil desde el que rige. */
  effectiveDate: string | null
  expiresAt: string | null
  /** El ZIP lleva el archivo original de esta versión. */
  versionId: string | null
}

export type FolderExigency = {
  key: string
  label: string
  /** Respaldo normativo corto («Art. 72 DS 44; FUF 60»). Sólo lo que la skill sostiene. */
  basis: string
  origin: FolderOrigin
  status: FolderStatus
  /** Una línea con el porqué del estado («3 de 12 personas sin firma»). */
  detail: string | null
  document: FolderDocumentRef | null
  /** Pantalla de la plataforma donde está el respaldo (enlace de la lista). */
  href: string | null
}

export type FolderSummary = Record<FolderStatus, number> & { total: number; verifiable: number }

export function summarizeFolder(exigencies: readonly FolderExigency[]): FolderSummary {
  const summary: FolderSummary = { vigente: 0, vencida: 0, falta: 0, fuera_plataforma: 0, sin_acceso: 0, total: exigencies.length, verifiable: 0 }
  for (const exigency of exigencies) summary[exigency.status] += 1
  // Lo «fuera de la plataforma» y lo que la persona no puede ver no entran al
  // porcentaje: no se sabe, y contarlo como cumplido o incumplido sería mentir.
  summary.verifiable = summary.vigente + summary.vencida + summary.falta
  return summary
}

/** Traduce el estado de la carpeta N°19 al de cuatro valores de esta vista. */
export function folderStatusFromItemState(state: LegalFolderItemState): { status: FolderStatus; detail: string | null } {
  switch (state) {
    case "vigente": return { status: "vigente", detail: null }
    case "desactualizado": return { status: "vencida", detail: "Es anterior al RIOHS vigente" }
    case "vencido": return { status: "vencida", detail: "El documento ya venció" }
    case "en_tramite": return { status: "falta", detail: "Hay una versión cargada que todavía no queda vigente" }
    case "falta": return { status: "falta", detail: "No hay documento cargado" }
  }
}

/**
 * Estado de una exigencia que se acredita con una fecha de vencimiento: sin
 * fecha de referencia, falta; con la fecha pasada, vencida.
 */
export function folderStatusByDate(input: { date: string | null; dueOn?: string | null; today: string }): FolderStatus {
  if (!input.date) return "falta"
  if (input.dueOn && input.dueOn < input.today) return "vencida"
  return "vigente"
}

/** Tope del ZIP (bytes) y de archivos: la descarga se arma en memoria. */
export const FOLDER_ZIP_MAX_BYTES = 150_000_000
export const FOLDER_ZIP_MAX_FILES = 40

/**
 * Los dominios de evidencia que nunca viajan en el ZIP: salud, casos reservados
 * (Ley Karin), alcohol y firmas. La carpeta sólo lleva documentos del registro
 * documental; esta lista es la red por si alguien amplía el armado.
 */
export const FOLDER_ZIP_EXCLUDED_DOMAINS = ["salud", "karin", "alcotest", "firmas", "casos_reservados", "privacidad"] as const

/** Exigencias que el mandante pide además de la fiscalización (skill 7.23, Arauco). Ninguna la lleva la plataforma. */
export const MANDANTE_OFF_PLATFORM: ReadonlyArray<Pick<FolderExigency, "key" | "label" | "basis">> = [
  { key: "mandante_certificado_oal", label: "Certificado del organismo administrador con tasas de accidentabilidad de 12 meses móviles", basis: "Carpeta de habilitación (mandante)" },
  { key: "mandante_cronograma", label: "Cronograma de la faena", basis: "Carpeta de habilitación (mandante)" },
  { key: "mandante_contratos", label: "Contrato u orden de servicio, y los de sus subcontratistas", basis: "Carpeta de habilitación (mandante)" },
  { key: "mandante_listado_personal", label: "Listado del personal y encargado", basis: "Carpeta de habilitación (mandante)" },
  { key: "mandante_reglamento_especial", label: "Registro de entrega del Reglamento Especial para contratistas", basis: "Carpeta de habilitación (mandante)" },
]

/* ── Estado de un documento en la lista de Documentación (GOB-12) ───────── */

export const DOCUMENT_STATUS_LABEL: Record<string, string> = {
  borrador: "Borrador",
  en_revision: "En revisión",
  observado: "Observado",
  aprobado: "Aprobado",
  vigente: "Vigente",
  vencido: "Vencido",
  reemplazado: "Reemplazado",
  archivado: "Archivado",
}

export function documentStatusVariant(status: string): "success" | "warning" | "danger" | "info" | "outline" {
  switch (status) {
    case "vigente": return "success"
    case "vencido": return "danger"
    case "observado": return "warning"
    case "en_revision":
    case "aprobado": return "info"
    default: return "outline"
  }
}

/* ── Evidencia de un requisito legal (GOB-13) ───────────────────────────────
 *
 * La evidencia de una aplicabilidad o de una evaluación era texto libre
 * («CAP-2026-001 · registro de capacitación»). Ahora se elige un documento del
 * registro documental y se guarda como `doc:<id>` en la misma columna de texto
 * (`evidenceReference`): sin cambio de esquema, y las filas antiguas, con
 * texto, se siguen mostrando como texto.
 */
export const LEGAL_EVIDENCE_DOC_PREFIX = "doc:"

export function legalEvidenceRef(documentId: string): string {
  return `${LEGAL_EVIDENCE_DOC_PREFIX}${documentId}`
}

export type ParsedLegalEvidence =
  | { kind: "none" }
  | { kind: "document"; documentId: string }
  | { kind: "text"; text: string }

export function parseLegalEvidenceRef(value: string | null | undefined): ParsedLegalEvidence {
  const text = value?.trim()
  if (!text) return { kind: "none" }
  if (text.startsWith(LEGAL_EVIDENCE_DOC_PREFIX) && text.length > LEGAL_EVIDENCE_DOC_PREFIX.length) {
    return { kind: "document", documentId: text.slice(LEGAL_EVIDENCE_DOC_PREFIX.length) }
  }
  return { kind: "text", text }
}
