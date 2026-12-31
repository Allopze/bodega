import path from "node:path"

const DELIVERY_ATTACHMENT_PREFIX = "storage/deliveries/"
const INVOICE_ATTACHMENT_PREFIX = "storage/purchase-orders/"
const QUOTATION_ATTACHMENT_PREFIX = "storage/repuestos/"
const SERVICE_QUOTATION_PREFIX = "storage/servicios/"
const FLEET_DOCUMENT_PREFIX = "storage/flota/"
const SST_DOCUMENT_PREFIX = "storage/sst-documents/"
const PDTP_EVIDENCE_PREFIX = "storage/pdtp-evidence/"
const INSPECTION_EVIDENCE_PREFIX = "storage/inspection-evidence/"
const PREVENTION_TRAINING_EVIDENCE_PREFIX = "storage/prevention-training-evidence/"
const PREVENTION_DRILL_EVIDENCE_PREFIX = "storage/prevention-drill-evidence/"
const PREVENTION_ALCOTEST_EVIDENCE_PREFIX = "storage/prevention-alcotest-evidence/"
const CAMPAIGN_EVIDENCE_PREFIX = "storage/campaign-evidence/"
const CGRD_EVIDENCE_PREFIX = "storage/cgrd-evidence/"
const HYGIENE_EVIDENCE_PREFIX = "storage/hygiene-evidence/"
const CAPA_EVIDENCE_PREFIX = "storage/capa-evidence/"
const MIPER_EVIDENCE_PREFIX = "storage/miper-evidence/"
const SIGNATURE_EVIDENCE_PREFIX = "storage/signature-evidence/"
const COURSE_EVIDENCE_PREFIX = "storage/course-evidence/"
const RIOHS_EVIDENCE_PREFIX = "storage/riohs-evidence/"
const INDICATORS_EVIDENCE_PREFIX = "storage/indicators-evidence/"
const KARIN_EVIDENCE_PREFIX = "storage/karin-evidence/"
const CPHS_EVIDENCE_PREFIX = "storage/cphs-evidence/"
const EXPERT_EVIDENCE_PREFIX = "storage/expert-evidence/"
const PDTP_EVAL_EVIDENCE_PREFIX = "storage/pdtp-eval-evidence/"
const LIFTING_EVIDENCE_PREFIX = "storage/lifting-evidence/"
const SUBSTANCES_EVIDENCE_PREFIX = "storage/substances-evidence/"
const HEAT_EVIDENCE_PREFIX = "storage/heat-evidence/"
const ENGAGEMENT_EVIDENCE_PREFIX = "storage/engagement-evidence/"
const OCCUPATIONAL_HEALTH_EVIDENCE_PREFIX = "storage/occupational-health-evidence/"
const EMERGENCY_EVIDENCE_PREFIX = "storage/emergency-evidence/"
const EQUIPMENT_EVIDENCE_PREFIX = "storage/equipment-evidence/"
const RISK_MAP_PREFIX = "storage/risk-map/"
const FUEL_IMPORT_PREFIX = "storage/imports/"
const FUEL_TAE_EVIDENCE_PREFIX = "storage/fuel-tae/"
const PREVENTION_SENSITIVE_FILE_PREFIX = "storage/prevention-sensitive/"
const EMERGENCY_RESOURCE_CERTIFICATE_PREFIX = "storage/emergency-resource-certificates/"
const TI_FILE_PREFIX = "storage/ti/"
const CLIENT_REPORT_PREFIX = "storage/client-reports/"

/**
 * Resolves the base storage directory.
 *
 * Use the env var STORAGE_PATH to override the default location
 * (process.cwd() + "/storage").  On ephemeral / serverless hosts this
 * should point to a persistent volume or object-storage mount.
 *
 * All path.join / path.resolve calls below carry `turbopackIgnore: true`
 * because their first argument is always a runtime value (env var or
 * process.cwd()).  Without the comments Turbopack traces the entire project
 * directory into the standalone bundle and emits the "unexpected file in NFT
 * list" warning.
 */
export function resolveStorageDir(): string {
  if (process.env.STORAGE_PATH?.trim()) {
    return path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_PATH)
  }
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "storage")
}

export function resolveDeliveriesDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "deliveries")
}

export function createDeliveryAttachmentPath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid delivery attachment file name")
  }
  return `${DELIVERY_ATTACHMENT_PREFIX}${storageName}`
}

export function resolveDeliveryAttachmentFile(filePath: string): string | null {
  if (!filePath.startsWith(DELIVERY_ATTACHMENT_PREFIX)) {
    return null
  }

  const storageName = filePath.slice(DELIVERY_ATTACHMENT_PREFIX.length)
  if (!isSafeStorageName(storageName)) {
    return null
  }

  return path.join(/*turbopackIgnore: true*/ resolveDeliveriesDir(), storageName)
}

export function resolvePurchaseOrdersDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "purchase-orders")
}

export function createInvoiceAttachmentPath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid invoice attachment file name")
  }
  return `${INVOICE_ATTACHMENT_PREFIX}${storageName}`
}

export function resolveInvoiceAttachmentFile(filePath: string): string | null {
  if (!filePath.startsWith(INVOICE_ATTACHMENT_PREFIX)) {
    return null
  }

  const storageName = filePath.slice(INVOICE_ATTACHMENT_PREFIX.length)
  if (!isSafeStorageName(storageName)) {
    return null
  }

  return path.join(/*turbopackIgnore: true*/ resolvePurchaseOrdersDir(), storageName)
}

export function resolveRepuestosDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "repuestos")
}

export function resolveServiciosDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "servicios")
}

export function createQuotationAttachmentPath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid quotation attachment file name")
  }
  return `${QUOTATION_ATTACHMENT_PREFIX}${storageName}`
}

export function resolveQuotationAttachmentFile(filePath: string): string | null {
  if (!filePath.startsWith(QUOTATION_ATTACHMENT_PREFIX)) {
    return null
  }

  const storageName = filePath.slice(QUOTATION_ATTACHMENT_PREFIX.length)
  if (!isSafeStorageName(storageName)) {
    return null
  }

  return path.join(/*turbopackIgnore: true*/ resolveRepuestosDir(), storageName)
}

export function createServiceQuotationPath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid service quotation file name")
  }
  return `${SERVICE_QUOTATION_PREFIX}${storageName}`
}

export function resolveServiceQuotationFile(filePath: string): string | null {
  if (!filePath.startsWith(SERVICE_QUOTATION_PREFIX)) {
    return null
  }

  const storageName = filePath.slice(SERVICE_QUOTATION_PREFIX.length)
  if (!isSafeStorageName(storageName)) {
    return null
  }

  return path.join(/*turbopackIgnore: true*/ resolveServiciosDir(), storageName)
}

function isSafeStorageName(storageName: string): boolean {
  return Boolean(storageName)
    && storageName !== "."
    && storageName !== ".."
    && storageName === path.posix.basename(storageName)
    && !storageName.includes("\\")
    && !/[\u0000-\u001f]/.test(storageName)
}

/**
 * Ruta absoluta de un archivo almacenado, a partir de su directorio y su nombre.
 *
 * **Este es el único lugar donde se arma esa ruta.** Turbopack evalúa `path.join` como un
 * patrón de archivo y traza todo lo que calce; cuando el primer argumento es un valor de
 * runtime el patrón globea el proyecto entero. Sin el `turbopackIgnore` de abajo, cada
 * sitio de subida metía el repositorio completo en el trazado: `.next/standalone` llegó a
 * pesar 2,5 GB e incluía `storage/` con 10.316 archivos reales subidos por usuarios
 * —certificados, facturas, documentos SST— dentro de la imagen de producción.
 *
 * El comentario es **léxico**, así que no se puede delegar: tiene que estar en el
 * `path.join` mismo. Por eso vive acá y los llamadores ya no importan `node:path`; un
 * sitio nuevo no puede reintroducir la fuga sin salirse de este módulo a propósito.
 *
 * Valida el nombre igual que `createXPath`: el punto de escritura no tenía esa defensa
 * —sólo la tenía la construcción de la ruta relativa— y es donde más importa.
 */
export function resolveStorageFile(dir: string, storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error(`Invalid storage file name: ${JSON.stringify(storageName)}`)
  }
  return path.join(/*turbopackIgnore: true*/ dir, storageName)
}

/* ── Subdirectorios que se armaban con un join suelto en el sitio de uso ──── */

/** Adjuntos de feedback interno. Antes: `path.join(resolveStorageDir(), "feedback")`. */
export function resolveFeedbackDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "feedback")
}

/**
 * Copia local de los documentos generados entre que se arman y que se suben a
 * Cloudreve (lib/services/generated-documents/staging.ts).
 */
export function resolveGeneratedArchiveStagingDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "generated-archive")
}

export function resolveFleetDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "flota")
}

export function createFleetDocumentPath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid fleet document file name")
  }
  return `${FLEET_DOCUMENT_PREFIX}${storageName}`
}

export function resolveFleetDocumentFile(filePath: string): string | null {
  if (!filePath.startsWith(FLEET_DOCUMENT_PREFIX)) {
    return null
  }
  const storageName = filePath.slice(FLEET_DOCUMENT_PREFIX.length)
  if (!isSafeStorageName(storageName)) {
    return null
  }
  return path.join(/*turbopackIgnore: true*/ resolveFleetDir(), storageName)
}

/* ── Biblioteca SST ────────────────────────────────────────────────────────
 *
 * Almacenamiento para los documentos preventivos de la biblioteca SST.
 * NO comparte espacio con la flota ni con la bodega.
 * El `storageName` es siempre un nanoid con extensión segura; nunca se
 * acepta el nombre original del usuario para evitar traversal.
 */
export function resolveSstDocumentsDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "sst-documents")
}

export function createSstDocumentPath(storageName: string, folderSegments?: readonly string[]): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid sst document storage name")
  }
  const safeSegments = (folderSegments ?? []).map((segment) => {
    if (!isSafeStorageName(segment)) {
      throw new Error("Invalid sst document folder segment")
    }
    return segment
  })
  return `${SST_DOCUMENT_PREFIX}${[...safeSegments, storageName].join("/")}`
}

export function resolveSstDocumentFile(filePath: string): string | null {
  if (!filePath.startsWith(SST_DOCUMENT_PREFIX)) {
    return null
  }
  // El path lógico puede ser anidado: storage/sst-documents/<carpetas>/<name>.
  // Cada segmento se valida por separado (anti-traversal por nivel).
  const relative = filePath.slice(SST_DOCUMENT_PREFIX.length)
  const segments = relative.split("/")
  if (segments.length === 0 || !segments.every(isSafeStorageName)) {
    return null
  }
  return path.join(/*turbopackIgnore: true*/ resolveSstDocumentsDir(), ...segments)
}

/* Archivos sensibles de Prevención: siempre contienen ciphertext AES-GCM. */
export function resolvePreventionSensitiveFilesDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "prevention-sensitive")
}

export function createPreventionSensitiveFilePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) throw new Error("Invalid prevention sensitive storage name")
  return `${PREVENTION_SENSITIVE_FILE_PREFIX}${storageName}`
}

export function resolvePreventionSensitiveFile(filePath: string): string | null {
  if (!filePath.startsWith(PREVENTION_SENSITIVE_FILE_PREFIX)) return null
  const storageName = filePath.slice(PREVENTION_SENSITIVE_FILE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolvePreventionSensitiveFilesDir(), storageName)
}

/* ── Evidencia PDTP ────────────────────────────────────────────────────────
 *
 * Almacenamiento para la evidencia (foto/archivo) de ejecuciones del
 * Programa de Trabajo Preventivo SG-SST. NO comparte espacio con la
 * biblioteca SST ni con el resto de módulos.
 * El `storageName` es siempre un nanoid con extensión segura; nunca se
 * acepta el nombre original del usuario para evitar traversal.
 */
export function resolvePdtpEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "pdtp-evidence")
}

export function createPdtpEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid pdtp evidence storage name")
  }
  return `${PDTP_EVIDENCE_PREFIX}${storageName}`
}

export function resolvePdtpEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(PDTP_EVIDENCE_PREFIX)) {
    return null
  }
  const storageName = filePath.slice(PDTP_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) {
    return null
  }
  return path.join(/*turbopackIgnore: true*/ resolvePdtpEvidenceDir(), storageName)
}

/* ── Evidencia de campañas preventivas y CGRD ──────────────────────────────
 *
 * Espacios propios, con el mismo criterio anti-traversal que el resto: el
 * `storageName` es siempre un nanoid con extensión segura, nunca el nombre
 * original del archivo.
 */
export function resolveCampaignEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "campaign-evidence")
}

export function createCampaignEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) throw new Error("Invalid campaign evidence storage name")
  return `${CAMPAIGN_EVIDENCE_PREFIX}${storageName}`
}

export function resolveCampaignEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(CAMPAIGN_EVIDENCE_PREFIX)) return null
  const storageName = filePath.slice(CAMPAIGN_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveCampaignEvidenceDir(), storageName)
}

export function resolveCgrdEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "cgrd-evidence")
}

export function createCgrdEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) throw new Error("Invalid cgrd evidence storage name")
  return `${CGRD_EVIDENCE_PREFIX}${storageName}`
}

export function resolveCgrdEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(CGRD_EVIDENCE_PREFIX)) return null
  const storageName = filePath.slice(CGRD_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveCgrdEvidenceDir(), storageName)
}

/* ── Evidencia de inspecciones ─────────────────────────────────────────────
 *
 * Espacio propio, no compartido con la evidencia PDTP: la retención y la
 * auditabilidad de una inspección son las suyas, y mezclarlas obligaría a
 * razonar sobre ambas cada vez que se toca una. Mismo criterio anti-traversal.
 */
export function resolveInspectionEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "inspection-evidence")
}

export function createInspectionEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid inspection evidence storage name")
  }
  return `${INSPECTION_EVIDENCE_PREFIX}${storageName}`
}

export function resolveInspectionEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(INSPECTION_EVIDENCE_PREFIX)) {
    return null
  }
  const storageName = filePath.slice(INSPECTION_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) {
    return null
  }
  return path.join(/*turbopackIgnore: true*/ resolveInspectionEvidenceDir(), storageName)
}

/* ── Evidencia de ocurrencias de capacitación ────────────────────────────
 * Espacio dedicado para conservar PDF, Office y fotografías del control anual.
 * Las ocurrencias sólo cambian de estado; los archivos no se borran al
 * corregir una marca, por lo que la ruta sigue siendo auditable.
 */
export function resolvePreventionTrainingEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "prevention-training-evidence")
}

export function createPreventionTrainingEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid prevention training evidence storage name")
  }
  return `${PREVENTION_TRAINING_EVIDENCE_PREFIX}${storageName}`
}

export function resolvePreventionTrainingEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(PREVENTION_TRAINING_EVIDENCE_PREFIX)) return null
  const storageName = filePath.slice(PREVENTION_TRAINING_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolvePreventionTrainingEvidenceDir(), storageName)
}

/* ── Evidencia de simulacros de emergencia ───────────────────────────────
 * Mismo contrato que la evidencia de capacitación: los archivos no se borran
 * al corregir el estado de un simulacro, así que la ruta sigue siendo
 * auditable. Antes el simulacro guardaba una sola ruta en su propia fila y la
 * UI nunca la enviaba, de modo que la N°84 acreditaba con un rótulo sintético.
 */
export function resolvePreventionDrillEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "prevention-drill-evidence")
}

export function createPreventionDrillEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid prevention drill evidence storage name")
  }
  return `${PREVENTION_DRILL_EVIDENCE_PREFIX}${storageName}`
}

export function resolvePreventionDrillEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(PREVENTION_DRILL_EVIDENCE_PREFIX)) return null
  const storageName = filePath.slice(PREVENTION_DRILL_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolvePreventionDrillEvidenceDir(), storageName)
}

/* ── Evidencia de higiene ocupacional ─────────────────────────────────────
 * El informe del laboratorio que respalda una medición de exposición. Antes la
 * N°45 se acreditaba con `report_reference`, un folio escrito a mano: un folio
 * no se puede abrir en una fiscalización.
 */
export function resolveHygieneEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "hygiene-evidence")
}

export function createHygieneEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid hygiene evidence storage name")
  }
  return `${HYGIENE_EVIDENCE_PREFIX}${storageName}`
}

export function resolveHygieneEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(HYGIENE_EVIDENCE_PREFIX)) return null
  const storageName = filePath.slice(HYGIENE_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveHygieneEvidenceDir(), storageName)
}

/* ── Evidencia de acciones CAPA ───────────────────────────────────────────
 * El acta o la foto con que se implementa una acción correctiva subida desde la
 * propia CAPA. Antes no había dónde subirla: el contrato de evidencia exige una
 * ruta almacenada con su SHA-256 y sólo una URL externa lo cumplía.
 */
export function resolveCapaEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "capa-evidence")
}

export function createCapaEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid capa evidence storage name")
  }
  return `${CAPA_EVIDENCE_PREFIX}${storageName}`
}

export function resolveCapaEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(CAPA_EVIDENCE_PREFIX)) return null
  const storageName = filePath.slice(CAPA_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveCapaEvidenceDir(), storageName)
}

/* ── Evidencia de las ocurrencias del Programa de Trabajo (MIPER F2) ──────
 * El acta, la foto o el registro con que se acredita un «Se hizo» del programa
 * RE-04.1 (§7.6). Espacio propio, igual que el resto: el archivo acredita una
 * ocurrencia y no se comparte con los demás dominios.
 */
export function resolveMiperEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "miper-evidence")
}

export function createMiperEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid miper evidence storage name")
  }
  return `${MIPER_EVIDENCE_PREFIX}${storageName}`
}

export function resolveMiperEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(MIPER_EVIDENCE_PREFIX)) return null
  const storageName = filePath.slice(MIPER_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveMiperEvidenceDir(), storageName)
}

/* ── Firmas, cursos y tramitación del RIOHS (Prevención normativa, Tanda 1) ──
 * Tres espacios propios, con el mismo contrato que la evidencia del Programa
 * de Trabajo: la imagen de una firma en pantalla o el escaneo en papel
 * (`signature`), el certificado o la nómina de un curso (`course`) y el
 * comprobante de ingreso del RIOHS en la DT o de su remisión (`riohs`).
 */
function evidenceDomainPaths(prefix: string, dirName: string, label: string) {
  const resolveDir = () => path.join(/*turbopackIgnore: true*/ resolveStorageDir(), dirName)
  return {
    resolveDir,
    createPath(storageName: string): string {
      if (!isSafeStorageName(storageName)) throw new Error(`Invalid ${label} storage name`)
      return `${prefix}${storageName}`
    },
    resolveFile(filePath: string): string | null {
      if (!filePath.startsWith(prefix)) return null
      const storageName = filePath.slice(prefix.length)
      if (!isSafeStorageName(storageName)) return null
      return path.join(/*turbopackIgnore: true*/ resolveDir(), storageName)
    },
  }
}

const signatureEvidence = evidenceDomainPaths(SIGNATURE_EVIDENCE_PREFIX, "signature-evidence", "signature evidence")
const courseEvidence = evidenceDomainPaths(COURSE_EVIDENCE_PREFIX, "course-evidence", "course evidence")
const riohsEvidence = evidenceDomainPaths(RIOHS_EVIDENCE_PREFIX, "riohs-evidence", "riohs evidence")
/* FR-15 / GOB-15: la planilla de dotación y horas trabajadas que respalda un denominador de indicadores. */
const indicatorsEvidence = evidenceDomainPaths(INDICATORS_EVIDENCE_PREFIX, "indicators-evidence", "indicators evidence")

export const resolveSignatureEvidenceDir = signatureEvidence.resolveDir
export const createSignatureEvidencePath = signatureEvidence.createPath
export const resolveSignatureEvidenceFile = signatureEvidence.resolveFile
export const resolveCourseEvidenceDir = courseEvidence.resolveDir
export const createCourseEvidencePath = courseEvidence.createPath
export const resolveCourseEvidenceFile = courseEvidence.resolveFile
export const resolveRiohsEvidenceDir = riohsEvidence.resolveDir
export const createRiohsEvidencePath = riohsEvidence.createPath
export const resolveRiohsEvidenceFile = riohsEvidence.resolveFile
export const resolveIndicatorsEvidenceDir = indicatorsEvidence.resolveDir
export const createIndicatorsEvidencePath = indicatorsEvidence.createPath
export const resolveIndicatorsEvidenceFile = indicatorsEvidence.resolveFile

/* ── Tanda 2 del plan normativo ──────────────────────────────────────────────
 * `karin`: respaldo de la difusión semestral de canales (art. 211-A CT) y del
 * trámite de un caso reservado; su ruta de descarga exige ser miembro del caso
 * o tener permiso de casos reservados, nunca sólo «ver Prevención».
 * `cphs`: actas de elección y de asamblea, curso de orientación (arts. 32, 36 y 66 DS 44).
 * `expert`: inscripción del experto en la SEREMI (art. 50 DS 44).
 * `pdtp_eval`: respaldo firmado de la evaluación anual del programa (art. 14 DS 44). */
const karinEvidence = evidenceDomainPaths(KARIN_EVIDENCE_PREFIX, "karin-evidence", "karin evidence")
const cphsEvidence = evidenceDomainPaths(CPHS_EVIDENCE_PREFIX, "cphs-evidence", "cphs evidence")
const expertEvidence = evidenceDomainPaths(EXPERT_EVIDENCE_PREFIX, "expert-evidence", "expert evidence")
const pdtpEvalEvidence = evidenceDomainPaths(PDTP_EVAL_EVIDENCE_PREFIX, "pdtp-eval-evidence", "pdtp evaluation evidence")

export const resolveKarinEvidenceDir = karinEvidence.resolveDir
export const createKarinEvidencePath = karinEvidence.createPath
export const resolveKarinEvidenceFile = karinEvidence.resolveFile
export const resolveCphsEvidenceDir = cphsEvidence.resolveDir
export const createCphsEvidencePath = cphsEvidence.createPath
export const resolveCphsEvidenceFile = cphsEvidence.resolveFile
export const resolveExpertEvidenceDir = expertEvidence.resolveDir
export const createExpertEvidencePath = expertEvidence.createPath
export const resolveExpertEvidenceFile = expertEvidence.resolveFile
export const resolvePdtpEvalEvidenceDir = pdtpEvalEvidence.resolveDir
export const createPdtpEvalEvidencePath = pdtpEvalEvidence.createPath
export const resolvePdtpEvalEvidenceFile = pdtpEvalEvidence.resolveFile

/* ── Tanda 3 del plan normativo ──────────────────────────────────────────────
 * `lifting`: certificado de un accesorio de izaje y respaldo del plan de izaje.
 * `substances`: HDS de una sustancia, constancia de entrega (art. 31 DS 298) y
 * autorización sanitaria de un generador de lodos (DS 4/2009).
 * `heat`: evidencia de las obligaciones a-d del art. 98 bis DS 594.
 * `engagement`: acta de fiscalización o de coordinación (arts. 20 y 70 DS 44).
 * `occupational_health`: respaldo de una solicitud al organismo administrador,
 * de un traslado de puesto (art. 69 DS 44) o de la DIEP.
 * `emergency`: difusión del plan y registro de un simulacro (art. 19 DS 44).
 * `equipment`: respaldo de un paro «No operar» o de su liberación. */
const liftingEvidence = evidenceDomainPaths(LIFTING_EVIDENCE_PREFIX, "lifting-evidence", "lifting evidence")
const substancesEvidence = evidenceDomainPaths(SUBSTANCES_EVIDENCE_PREFIX, "substances-evidence", "substances evidence")
const heatEvidence = evidenceDomainPaths(HEAT_EVIDENCE_PREFIX, "heat-evidence", "heat evidence")
const engagementEvidence = evidenceDomainPaths(ENGAGEMENT_EVIDENCE_PREFIX, "engagement-evidence", "engagement evidence")
const occupationalHealthEvidence = evidenceDomainPaths(OCCUPATIONAL_HEALTH_EVIDENCE_PREFIX, "occupational-health-evidence", "occupational health evidence")
const emergencyEvidence = evidenceDomainPaths(EMERGENCY_EVIDENCE_PREFIX, "emergency-evidence", "emergency evidence")
const equipmentEvidence = evidenceDomainPaths(EQUIPMENT_EVIDENCE_PREFIX, "equipment-evidence", "equipment evidence")

export const resolveLiftingEvidenceDir = liftingEvidence.resolveDir
export const createLiftingEvidencePath = liftingEvidence.createPath
export const resolveLiftingEvidenceFile = liftingEvidence.resolveFile
export const resolveSubstancesEvidenceDir = substancesEvidence.resolveDir
export const createSubstancesEvidencePath = substancesEvidence.createPath
export const resolveSubstancesEvidenceFile = substancesEvidence.resolveFile
export const resolveHeatEvidenceDir = heatEvidence.resolveDir
export const createHeatEvidencePath = heatEvidence.createPath
export const resolveHeatEvidenceFile = heatEvidence.resolveFile
export const resolveEngagementEvidenceDir = engagementEvidence.resolveDir
export const createEngagementEvidencePath = engagementEvidence.createPath
export const resolveEngagementEvidenceFile = engagementEvidence.resolveFile
export const resolveOccupationalHealthEvidenceDir = occupationalHealthEvidence.resolveDir
export const createOccupationalHealthEvidencePath = occupationalHealthEvidence.createPath
export const resolveOccupationalHealthEvidenceFile = occupationalHealthEvidence.resolveFile
export const resolveEmergencyEvidenceDir = emergencyEvidence.resolveDir
export const createEmergencyEvidencePath = emergencyEvidence.createPath
export const resolveEmergencyEvidenceFile = emergencyEvidence.resolveFile
export const resolveEquipmentEvidenceDir = equipmentEvidence.resolveDir
export const createEquipmentEvidencePath = equipmentEvidence.createPath
export const resolveEquipmentEvidenceFile = equipmentEvidence.resolveFile

/* ── Evidencia de las casillas de alcotest ────────────────────────────────
 * Mismo contrato que capacitación y simulacros. Cuelga de la casilla y no del
 * control: lo que el programa pide respaldar es el cumplimiento del mes —la
 * planilla de controles, el correo del envío—, no cada lectura del alcotómetro.
 * Antes la N°30/31 y la N°32 acreditaban con un rótulo sintético cuando la UI
 * no mandaba archivo, que es la misma falla que ya tuvo la N°84.
 */
export function resolvePreventionAlcotestEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "prevention-alcotest-evidence")
}

export function createPreventionAlcotestEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid prevention alcotest evidence storage name")
  }
  return `${PREVENTION_ALCOTEST_EVIDENCE_PREFIX}${storageName}`
}

export function resolvePreventionAlcotestEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(PREVENTION_ALCOTEST_EVIDENCE_PREFIX)) return null
  const storageName = filePath.slice(PREVENTION_ALCOTEST_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolvePreventionAlcotestEvidenceDir(), storageName)
}

/* ── Mapa de riesgos (MIPER) ──────────────────────────────────────────────
 *
 * Almacenamiento para el plano de planta de cada faena sobre el que se ubican
 * los marcadores de riesgo. Un plano por faena a la vez (el anterior se
 * archiva, no se borra). Mismo criterio anti-traversal que la evidencia PDTP.
 */
export function resolveRiskMapDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "risk-map")
}

export function createRiskMapPath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid risk map storage name")
  }
  return `${RISK_MAP_PREFIX}${storageName}`
}

export function resolveRiskMapFile(filePath: string): string | null {
  if (!filePath.startsWith(RISK_MAP_PREFIX)) {
    return null
  }
  const storageName = filePath.slice(RISK_MAP_PREFIX.length)
  if (!isSafeStorageName(storageName)) {
    return null
  }
  return path.join(/*turbopackIgnore: true*/ resolveRiskMapDir(), storageName)
}

/* ── Importaciones de combustible ────────────────────────────────────────────
 *
 * Almacenamiento para el archivo Excel original de cada lote de importación de
 * consumos de combustible por patente (trazabilidad — ver AGENTS.md).
 * El `storageName` es siempre `${timestamp}-${nanoid}-${nombreSanitizado}`;
 * nunca se acepta el nombre original tal cual para evitar traversal.
 */
export function resolveFuelImportsDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "imports")
}

export function createFuelImportPath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid fuel import file name")
  }
  return `${FUEL_IMPORT_PREFIX}${storageName}`
}

export function resolveFuelImportFile(filePath: string): string | null {
  if (!filePath.startsWith(FUEL_IMPORT_PREFIX)) {
    return null
  }
  const storageName = filePath.slice(FUEL_IMPORT_PREFIX.length)
  if (!isSafeStorageName(storageName)) {
    return null
  }
  return path.join(/*turbopackIgnore: true*/ resolveFuelImportsDir(), storageName)
}

/* ── Evidencia de cargas TAE ──────────────────────────────────────────────── */

export function resolveFuelTaeEvidenceDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "fuel-tae")
}

export function createFuelTaeEvidencePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid TAE evidence storage name")
  }
  return `${FUEL_TAE_EVIDENCE_PREFIX}${storageName}`
}

export function resolveFuelTaeEvidenceFile(filePath: string): string | null {
  if (!filePath.startsWith(FUEL_TAE_EVIDENCE_PREFIX)) return null
  const storageName = filePath.slice(FUEL_TAE_EVIDENCE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveFuelTaeEvidenceDir(), storageName)
}

/* ── XML de proveedores (portal DTE) ─────────────────────────────────────────
 *
 * Copia local del XML del proveedor descargado bajo demanda desde la Bandeja
 * de Entrada del portal DTE (ver dte-portal/bandeja-entrada.ts). Se guarda al
 * verlo por primera vez para no volver a descargarlo del portal.
 */
const DTE_XML_PREFIX = "storage/dte/"

export function resolveDteDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "dte")
}

export function createDtePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) {
    throw new Error("Invalid DTE XML storage name")
  }
  return `${DTE_XML_PREFIX}${storageName}`
}

export function resolveDteFile(filePath: string): string | null {
  if (!filePath.startsWith(DTE_XML_PREFIX)) return null
  const storageName = filePath.slice(DTE_XML_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveDteDir(), storageName)
}

/* ── Certificados de recarga de activos de emergencia ───────────────────── */
export function resolveEmergencyResourceCertificatesDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "emergency-resource-certificates")
}

export function createEmergencyResourceCertificatePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) throw new Error("Invalid emergency resource certificate name")
  return `${EMERGENCY_RESOURCE_CERTIFICATE_PREFIX}${storageName}`
}

export function resolveEmergencyResourceCertificateFile(filePath: string): string | null {
  if (!filePath.startsWith(EMERGENCY_RESOURCE_CERTIFICATE_PREFIX)) return null
  const storageName = filePath.slice(EMERGENCY_RESOURCE_CERTIFICATE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveEmergencyResourceCertificatesDir(), storageName)
}

/* ── Archivos y evidencia fotográfica TI ────────────────────────────────────
 *
 * Espacio propio para fotos de entrega/devolución y documentos del módulo TI.
 * La evidencia ya anclada al acta es inmutable; una carga pendiente que se
 * cancela antes del acta se elimina junto a su fila. Mismo criterio
 * anti-traversal que el resto de prefijos.
 */
export function resolveTiDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "ti")
}

export function createTiFilePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) throw new Error("Invalid TI file storage name")
  return `${TI_FILE_PREFIX}${storageName}`
}

export function resolveTiFile(filePath: string): string | null {
  if (!filePath.startsWith(TI_FILE_PREFIX)) return null
  const storageName = filePath.slice(TI_FILE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveTiDir(), storageName)
}

/* ── Informes publicados a un mandante ───────────────────────────────────────
 * Los sirven dos rutas y sólo ellas: la de Chome (`/api/mandantes/informes`, con
 * permiso y faena) y la del portal (`/api/portal/informes`, con el mandante de
 * la sesión). Retirar un informe no borra su archivo. */
export function resolveClientReportsDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "client-reports")
}

export function createClientReportPath(storageName: string): string {
  if (!isSafeStorageName(storageName)) throw new Error("Invalid client report storage name")
  return `${CLIENT_REPORT_PREFIX}${storageName}`
}

export function resolveClientReportFile(filePath: string): string | null {
  if (!filePath.startsWith(CLIENT_REPORT_PREFIX)) return null
  const storageName = filePath.slice(CLIENT_REPORT_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveClientReportsDir(), storageName)
}

/* ── Mantención de equipos: fotos de respaldo y PDF archivados ───────────────
 * Un solo directorio plano (`storage/mantencion/`). Las fotos se nombran por su
 * UUID de teléfono y los PDF por registro y revisión, así que los nombres son
 * únicos sin subcarpetas. Se sirven sólo por `/api/mantencion/*`, que verifica
 * sesión y alcance antes de leer el disco. */
const MANTENCION_FILE_PREFIX = "storage/mantencion/"

export function resolveMantencionDir(): string {
  return path.join(/*turbopackIgnore: true*/ resolveStorageDir(), "mantencion")
}

export function createMantencionFilePath(storageName: string): string {
  if (!isSafeStorageName(storageName)) throw new Error("Invalid maintenance file storage name")
  return `${MANTENCION_FILE_PREFIX}${storageName}`
}

export function resolveMantencionFile(filePath: string): string | null {
  if (!filePath.startsWith(MANTENCION_FILE_PREFIX)) return null
  const storageName = filePath.slice(MANTENCION_FILE_PREFIX.length)
  if (!isSafeStorageName(storageName)) return null
  return path.join(/*turbopackIgnore: true*/ resolveMantencionDir(), storageName)
}
