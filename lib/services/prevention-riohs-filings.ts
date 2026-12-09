/**
 * lib/services/prevention-riohs-filings.ts
 *
 * Tramitación del Reglamento Interno (GOB-02): remisión para observaciones,
 * observaciones, ingreso en la Dirección del Trabajo y revisión anual. Una fila
 * de `prevention_riohs_filings` por versión del RIOHS; las reglas de fechas
 * viven en `lib/prevention/riohs-filing.ts`.
 *
 * Quién puede: lo autoriza la acción (`prevention:docs:publish`, el permiso que
 * hoy gobierna la publicación del reglamento); acá se acota por alcance. El
 * RIOHS de toda la empresa (sin faena) sólo lo tramita quien tiene alcance
 * sobre todas las faenas: es un acto de la empresa, no de una faena.
 */
import { and, desc, eq } from "drizzle-orm"
import { db, type Tx } from "@/db"
import {
  preventionEvidenceUploads,
  preventionRiohsFilings,
  sstDocumentAudit,
  sstDocuments,
  sstDocumentTypes,
  sstDocumentVersions,
  type PreventionRiohsFiling,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { nanoid } from "@/lib/id"
import { RIOHS_DOCUMENT_TYPE_CODE } from "@/lib/prevention/riohs"
import {
  RIOHS_THIRTY_DAYS_WARNING,
  consultationDates,
  effectiveBeforeThirtyDays,
  riohsConsultationSchema,
  riohsDtFilingSchema,
  riohsObservationsSchema,
  riohsReviewSchema,
  suggestedNextReviewOn,
} from "@/lib/prevention/riohs-filing"
import { PreventionDocumentDomainError } from "@/lib/services/prevention-documents/errors"
import {
  assertConfidentialityAllowed,
  assertScopeAccess,
  type RequestContext,
  type SstDocumentConfidentiality,
} from "@/lib/services/prevention-documents/utils"
import { claimPreventionEvidenceUpload, PreventionEvidenceError } from "@/lib/services/prevention-evidence-upload"
import { todayInChile } from "@/lib/utils"

type Client = typeof db | Tx

export type RiohsFilingContext = {
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}

type RiohsDocument = typeof sstDocuments.$inferSelect

/** ¿Es un documento del tipo RIOHS? */
export async function isRiohsDocument(client: Client, doc: { typeId: string | null }): Promise<boolean> {
  if (!doc.typeId) return false
  const [type] = await client.select({ code: sstDocumentTypes.code }).from(sstDocumentTypes).where(eq(sstDocumentTypes.id, doc.typeId)).limit(1)
  return type?.code === RIOHS_DOCUMENT_TYPE_CODE
}

async function loadRiohsDocument(documentId: string): Promise<RiohsDocument> {
  const [doc] = await db.select().from(sstDocuments).where(eq(sstDocuments.id, documentId)).limit(1)
  if (!doc) throw new PreventionDocumentDomainError("Documento no encontrado.")
  if (!(await isRiohsDocument(db, doc))) {
    throw new PreventionDocumentDomainError("La tramitación sólo aplica al Reglamento Interno de Higiene y Seguridad.")
  }
  return doc
}

function authorizeRead(doc: RiohsDocument, scope: WorksiteScope, permissions: readonly string[]) {
  if (doc.worksiteId) assertScopeAccess(doc.worksiteId, scope)
  else if (scope.mode === "none") throw new PreventionDocumentDomainError("Documento no encontrado o sin acceso a la faena.")
  assertConfidentialityAllowed(doc.confidentiality as SstDocumentConfidentiality, permissions)
}

function authorizeEdit(doc: RiohsDocument, scope: WorksiteScope, permissions: readonly string[]) {
  authorizeRead(doc, scope, permissions)
  if (!doc.worksiteId && scope.mode !== "all") {
    throw new PreventionDocumentDomainError("El reglamento de toda la empresa lo tramita quien tiene alcance sobre todas las faenas.")
  }
}

/** La versión en tramitación es la de número más alto: la vigente, o la que viene a reemplazarla. */
async function trackedVersion(documentId: string) {
  const [version] = await db.select({
    id: sstDocumentVersions.id,
    version: sstDocumentVersions.version,
    status: sstDocumentVersions.status,
    effectiveFrom: sstDocumentVersions.effectiveFrom,
  }).from(sstDocumentVersions)
    .where(eq(sstDocumentVersions.documentId, documentId))
    .orderBy(desc(sstDocumentVersions.version))
    .limit(1)
  return version ?? null
}

export type RiohsFilingView = {
  version: { id: string; version: number; status: string; effectiveFrom: string | null } | null
  filing: PreventionRiohsFiling | null
}

/** Tramitación de la versión más reciente del RIOHS. Lectura acotada por alcance. */
export async function getRiohsFilingView(args: { documentId: string; scope: WorksiteScope; permissions: readonly string[] }): Promise<RiohsFilingView> {
  const doc = await loadRiohsDocument(args.documentId)
  authorizeRead(doc, args.scope, args.permissions)
  const version = await trackedVersion(doc.id)
  if (!version) return { version: null, filing: null }
  const [filing] = await db.select().from(preventionRiohsFilings)
    .where(and(eq(preventionRiohsFilings.documentId, doc.id), eq(preventionRiohsFilings.versionId, version.id)))
    .limit(1)
  return { version, filing: filing ?? null }
}

/**
 * Liga un archivo de evidencia del RIOHS a su faena (o, en un documento de toda
 * la empresa, comprueba que lo subió quien lo registra). Dentro de la
 * transacción del acto.
 */
export async function assertRiohsEvidenceUpload(client: Client, input: { path: string; userId: string; worksiteId: string | null }): Promise<void> {
  try {
    if (input.worksiteId) {
      await claimPreventionEvidenceUpload(client, { path: input.path, domain: "riohs", worksiteId: input.worksiteId, userId: input.userId })
      return
    }
    const [row] = await client.select().from(preventionEvidenceUploads).where(eq(preventionEvidenceUploads.path, input.path)).limit(1)
    if (!row || row.domain !== "riohs") {
      throw new PreventionEvidenceError("El archivo debe haberse subido a la plataforma desde este formulario.")
    }
    if (row.uploadedByUserId !== input.userId) {
      throw new PreventionEvidenceError("Sólo quien subió el archivo puede adjuntarlo.")
    }
  } catch (error) {
    if (error instanceof PreventionEvidenceError) throw new PreventionDocumentDomainError(error.message)
    throw error
  }
}

function firstIssue(error: { issues: Array<{ message: string }> }): never {
  throw new PreventionDocumentDomainError(error.issues[0]?.message ?? "Revisa los datos de la tramitación.")
}

function assertNotFuture(date: string, message: string) {
  if (date > todayInChile()) throw new PreventionDocumentDomainError(message)
}

export type SaveRiohsFilingResult = {
  filing: PreventionRiohsFiling
  /** Avisos que no impiden guardar. */
  warnings: string[]
}

async function saveStep(
  args: RiohsFilingContext & { documentId: string },
  step: "remision" | "observaciones" | "ingreso_dt" | "revision",
  build: (current: PreventionRiohsFiling | null, tx: Tx, doc: RiohsDocument) => Promise<Partial<typeof preventionRiohsFilings.$inferInsert>> | Partial<typeof preventionRiohsFilings.$inferInsert>,
  options: { requiresConsultation?: boolean } = {},
): Promise<SaveRiohsFilingResult> {
  const doc = await loadRiohsDocument(args.documentId)
  authorizeEdit(doc, args.scope, args.permissions)
  const version = await trackedVersion(doc.id)
  if (!version) throw new PreventionDocumentDomainError("Carga primero el archivo del reglamento: la tramitación va por versión.")

  const filing = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(preventionRiohsFilings)
      .where(and(eq(preventionRiohsFilings.documentId, doc.id), eq(preventionRiohsFilings.versionId, version.id)))
      .for("update")
      .limit(1)
    if (options.requiresConsultation && !current?.consultationSentOn) {
      throw new PreventionDocumentDomainError("Registra primero la remisión del reglamento para observaciones.")
    }
    const patch = await build(current ?? null, tx, doc)
    const now = new Date().toISOString()
    const [saved] = await tx.insert(preventionRiohsFilings).values({
      id: `rhf-${nanoid()}`,
      documentId: doc.id,
      versionId: version.id,
      createdByUserId: args.ctx.userId,
      createdAt: now,
      updatedAt: now,
      ...patch,
    }).onConflictDoUpdate({
      target: [preventionRiohsFilings.documentId, preventionRiohsFilings.versionId],
      set: { ...patch, updatedAt: now },
    }).returning()
    await tx.insert(sstDocumentAudit).values({
      id: `sda-${nanoid()}`,
      documentId: doc.id,
      versionId: version.id,
      action: "edit",
      userId: args.ctx.userId,
      comment: `Tramitación del RIOHS: ${step}`,
      metadata: { riohsFiling: step },
      ip: args.ctx.ip ?? null,
      createdAt: now,
    })
    return saved!
  })

  const warnings = effectiveBeforeThirtyDays(filing.consultationSentOn, filing.effectiveFrom) ? [RIOHS_THIRTY_DAYS_WARNING] : []
  return { filing, warnings }
}

/** Paso 1: remisión para observaciones. Calcula «Observaciones hasta» (+10 días corridos). */
export async function saveRiohsConsultation(args: RiohsFilingContext & { documentId: string; input: unknown }) {
  const parsed = riohsConsultationSchema.safeParse(args.input)
  if (!parsed.success) firstIssue(parsed.error)
  const input = parsed.data
  assertNotFuture(input.consultationSentOn, "La remisión no puede tener fecha futura: registra cuando ocurra.")
  return saveStep(args, "remision", (current) => ({
    consultationSentOn: input.consultationSentOn,
    consultationRecipients: input.recipients,
    consultationMedium: input.medium,
    observationsDueOn: consultationDates(input.consultationSentOn).observationsDueOn,
    effectiveFrom: input.effectiveFrom ?? null,
    // La revisión anual se sugiere desde que rige, sin pisar la que alguien fijó.
    nextReviewDueOn: current?.nextReviewDueOn ?? (input.effectiveFrom ? suggestedNextReviewOn(input.effectiveFrom) : null),
  }))
}

/** Paso 2: observaciones recibidas y qué se resolvió. «Sin observaciones» es un resultado válido. */
export async function saveRiohsObservations(args: RiohsFilingContext & { documentId: string; input: unknown }) {
  const parsed = riohsObservationsSchema.safeParse(args.input)
  if (!parsed.success) firstIssue(parsed.error)
  const input = parsed.data
  return saveStep(args, "observaciones", () => ({
    observationsResolution: input.resolution,
    observationsSummary: input.resolution === "sin_observaciones" ? null : input.summary ?? null,
  }), { requiresConsultation: true })
}

/** Paso 3: ingreso en la web de la Dirección del Trabajo, con folio y comprobante. */
export async function saveRiohsDtFiling(args: RiohsFilingContext & { documentId: string; input: unknown }) {
  const parsed = riohsDtFilingSchema.safeParse(args.input)
  if (!parsed.success) firstIssue(parsed.error)
  const input = parsed.data
  assertNotFuture(input.dtFiledOn, "El ingreso no puede tener fecha futura: registra cuando ocurra.")
  return saveStep(args, "ingreso_dt", async (current, tx, doc) => {
    const evidencePath = input.evidencePath || current?.dtEvidencePath || null
    if (!evidencePath) throw new PreventionDocumentDomainError("Sube el comprobante de ingreso en la Dirección del Trabajo.")
    if (evidencePath !== current?.dtEvidencePath) {
      await assertRiohsEvidenceUpload(tx, { path: evidencePath, userId: args.ctx.userId, worksiteId: doc.worksiteId })
    }
    return { dtFiledOn: input.dtFiledOn, dtFilingReference: input.dtFilingReference, dtEvidencePath: evidencePath }
  })
}

/** Paso 4: fecha de la próxima revisión anual. */
export async function saveRiohsReview(args: RiohsFilingContext & { documentId: string; input: unknown }) {
  const parsed = riohsReviewSchema.safeParse(args.input)
  if (!parsed.success) firstIssue(parsed.error)
  return saveStep(args, "revision", () => ({ nextReviewDueOn: parsed.data.nextReviewDueOn }))
}
