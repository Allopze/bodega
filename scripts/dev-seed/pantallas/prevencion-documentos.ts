import { and, asc, eq, inArray, like, notInArray, notLike, sql as dsql } from "drizzle-orm"
import * as schema from "../../../db/schema"
import { generateCode } from "../../../lib/id"
import { RIOHS_OBSERVATION_RESOLUTIONS } from "../../../lib/prevention/riohs-filing"
import { dateOnly, daysAgo, iso, shortHash, type SeedContext, type SeedResult } from "../shared"

/**
 * Prevención: taxonomía y biblioteca documental, requisitos legales, coordinación con externos,
 * sustancias y residuos, delegados de faena y deudas de constancia.
 * Los casos reservados (Ley Karin) quedan fuera: su contenido es cifrado y la siembra no tiene la llave.
 */

type Seed = SeedContext & { notes: string[]; count: (rows: unknown[]) => void }

export async function seedPrevencionDocumentos(context: SeedContext): Promise<SeedResult> {
  const notes: string[] = []
  let inserted = 0
  const seed: Seed = { ...context, notes, count: (rows) => { inserted += rows.length } }
  if (!context.apply) return result(0, ["dry-run: sin escritura."])
  if (context.base.worksites.length === 0) return result(0, ["Sin faenas activas; no se sembró nada."])

  await removeFillerCategories(seed)
  await seedDocumentTypes(seed)
  await seedDocuments(seed)
  await seedDocumentAccess(seed)
  await seedDocumentLinks(seed)
  await seedRiohsFiling(seed)
  await seedRiohsDelivery(seed)
  await seedLegalRequirements(seed)
  await seedEngagements(seed)
  await seedSubstances(seed)
  await seedWaste(seed)
  await seedDelegates(seed)
  await seedConstancias(seed)
  notes.push("Casos reservados: no se sembraron (encrypted_payload es obligatorio y no hay llave).")
  return result(inserted, notes)
}

function result(inserted: number, notes: string[]): SeedResult {
  return { domain: "pantallas-prevencion-documentos", inserted, skipped: 0, notes }
}

const day = (seed: Seed, ago: number) => dateOnly(daysAgo(seed.today, ago))
const at = (seed: Seed, ago: number) => iso(daysAgo(seed.today, ago))
const sortedSites = (seed: Seed) => [...seed.base.worksites].sort((a, b) => a.id.localeCompare(b.id))
const site = (seed: Seed, index: number) => sortedSites(seed)[index % seed.base.worksites.length]!

/* ── Taxonomía ─────────────────────────────────────────────────────────── */

/** «Demo 1» y «Demo 2» son categorías de relleno sin prefijo `dev-synth-`, que la limpieza no alcanza. */
async function removeFillerCategories(seed: Seed) {
  const removed = await seed.sql`
    delete from sst_document_categories c
    where c.slug in ('demo-1', 'demo-2') and c.name in ('Demo 1', 'Demo 2')
      and not exists (select 1 from sst_document_types t where t.category_slug = c.slug)
      and not exists (select 1 from sst_documents d where d.category_slug = c.slug)
    returning c.slug`
  if (removed.length > 0) seed.notes.push(`Quitadas ${removed.length} categorías de relleno (${removed.map((row) => row.slug).join(", ")}).`)
}

/** Las del catálogo base: el servidor de pruebas las trae, el fixture de las E2E sólo una. */
const CATEGORIES: [slug: string, name: string][] = [
  ["gestion_preventiva", "Gestión preventiva"], ["legal_normativa", "Legal y normativa"], ["capacitacion", "Capacitación e inducciones"],
  ["epp", "EPP"], ["incidentes", "Incidentes y accidentes"], ["comite", "Comité Paritario"], ["emergencias", "Emergencias"],
  ["equipos_vehiculos", "Equipos, vehículos y maquinaria"], ["fiscalizacion", "Fiscalización y auditorías"], ["salud_ocupacional", "Salud ocupacional"],
]

const TYPES: [category: string, code: string, name: string, months: number | null][] = [
  ["legal_normativa", "RIOHS", "Reglamento Interno de Higiene y Seguridad", 12],
  ["gestion_preventiva", "POL-SST", "Política de Seguridad y Salud en el Trabajo", 12],
  ["gestion_preventiva", "PTS", "Procedimiento de trabajo seguro", 12],
  ["capacitacion", "IRL-REG", "Registro de IRL de la faena", null],
  ["epp", "EPP-REG", "Registro de entrega de EPP de la faena", null],
  ["comite", "ACTA-CPHS", "Acta de reunión del Comité Paritario", null],
  ["comite", "ELEC-CPHS", "Acta de elección y constitución del Comité", 24],
  ["emergencias", "PLAN-EMER", "Plan de emergencia y evacuación de la faena", 12],
  ["emergencias", "INF-SIM", "Informe de simulacro", null],
  ["salud_ocupacional", "CERT-MUTUAL", "Certificado del organismo administrador", 6],
  ["salud_ocupacional", "PROTOCOLO", "Protocolo de vigilancia MINSAL", 12],
  ["incidentes", "INF-INV", "Informe de investigación de accidente", null],
  ["fiscalizacion", "ACTA-FISC", "Acta de fiscalización o auditoría", null],
  ["equipos_vehiculos", "CERT-EQUIPO", "Certificación de equipo o accesorio de izaje", 12],
]

async function seedDocumentTypes(seed: Seed) {
  seed.count(await seed.db.insert(schema.sstDocumentCategories)
    .values(CATEGORIES.map(([slug, name], index) => ({ slug, name, sortOrder: (index + 1) * 10, createdAt: at(seed, 200), updatedAt: at(seed, 200) })))
    .onConflictDoNothing().returning({ slug: schema.sstDocumentCategories.slug }))
  const known = new Set((await seed.db.select({ code: schema.sstDocumentTypes.code }).from(schema.sstDocumentTypes)
    .where(notLike(schema.sstDocumentTypes.id, "dev-%"))).map((row) => row.code))
  const rows: (typeof schema.sstDocumentTypes.$inferInsert)[] = TYPES.filter(([, code]) => !known.has(code))
    .map(([categorySlug, code, name, months]) => ({
      id: `dev-sstdt-${categorySlug}-${code.toLowerCase()}`, categorySlug, code, name,
      defaultConfidentiality: code === "INF-INV" ? "restringido" : "publico_interno",
      defaultValidityMonths: months, createdAt: at(seed, 200), updatedAt: at(seed, 200),
    }))
  if (rows.length > 0) seed.count(await seed.db.insert(schema.sstDocumentTypes).values(rows).onConflictDoNothing().returning({ id: schema.sstDocumentTypes.id }))
}

/* ── Biblioteca documental ─────────────────────────────────────────────── */

type Doc = {
  key: string; type: string; title: string; code: string
  /** Índice de faena; `null` = corporativo. */
  faena: number | null
  ago: number; validDays: number | null
  status?: "vigente" | "en_revision" | "borrador" | "vencido" | "archivado"
  sensitive?: boolean; ack?: boolean; folder?: "faenas" | "antiguos"
}

const DOCS: Doc[] = [
  { key: "riohs", type: "RIOHS", code: "RIOHS-01", title: "Reglamento Interno de Orden, Higiene y Seguridad 2026", faena: null, ago: 210, validDays: 365, ack: true },
  { key: "politica", type: "POL-SST", code: "POL-SST-01", title: "Política de Seguridad y Salud en el Trabajo", faena: null, ago: 190, validDays: 365 },
  { key: "pts-motosierra", type: "PTS", code: "PTS-012", title: "PTS volteo y trozado con motosierra", faena: 0, ago: 150, validDays: 365, ack: true },
  { key: "pts-combustible", type: "PTS", code: "PTS-018", title: "PTS carga de combustible en faena", faena: 1, ago: 120, validDays: 365 },
  { key: "pts-bloqueo", type: "PTS", code: "PTS-021", title: "PTS bloqueo y etiquetado de equipos en mantención", faena: 2, ago: 340, validDays: 365 },
  { key: "pts-altura", type: "PTS", code: "PTS-023", title: "PTS trabajo en altura sobre equipos", faena: 3, ago: 12, validDays: null, status: "en_revision" },
  { key: "plan-emer", type: "PLAN-EMER", code: "PE-01", title: "Plan de emergencia y evacuación ante incendio forestal", faena: 0, ago: 90, validDays: 365 },
  { key: "acta-cphs", type: "ACTA-CPHS", code: "CPHS-11", title: "Acta reunión ordinaria del Comité Paritario", faena: 0, ago: 25, validDays: null },
  { key: "mutual", type: "CERT-MUTUAL", code: "CERT-TASA", title: "Certificado de tasa de accidentabilidad del organismo administrador", faena: null, ago: 200, validDays: 180, status: "vencido" },
  { key: "protocolo-ruido", type: "PROTOCOLO", code: "PREXOR-01", title: "Programa de vigilancia de exposición a ruido (PREXOR)", faena: 1, ago: 100, validDays: 365 },
  { key: "izaje", type: "CERT-EQUIPO", code: "IZ-004", title: "Certificación de eslingas y grilletes del taller", faena: 4, ago: 355, validDays: 365 },
  { key: "inv-mano", type: "INF-INV", code: "INV-07", title: "Investigación de accidente: atrapamiento de mano en taller", faena: 1, ago: 45, validDays: null, sensitive: true },
  { key: "inv-caida", type: "INF-INV", code: "INV-08", title: "Investigación de accidente: caída a distinto nivel desde camión", faena: 2, ago: 18, validDays: null, sensitive: true },
  { key: "aptitud", type: "CERT-MUTUAL", code: "APT-02", title: "Nómina de aptitud para trabajo en altura", faena: 0, ago: 60, validDays: 365, sensitive: true },
  { key: "irl", type: "IRL-REG", code: "IRL-07", title: "Registro de información de riesgos laborales del turno", faena: 5, ago: 30, validDays: null, folder: "faenas" },
  { key: "epp", type: "EPP-REG", code: "EPP-05", title: "Registro de entrega de EPP de la faena", faena: 4, ago: 8, validDays: null, status: "borrador", folder: "faenas" },
  { key: "old-pts", type: "PTS", code: "PTS-003", title: "PTS volteo con motosierra (edición 2023)", faena: 0, ago: 800, validDays: 365, status: "archivado", folder: "antiguos" },
  { key: "old-plan", type: "PLAN-EMER", code: "PE-00", title: "Plan de emergencia 2024", faena: 1, ago: 720, validDays: 365, status: "archivado", folder: "antiguos" },
  { key: "old-pol", type: "POL-SST", code: "POL-SST-00", title: "Política de SST anterior a la actualización por el DS 44", faena: null, ago: 760, validDays: null, status: "archivado" },
]

async function seedFolders(seed: Seed) {
  const owner = seed.actor("dev-prev")
  const folder = (id: string, name: string, archived: boolean) => ({
    id, name, slug: id, createdBy: owner, archivedAt: archived ? at(seed, 40) : null, createdAt: at(seed, 400), updatedAt: at(seed, archived ? 40 : 400),
  })
  seed.count(await seed.db.insert(schema.sstDocumentFolders)
    .values([folder("dev-sdf-faenas", "Registros de faena", false), folder("dev-sdf-antiguos", "Versiones retiradas 2023-2024", true)])
    .onConflictDoNothing().returning({ id: schema.sstDocumentFolders.id }))
}

async function seedDocuments(seed: Seed) {
  await seedFolders(seed)
  const types = await seed.db.select().from(schema.sstDocumentTypes)
  for (const doc of DOCS) {
    const type = types.find((row) => row.code === doc.type)
    if (!type) seed.notes.push(`Sin tipo documental ${doc.type}; se omite «${doc.title}».`)
    else await insertDocument(seed, doc, type)
  }
  await seedAcknowledgments(seed)
}

async function insertDocument(seed: Seed, doc: Doc, type: typeof schema.sstDocumentTypes.$inferSelect) {
  const owner = seed.actor("dev-prev")
  const faena = seed.actor("dev-prev-faena")
  const id = `dev-doc-${doc.key}`
  const versionId = `${id}-v1`
  const status = doc.status ?? "vigente"
  const approved = status === "vigente" || status === "vencido" || status === "archivado"
  const effectiveFrom = approved ? day(seed, doc.ago) : null
  const expiresAt = doc.validDays === null ? null : day(seed, doc.ago - doc.validDays)
  const approval = approved
    ? { reviewedBy: owner, approvedBy: seed.actors.adminUserId, approvedAt: at(seed, doc.ago) }
    : { reviewedBy: null, approvedBy: null, approvedAt: null }
  seed.count(await seed.db.insert(schema.sstDocuments).values({
    id, categorySlug: type.categorySlug, typeId: type.id, internalCode: doc.code, title: doc.title,
    folderId: doc.folder ? `dev-sdf-${doc.folder}` : null,
    worksiteId: doc.faena === null ? null : site(seed, doc.faena).id,
    status, confidentiality: doc.sensitive ? "sensible" : "publico_interno",
    dataClass: doc.sensitive ? "sensitive_preventive" : "operational",
    currentVersionId: approved ? versionId : null, effectiveFrom, expiresAt,
    responsibleUserId: doc.faena === null ? owner : faena, uploadedBy: faena, ...approval,
    requiresAcknowledgment: Boolean(doc.ack), checksum: shortHash(id),
    createdAt: at(seed, doc.ago + 6), updatedAt: at(seed, doc.ago),
  }).onConflictDoNothing().returning({ id: schema.sstDocuments.id }))
  seed.count(await seed.db.insert(schema.sstDocumentVersions).values({
    id: versionId, documentId: id, version: 1, status: status === "vencido" ? "vigente" : status,
    fileName: `${doc.key}.pdf`, storageName: `${id}.pdf`, filePath: `dev/prevencion-documentos/${doc.key}.pdf`,
    mimeType: "application/pdf", fileSize: 184_000, checksum: shortHash(versionId),
    effectiveFrom, effectiveTo: expiresAt, changelog: "Primera edición cargada en la plataforma.",
    uploadedBy: faena, ...approval, createdAt: at(seed, doc.ago + 6), updatedAt: at(seed, doc.ago),
  }).onConflictDoNothing().returning({ id: schema.sstDocumentVersions.id }))
}

async function seedAcknowledgments(seed: Seed) {
  const versions = (await seed.db.select({ id: schema.sstDocumentVersions.id }).from(schema.sstDocumentVersions)
    .where(inArray(schema.sstDocumentVersions.id, ["dev-doc-riohs-v1", "dev-doc-pts-motosierra-v1"]))).map((row) => row.id)
  const signers = [...new Set(["dev-prev-faena", "dev-jt", "dev-sup-faena", "dev-mecanico"].map(seed.actor))]
  const rows = versions.flatMap((versionId) => signers.map((userId, index) => ({
    id: `dev-ack-${versionId}-${index + 1}`, versionId, userId, method: "digital",
    signature: "Recibí y leí el documento.", acknowledgedAt: at(seed, 100 - index * 7),
  })))
  if (rows.length > 0) seed.count(await seed.db.insert(schema.sstDocumentAcknowledgments).values(rows).onConflictDoNothing().returning({ id: schema.sstDocumentAcknowledgments.id }))
}

/** Aperturas y descargas de los documentos sensibles: alimentan la auditoría de accesos. */
async function seedDocumentAccess(seed: Seed) {
  const users = ["dev-prev", "dev-prev-faena", "dev-gerente-legal", "dev-admin"].map(seed.actor)
  const documents = await seed.db.select({ id: schema.sstDocuments.id }).from(schema.sstDocuments)
    .where(and(like(schema.sstDocuments.id, "dev-doc-%"), eq(schema.sstDocuments.confidentiality, "sensible")))
    .orderBy(asc(schema.sstDocuments.id))
  const rows = documents.flatMap((doc, d) => [0, 1, 2, 3].map((n) => ({
    id: `dev-sda-${doc.id}-${n + 1}`, documentId: doc.id, versionId: `${doc.id}-v1`, action: n === 2 ? "download" : "view",
    userId: users[(d + n) % users.length]!, createdAt: at(seed, 1 + d * 2 + n * 4),
  })))
  if (rows.length > 0) seed.count(await seed.db.insert(schema.sstDocumentAudit).values(rows).onConflictDoNothing().returning({ id: schema.sstDocumentAudit.id }))
}

/** Vínculos a personas con solicitud de derechos (para que su ficha tenga registros) y a riesgos de la MIPER. */
async function seedDocumentLinks(seed: Seed) {
  const requests = await seed.db.select({ worker: schema.preventionPrivacyRequests.subjectWorkerId })
    .from(schema.preventionPrivacyRequests).orderBy(asc(schema.preventionPrivacyRequests.id))
  // Una base puede no tener todos los tipos documentales, y entonces falta el documento.
  const present = new Set((await seed.db.select({ id: schema.sstDocuments.id }).from(schema.sstDocuments).where(like(schema.sstDocuments.id, "dev-doc-%"))).map((row) => row.id))
  const docs = ["dev-doc-inv-mano", "dev-doc-inv-caida", "dev-doc-aptitud", "dev-doc-pts-motosierra"]
  const links = requests.flatMap((request, index) => request.worker
    ? [docs[index % docs.length]!, "dev-doc-riohs"].map((documentId, n) => ({
        id: `dev-sdl-${index + 1}-${n + 1}`, documentId, entityType: "worker", entityId: request.worker!,
        createdByUserId: seed.actor("dev-prev"), createdAt: at(seed, 15 + index),
      }))
    : []).filter((link) => present.has(link.documentId))
  if (links.length > 0) seed.count(await seed.db.insert(schema.sstDocumentLinks).values(links).onConflictDoNothing().returning({ id: schema.sstDocumentLinks.id }))

  const entries = await seed.db.select({ id: schema.preventionRiskEntries.id }).from(schema.preventionRiskEntries)
    .orderBy(asc(schema.preventionRiskEntries.id)).limit(6)
  const riskLinks = entries.map((entry, index) => ({
    id: `dev-sdrl-${index + 1}`, documentId: ["dev-doc-pts-motosierra", "dev-doc-pts-combustible", "dev-doc-pts-bloqueo"][index % 3]!,
    riskEntryId: entry.id, createdByUserId: seed.actor("dev-prev"),
  })).filter((link) => present.has(link.documentId))
  if (riskLinks.length > 0) seed.count(await seed.db.insert(schema.sstDocumentRiskLinks).values(riskLinks).onConflictDoNothing().returning({ id: schema.sstDocumentRiskLinks.id }))
}

const RIOHS_CONSULTATION = {
  consultationRecipients: ["cphs_delegado", "personas_trabajadoras"], consultationMedium: "correo_electronico", observationsResolution: "incorporadas",
  observationsSummary: "Se pidió precisar el uso de teléfono en equipos en movimiento. Quedó en el capítulo de prohibiciones.",
}

async function seedRiohsFiling(seed: Seed) {
  seed.count(await seed.db.insert(schema.preventionRiohsFilings).values({
    id: "dev-riohs-filing-1", documentId: "dev-doc-riohs", versionId: "dev-doc-riohs-v1",
    consultationSentOn: day(seed, 250), ...RIOHS_CONSULTATION,
    observationsDueOn: day(seed, 240), effectiveFrom: day(seed, 210),
    dtFiledOn: day(seed, 205), dtFilingReference: "DT-RIOHS-48213", nextReviewDueOn: day(seed, -155),
    createdByUserId: seed.actor("dev-prev"), createdAt: at(seed, 250), updatedAt: at(seed, 205),
  }).onConflictDoNothing().returning({ id: schema.preventionRiohsFilings.id }))
  // Una corrida anterior guardó textos donde la pantalla espera una opción de la lista, y los campos salían en blanco.
  await seed.db.update(schema.preventionRiohsFilings).set({ ...RIOHS_CONSULTATION, observationsDueOn: day(seed, 240) })
    .where(and(eq(schema.preventionRiohsFilings.id, "dev-riohs-filing-1"), notInArray(schema.preventionRiohsFilings.observationsResolution, [...RIOHS_OBSERVATION_RESOLUTIONS])))
}

/**
 * El Reglamento ya entregado a toda la dotación. Sin esto, la tarea diaria del programa anual lo reparte con el plazo
 * vencido y cada mañana avisa (y manda correos) por cada persona.
 */
async function seedRiohsDelivery(seed: Seed) {
  const versionId = "dev-doc-riohs-v1"
  const targets = schema.sstDocumentDistributionTargets
  const [version] = await seed.db.select({ id: schema.sstDocumentVersions.id }).from(schema.sstDocumentVersions)
    .where(eq(schema.sstDocumentVersions.id, versionId))
  if (!version) return
  const staff = await seed.db.select({ id: schema.workers.id, worksiteId: schema.workers.worksiteId, position: schema.workers.position })
    .from(schema.workers).where(eq(schema.workers.isActive, true)).orderBy(asc(schema.workers.id))
  const accounts = new Map((await seed.db.select({ id: schema.users.id, workerId: schema.users.workerId }).from(schema.users)
    .where(eq(schema.users.isActive, true))).flatMap((user) => user.workerId ? [[user.workerId, user.id] as const] : []))
  const owner = seed.actor("dev-prev")
  const rows = staff.map((worker, index) => {
    const received = at(seed, 206 - (index % 24))
    // Sin teléfono ni correo: firmó la lista en papel de su faena.
    const onPaper = !accounts.has(worker.id) && index % 9 === 4
    return {
      id: `dev-sdd-riohs-${worker.id}`, versionId, workerId: worker.id, userId: accounts.get(worker.id) ?? null,
      assignmentReason: "Entrega del Reglamento Interno 2026 a toda la dotación.", worksiteId: worker.worksiteId,
      positionSnapshot: worker.position, companySnapshot: "Chome", assignedByUserId: owner,
      assignedAt: at(seed, 209), dueAt: at(seed, 180), createdAt: at(seed, 209), updatedAt: received,
      ...(onPaper ? {
        status: "exento", exemptedByUserId: owner, exemptedAt: received, exemptionReason: "Recibió el ejemplar impreso y firmó la lista de su faena.",
        exemptionMedium: "entrega_personal", exemptionEvidencePath: `dev/prevencion-documentos/entrega-riohs-${worker.worksiteId ?? "general"}.pdf`,
      } : { status: "acusado" }),
    }
  })
  if (rows.length === 0) return
  seed.count(await seed.db.insert(targets).values(rows).onConflictDoNothing().returning({ id: targets.id }))
  // Las que repartió la tarea diaria antes de esta siembra se dan por recibidas.
  await seed.db.update(targets).set({ status: "acusado", updatedAt: iso(seed.today) })
    .where(and(eq(targets.versionId, versionId), eq(targets.status, "pendiente")))
  const receipts = staff.flatMap((worker, index) => {
    const userId = accounts.get(worker.id)
    return userId ? [{
      id: `dev-ack-riohs-${worker.id}`, versionId, userId, method: "digital", signature: "Recibí y leí el documento.",
      acknowledgedAt: at(seed, 206 - (index % 24)),
    }] : []
  })
  if (receipts.length > 0) seed.count(await seed.db.insert(schema.sstDocumentAcknowledgments).values(receipts).onConflictDoNothing().returning({ id: schema.sstDocumentAcknowledgments.id }))
}

/* ── Acciones correctivas propias ──────────────────────────────────────── */

async function ensureCapa(seed: Seed, input: {
  id: string; sourceType: "legal_requirement" | "external_engagement"; sourceId: string; worksiteId: string
  finding: string; action: string; dueInDays: number; status: "pending" | "in_progress"; priority: "medium" | "high"
}) {
  const [existing] = await seed.db.select({ id: schema.preventionCapaActions.id }).from(schema.preventionCapaActions)
    .where(eq(schema.preventionCapaActions.id, input.id))
  if (existing) return
  const year = seed.today.getUTCFullYear()
  const [next] = await seed.sql`select next_document_code('CAPA', ${year}) as n`
  seed.count(await seed.db.insert(schema.preventionCapaActions).values({
    id: input.id, code: generateCode("CAPA", Number(next!.n), year), sourceType: input.sourceType, sourceId: input.sourceId,
    sourceItemId: input.id, worksiteId: input.worksiteId, finding: input.finding, actionDescription: input.action,
    responsibleUserId: seed.actor("dev-prev-faena"), priority: input.priority, targetDate: day(seed, -input.dueInDays),
    status: input.status, createdByUserId: seed.actor("dev-prev"), createdAt: at(seed, 20), updatedAt: at(seed, 20),
  }).onConflictDoNothing().returning({ id: schema.preventionCapaActions.id }))
}

/* ── Requisitos legales ────────────────────────────────────────────────── */

type Requirement = {
  code: string; authority: string; source: string; reference: string; article: string
  topic: string; requirement: string; evidence: string; frequency: string
  type?: "regulatory" | "contractual"; status?: "draft" | "in_review"
}

const REQUIREMENTS: Requirement[] = [
  { code: "L16744-66", authority: "SUSESO", source: "Ley 16.744", reference: "Seguro contra accidentes del trabajo y enfermedades profesionales", article: "Art. 66", topic: "Organización preventiva", requirement: "Mantener Comité Paritario de Higiene y Seguridad en cada faena con más de 25 personas.", evidence: "Acta de constitución y actas de reunión", frequency: "Mensual" },
  { code: "L16744-76", authority: "SUSESO", source: "Ley 16.744", reference: "Seguro contra accidentes del trabajo y enfermedades profesionales", article: "Art. 76", topic: "Accidentes", requirement: "Denunciar al organismo administrador todo accidente o enfermedad que pueda ocasionar incapacidad o muerte.", evidence: "DIAT o DIEP presentada", frequency: "Por evento" },
  { code: "CT-184", authority: "Dirección del Trabajo", source: "Código del Trabajo", reference: "DFL 1 de 2002", article: "Art. 184", topic: "Deber de protección", requirement: "Tomar todas las medidas necesarias para proteger eficazmente la vida y salud de los trabajadores.", evidence: "Matriz de riesgos, programa preventivo y registros", frequency: "Permanente" },
  { code: "DS594-45", authority: "SEREMI de Salud", source: "DS 594", reference: "Condiciones sanitarias y ambientales en los lugares de trabajo", article: "Art. 45", topic: "Incendio", requirement: "Contar con extintores donde exista riesgo de incendio, del tipo y cantidad que corresponda.", evidence: "Inspección mensual de extintores y certificado de mantención", frequency: "Mensual" },
  { code: "DS594-53", authority: "SEREMI de Salud", source: "DS 594", reference: "Condiciones sanitarias y ambientales en los lugares de trabajo", article: "Art. 53", topic: "Elementos de protección", requirement: "Proporcionar sin costo los elementos de protección personal adecuados al riesgo.", evidence: "Registro de entrega de EPP firmado", frequency: "Por entrega" },
  { code: "DS594-12", authority: "SEREMI de Salud", source: "DS 594", reference: "Condiciones sanitarias y ambientales en los lugares de trabajo", article: "Art. 12", topic: "Saneamiento", requirement: "Disponer de agua potable para consumo y necesidades básicas en el lugar de trabajo.", evidence: "Guías de entrega de agua y análisis de potabilidad", frequency: "Semanal" },
  { code: "DS44-7", authority: "Ministerio del Trabajo", source: "DS 44", reference: "Gestión preventiva de riesgos laborales", article: "Art. 7", topic: "Matriz de riesgos", requirement: "Identificar peligros y evaluar riesgos, y mantener la matriz actualizada.", evidence: "Matriz MIPER publicada", frequency: "Anual" },
  { code: "DS44-15", authority: "Ministerio del Trabajo", source: "DS 44", reference: "Gestión preventiva de riesgos laborales", article: "Art. 15", topic: "Información de riesgos", requirement: "Informar a cada persona los riesgos de sus labores antes de iniciarlas.", evidence: "Registro de información de riesgos firmado", frequency: "Al ingreso y ante cambios" },
  { code: "DS43-ALM", authority: "SEREMI de Salud", source: "DS 43", reference: "Almacenamiento de sustancias peligrosas", article: "Título II", topic: "Sustancias peligrosas", requirement: "Almacenar las sustancias peligrosas en recintos señalizados, separadas por incompatibilidad y con sus hojas de seguridad.", evidence: "Inspección del recinto y hojas de seguridad vigentes", frequency: "Mensual" },
  { code: "DS148-31", authority: "SEREMI de Salud", source: "DS 148", reference: "Manejo de residuos peligrosos", article: "Art. 31", topic: "Residuos peligrosos", requirement: "No almacenar residuos peligrosos por más de seis meses en el sitio de la faena.", evidence: "Registro de retiros y declaraciones SIDREP", frequency: "Semestral" },
  { code: "DS148-8", authority: "SEREMI de Salud", source: "DS 148", reference: "Manejo de residuos peligrosos", article: "Art. 8", topic: "Residuos peligrosos", requirement: "Usar contenedores en buen estado, cerrados y resistentes para los residuos peligrosos.", evidence: "Inspección del sitio de acopio", frequency: "Mensual" },
  { code: "MAND-REG", authority: "Empresa mandante", source: "Reglamento especial de contratistas", reference: "Contrato de servicios forestales", article: "Cláusula 8.2", topic: "Contratistas", requirement: "Entregar cada mes la dotación, las horas trabajadas y los accidentes del período.", evidence: "Informe mensual al mandante", frequency: "Mensual", type: "contractual" },
  { code: "CT-211A", authority: "Dirección del Trabajo", source: "Código del Trabajo", reference: "Ley 21.643", article: "Art. 211-A", topic: "Acoso y violencia", requirement: "Contar con protocolo de prevención del acoso sexual, laboral y la violencia en el trabajo.", evidence: "Protocolo difundido", frequency: "Anual", status: "in_review" },
  { code: "DS44-16", authority: "Ministerio del Trabajo", source: "DS 44", reference: "Gestión preventiva de riesgos laborales", article: "Art. 16", topic: "Capacitación", requirement: "Capacitar en prevención a las personas trabajadoras.", evidence: "Registro de asistencia y certificados", frequency: "Cada dos años", status: "draft" },
]

const requirementId = (code: string) => `dev-req-${code.toLowerCase()}`

async function seedLegalRequirements(seed: Seed) {
  const author = seed.actor("dev-prev")
  const approver = seed.actors.adminUserId
  const rows: (typeof schema.preventionLegalRequirements.$inferInsert)[] = REQUIREMENTS.map((item, index) => {
    const published = !item.status
    const ago = 180 - index * 4
    return {
      id: requirementId(item.code), code: item.code, requirementVersion: 1, sourceType: item.type ?? "regulatory",
      authority: item.authority, sourceTitle: item.source, sourceReference: item.reference, article: item.article,
      requirement: item.requirement, versionLabel: "Texto vigente", validFrom: day(seed, 400), topic: item.topic,
      chomeRole: item.type === "contractual" ? "Contratista" : "Empleador", evidenceRequired: item.evidence, frequency: item.frequency,
      status: item.status ?? "published", createdByUserId: author,
      reviewedByUserId: published ? author : null, reviewedAt: published ? at(seed, ago) : null,
      approvedByUserId: published ? approver : null, approvedAt: published ? at(seed, ago - 1) : null,
      publishedByUserId: published ? approver : null, publishedAt: published ? at(seed, ago - 2) : null,
      publishedHashSha256: published ? shortHash(`${item.code}|${item.article}|${item.requirement}`) : null,
      createdAt: at(seed, ago + 5), updatedAt: at(seed, published ? ago - 2 : 10),
    }
  })
  seed.count(await seed.db.insert(schema.preventionLegalRequirements).values(rows).onConflictDoNothing().returning({ id: schema.preventionLegalRequirements.id }))
  const published = REQUIREMENTS.filter((item) => !item.status)
  for (const [s, worksite] of sortedSites(seed).entries()) {
    for (const [r, item] of published.entries()) await seedApplicability(seed, item, worksite.id, s, r)
  }
}

const GAPS: Record<string, [finding: string, action: string]> = {
  "DS594-45": ["Dos extintores del taller con carga vencida.", "Enviar a recarga y dejar equipos de reemplazo."],
  "DS148-31": ["Tambores de aceite usado con más de seis meses acopiados.", "Coordinar retiro con gestor autorizado."],
  "DS43-ALM": ["Pañol sin separación entre inflamables y corrosivos.", "Instalar estantería separada y señalizar."],
  "DS594-12": ["Sin análisis de potabilidad del estanque de la faena.", "Solicitar muestreo al laboratorio."],
  "DS44-15": ["Personas reasignadas sin registro de información de riesgos.", "Realizar la inducción y archivar los registros firmados."],
}

/** Pronunciamiento de un requisito en una faena, con su evaluación (y acción correctiva si hay brecha). */
async function seedApplicability(seed: Seed, item: Requirement, worksiteId: string, s: number, r: number) {
  const assessor = seed.actor("dev-prev-faena")
  const id = `dev-appl-${item.code.toLowerCase()}-${worksiteId}`
  const notApplicable = item.code === "L16744-66" && s >= 4
  const gap = GAPS[item.code]
  const slot = (r + s * 2) % 9
  const compliance = notApplicable ? "not_applicable" : gap && slot === 0 ? "noncompliant" : gap && slot < 3 ? "partial" : slot === 8 ? "not_assessed" : "compliant"
  const assessed = compliance !== "not_assessed" && !notApplicable
  const ago = 12 + ((r * 7 + s * 3) % 70)
  seed.count(await seed.db.insert(schema.preventionLegalApplicabilities).values({
    id, requirementId: requirementId(item.code), worksiteId,
    applicabilityStatus: notApplicable ? "not_applicable" : "applicable",
    rationale: notApplicable ? "La faena tiene menos de 26 personas: corresponde delegado, no comité." : "Aplica a las labores que se ejecutan en la faena.",
    responsibleUserId: assessor, responsibleSnapshot: "Prevencionista de faena",
    evidenceReference: assessed ? item.evidence : null, evidenceDueAt: day(seed, ago - 90),
    complianceStatus: compliance, assessedByUserId: assessed ? assessor : null, assessedAt: assessed ? at(seed, ago) : null,
    approvedByUserId: seed.actor("dev-prev"), approvedAt: at(seed, 120), createdAt: at(seed, 125), updatedAt: at(seed, ago),
  }).onConflictDoNothing().returning({ id: schema.preventionLegalApplicabilities.id }))
  if (!assessed) return

  const failed = (compliance === "partial" || compliance === "noncompliant") && gap
  const capaId = failed ? `dev-capa-${id}` : null
  if (capaId && gap) {
    await ensureCapa(seed, {
      id: capaId, sourceType: "legal_requirement", sourceId: requirementId(item.code), worksiteId, finding: gap[0], action: gap[1],
      dueInDays: 20 - ((s * 11) % 30), status: s % 2 ? "in_progress" : "pending", priority: compliance === "noncompliant" ? "high" : "medium",
    })
  }
  seed.count(await seed.db.insert(schema.preventionLegalAssessments).values({
    id: `dev-assess-${item.code.toLowerCase()}-${worksiteId}`, applicabilityId: id, status: compliance,
    finding: failed ? gap[0] : "Se revisó la evidencia en terreno sin observaciones.", evidenceReference: item.evidence,
    capaActionId: capaId, assessedByUserId: assessor, assessedAt: at(seed, ago), nextAssessmentAt: day(seed, ago - 180), createdAt: at(seed, ago),
  }).onConflictDoNothing().returning({ id: schema.preventionLegalAssessments.id }))
}

/* ── Coordinación con mandantes, fiscalizaciones y mutual ──────────────── */

type Engagement = {
  key: string; kind: "coordinacion" | "fiscalizacion" | "organismo_administrador"; faena: number; ago: number
  counterparty: string; type: string; subject: string; summary: string; reference?: string
  delivered?: boolean; closed?: boolean; inspector?: string; dueInDays?: number
  measure?: [finding: string, action: string]
}

const ENGAGEMENTS: Engagement[] = [
  { key: "mand-inicio", kind: "coordinacion", faena: 0, ago: 75, type: "mandante", counterparty: "Forestal Los Robles SpA", subject: "Reunión de coordinación preventiva de inicio de temporada", summary: "Se intercambiaron riesgos del predio, rutas de evacuación y contactos de emergencia.", closed: true },
  { key: "mand-entrega", kind: "coordinacion", faena: 1, ago: 33, type: "mandante", counterparty: "Celulosa del Sur S.A.", subject: "Entrega de matriz de riesgos y plan de emergencia al mandante", summary: "Se envió la matriz vigente y el plan de emergencia del contrato.", delivered: true, closed: true },
  { key: "contratista-grua", kind: "coordinacion", faena: 2, ago: 9, type: "contratista", counterparty: "Transportes Ñielol Ltda.", subject: "Maniobras simultáneas en patio de acopio", summary: "Se acordó horario separado para carguío y mantención.", measure: ["Cruce de peatones y camiones en el patio.", "Demarcar pasillo peatonal y designar señalero."] },
  { key: "dt-jornada", kind: "fiscalizacion", faena: 3, ago: 28, type: "direccion_trabajo", counterparty: "Inspección Provincial del Trabajo", subject: "Fiscalización de registro de asistencia y EPP", summary: "Se revisaron contratos, registro de asistencia y entregas de EPP.", reference: "Acta 1402/2026/317", inspector: "Fiscalizadora de turno", dueInDays: 12, measure: ["Registro de EPP sin firma en dos entregas.", "Regularizar firmas y revisar el resto de las entregas del mes."] },
  { key: "seremi-sanit", kind: "fiscalizacion", faena: 4, ago: 96, type: "seremi_salud", counterparty: "SEREMI de Salud del Biobío", subject: "Fiscalización de condiciones sanitarias del comedor y baños", summary: "Sin sanción; se dejaron dos observaciones menores.", reference: "Acta SEREMI 08-2291", inspector: "Inspector sanitario", closed: true },
  { key: "mutual-ruido", kind: "organismo_administrador", faena: 1, ago: 51, type: "organismo_administrador", counterparty: "Mutual de Seguridad", subject: "Visita técnica por evaluación de ruido en taller", summary: "Mediciones sobre el nivel de acción en el puesto de soldadura.", reference: "Informe MS-RU-5521", measure: ["Exposición a ruido sobre el nivel de acción en soldadura.", "Incorporar al programa de vigilancia y entregar protección auditiva."] },
  { key: "mutual-asesoria", kind: "organismo_administrador", faena: 5, ago: 14, type: "organismo_administrador", counterparty: "Mutual de Seguridad", subject: "Asesoría para constituir la organización preventiva", summary: "Se revisaron obligaciones según dotación.", reference: "Visita MS-10877" },
  { key: "mand-mensual", kind: "coordinacion", faena: 0, ago: 3, type: "mandante", counterparty: "Forestal Los Robles SpA", subject: "Reunión mensual de seguridad del contrato", summary: "Se revisaron incidentes del mes y restricciones por alerta de incendios.", measure: ["Cuadrillas sin vigía definido en días de alerta roja.", "Designar vigía por cuadrilla y registrarlo en la charla diaria."] },
]

const ENGAGEMENT_PREFIX = { coordinacion: "COORD", fiscalizacion: "FISC", organismo_administrador: "OAL" } as const

async function seedEngagements(seed: Seed) {
  for (const item of ENGAGEMENTS) {
    const id = `dev-peng-${item.key}`
    const worksiteId = site(seed, item.faena).id
    await insertEngagement(seed, item, id, worksiteId)
    if (item.measure) {
      await ensureCapa(seed, {
        id: `dev-capa-${id}`, sourceType: "external_engagement", sourceId: id, worksiteId,
        finding: item.measure[0], action: item.measure[1], dueInDays: 15, status: "in_progress", priority: "medium",
      })
    }
  }
}

async function insertEngagement(seed: Seed, item: Engagement, id: string, worksiteId: string) {
  const [existing] = await seed.db.select({ id: schema.preventionExternalEngagements.id }).from(schema.preventionExternalEngagements)
    .where(eq(schema.preventionExternalEngagements.id, id))
  if (existing) return
  const author = seed.actor("dev-prev-faena")
  const year = daysAgo(seed.today, item.ago).getUTCFullYear()
  const [next] = await seed.sql`select next_document_code(${ENGAGEMENT_PREFIX[item.kind]}, ${year}) as n`
  const coordination = item.kind === "coordinacion"
  seed.count(await seed.db.insert(schema.preventionExternalEngagements).values({
    id, code: generateCode(ENGAGEMENT_PREFIX[item.kind], Number(next!.n), year), worksiteId, kind: item.kind,
    direction: item.delivered ? "delivered" : "received", counterpartyType: item.type, counterpartyName: item.counterparty,
    occurredOn: day(seed, item.ago), subject: item.subject, summary: item.summary,
    outcome: item.closed ? "Compromisos cumplidos y acta archivada." : null, officialReference: item.reference ?? null,
    infoTypes: coordination ? ["riesgos", "medidas", "plan_emergencia"] : null,
    receivedInfoTypes: coordination && !item.delivered ? ["riesgos", "plan_emergencia"] : null,
    inspectorName: item.inspector ?? null, actDate: item.inspector ? day(seed, item.ago) : null,
    complianceDueOn: item.dueInDays ? day(seed, -item.dueInDays) : null,
    closedAt: item.closed ? at(seed, item.ago - 2) : null, closedByUserId: item.closed ? author : null,
    createdByUserId: author, createdAt: at(seed, item.ago), updatedAt: at(seed, item.ago),
  }).onConflictDoNothing().returning({ id: schema.preventionExternalEngagements.id }))
}

/* ── Sustancias peligrosas, entregas de HDS y lodos ────────────────────── */

const SUBSTANCES = [
  { key: "diesel", name: "Petróleo diésel", match: "di[eé]sel|petr[oó]leo", classes: ["inflamable", "peligro_salud", "peligro_ambiental"], un: "UN1202", sds: 300, storage: "Estanque con pretil, lejos de fuentes de calor.", bad: "Oxidantes fuertes." },
  { key: "hidraulico", name: "Aceite hidráulico ISO VG 68", match: "hidr[aá]ulico", classes: ["peligro_ambiental"], un: null, sds: 420, storage: "Tambores sobre bandeja antiderrame, bajo techo.", bad: "Oxidantes." },
  { key: "grasa", name: "Grasa multipropósito EP-2", match: "grasa", classes: ["irritante"], un: null, sds: 150, storage: "Baldes cerrados en el pañol.", bad: "Oxidantes fuertes." },
  { key: "thinner", name: "Diluyente thinner acrílico", match: "thinner|diluyente", classes: ["inflamable", "irritante", "peligro_salud"], un: "UN1263", sds: 2100, storage: "Gabinete de inflamables con ventilación.", bad: "Oxidantes y ácidos." },
  { key: "soda", name: "Soda cáustica en escamas", match: "soda c[aá]ustica|hidr[oó]xido de sodio", classes: ["corrosivo"], un: "UN1823", sds: 200, storage: "Envase cerrado, seco y separado de ácidos.", bad: "Ácidos, aluminio y agua en exceso." },
  { key: "refrigerante", name: "Refrigerante anticongelante con etilenglicol", match: "refrigerante|anticongelante", classes: ["toxico_agudo", "peligro_salud"], un: null, sds: null, storage: "Bidones rotulados en el pañol de lubricantes.", bad: "Oxidantes." },
]

async function seedSubstances(seed: Seed) {
  const positions = await seed.db.select({ id: schema.workerPositions.id }).from(schema.workerPositions)
    .where(dsql`${schema.workerPositions.id} <> 'worker-position-unclassified'`).orderBy(asc(schema.workerPositions.id)).limit(4)
  const entries = await seed.db.select({ id: schema.preventionRiskEntries.id }).from(schema.preventionRiskEntries)
    .orderBy(asc(schema.preventionRiskEntries.id)).limit(SUBSTANCES.length)
  for (const [index, item] of SUBSTANCES.entries()) {
    const id = `dev-hazsub-${item.key}`
    const [product] = await seed.sql<{ id: string }[]>`select id from products where is_active and name ~* ${item.match} order by id limit 1`
    seed.count(await seed.db.insert(schema.preventionHazardousSubstances).values({
      id, productId: product?.id ?? null, name: item.name, hazardClasses: item.classes, unNumber: item.un,
      sdsPath: item.sds === null ? null : `dev/prevencion-documentos/hds-${item.key}.pdf`,
      sdsIssuedOn: item.sds === null ? null : day(seed, item.sds), sdsVersion: item.sds === null ? null : "3",
      storage: item.storage, incompatibilities: item.bad, riskEntryId: entries[index]?.id ?? null,
      createdByUserId: seed.actor("dev-prev"), createdAt: at(seed, 140), updatedAt: at(seed, 140),
    }).onConflictDoNothing().returning({ id: schema.preventionHazardousSubstances.id }))
    if (positions.length > 0) {
      seed.count(await seed.db.insert(schema.preventionSubstancePositions)
        .values([...new Set([0, 1].map((n) => positions[(index + n) % positions.length]!.id))].map((workerPositionId) => ({ substanceId: id, workerPositionId })))
        .onConflictDoNothing().returning({ id: schema.preventionSubstancePositions.substanceId }))
    }
  }
  if (positions.length === 0) seed.notes.push("Sin cargos clasificados: las sustancias quedan sin puestos (se completa en la próxima corrida).")
  await seedSdsDeliveries(seed)
  await seedSludge(seed)
}

async function seedSdsDeliveries(seed: Seed) {
  const trips = ["Traslado a predio El Maitén", "Abastecimiento camión petrolero a faena", "Envío a taller del mandante", "Reposición de pañol en faena", "Retiro desde bodega central"]
  const substances = ["diesel", "hidraulico", "diesel", "soda", "thinner", "grasa"]
  const rows = Array.from({ length: 14 }, (_, index) => ({
    id: `dev-sds-${index + 1}`, substanceId: `dev-hazsub-${substances[index % substances.length]}`,
    worksiteId: site(seed, index).id, deliveredOn: day(seed, 2 + index * 9), tripOrClient: trips[index % trips.length]!,
    documentType: index % 4 === 0 ? "factura" : "guia_despacho", documentNumber: String(48_310 - index * 27),
    recordedByUserId: seed.actor(index % 2 ? "dev-prev-faena" : "dev-jt"), createdAt: at(seed, 2 + index * 9),
  }))
  seed.count(await seed.db.insert(schema.preventionSdsDeliveries).values(rows).onConflictDoNothing().returning({ id: schema.preventionSdsDeliveries.id }))
}

async function seedSludge(seed: Seed) {
  const generators: [key: string, name: string, sludgeClass: string, expiresInDays: number | null][] = [
    ["ptas-planta", "Planta de tratamiento de aguas servidas de la planta del mandante", "B", 210],
    ["ptas-campamento", "Planta de tratamiento del campamento", "A", 25],
    ["fosa-taller", "Fosa séptica del taller central", "sin_clasificar", null],
    ["ptas-casino", "Cámara desgrasadora y PTAS del casino", "B", -40],
  ]
  const rows = generators.map(([key, name, sludgeClass, expiresInDays], index) => ({
    id: `dev-sludge-${key}`, name, worksiteId: site(seed, index).id, sludgeClass,
    authorizationNumber: expiresInDays === null ? null : `Res. Exenta ${2140 + index * 37}`,
    authorizationPath: expiresInDays === null ? null : `dev/prevencion-documentos/autorizacion-lodos-${key}.pdf`,
    authorizationExpiresOn: expiresInDays === null ? null : day(seed, -expiresInDays),
    createdByUserId: seed.actor("dev-prev"), createdAt: at(seed, 160), updatedAt: at(seed, 160),
  }))
  seed.count(await seed.db.insert(schema.preventionSludgeGenerators).values(rows).onConflictDoNothing().returning({ id: schema.preventionSludgeGenerators.id }))
}

/* ── Residuos peligrosos ───────────────────────────────────────────────── */

async function seedWaste(seed: Seed) {
  const wastes: [name: string, hazard: string, quantity: string, unit: string][] = [
    ["Aceite lubricante usado", "toxicidad", "600", "l"],
    ["Filtros de aceite y combustible usados", "inflamabilidad", "85", "kg"],
    ["Paños y huaipes contaminados con hidrocarburos", "inflamabilidad", "42", "kg"],
    ["Baterías de plomo ácido dadas de baja", "corrosividad", "6", "unidad"],
    ["Envases vacíos de diluyente y pintura", "toxicidad", "30", "kg"],
  ]
  const rows = Array.from({ length: 12 }, (_, index) => {
    const [wasteName, hazardClass, quantity, unit] = wastes[index % wastes.length]!
    const generated = 20 + index * 16
    const removed = index < 2 ? null : generated - 12
    const declared = removed !== null && index !== 4
    return {
      id: `dev-waste-${index + 1}`, worksiteId: site(seed, index).id, wasteName, hazardClass, quantity, unit,
      generatedOn: day(seed, generated), removedOn: removed === null ? null : day(seed, removed),
      carrierName: removed === null ? null : "Transportes Respel Sur Ltda.",
      destinationName: removed === null ? null : "Gestor Ambiental Biobío SpA",
      sidrepReference: declared ? `SIDREP ${903_100 + index * 53}` : null,
      evidencePath: declared ? `dev/prevencion-documentos/retiro-residuos-${index + 1}.pdf` : null,
      notes: removed === null ? "Acopiado en bodega transitoria, pendiente de retiro." : null,
      createdByUserId: seed.actor("dev-prev-faena"), createdAt: at(seed, generated), updatedAt: at(seed, removed ?? generated),
    }
  })
  seed.count(await seed.db.insert(schema.preventionWasteRecords).values(rows).onConflictDoNothing().returning({ id: schema.preventionWasteRecords.id }))
}

/* ── Delegado de faena ─────────────────────────────────────────────────── */

/** Delegado en las faenas sin comité vigente; la última queda sin designar para que se vea la brecha. */
async function seedDelegates(seed: Seed) {
  const committees = new Set((await seed.db.select({ id: schema.preventionCommittees.worksiteId }).from(schema.preventionCommittees)
    .where(eq(schema.preventionCommittees.status, "active"))).map((row) => row.id))
  const pending = sortedSites(seed).filter((worksite) => !committees.has(worksite.id))
  const covered = pending.length > 1 ? pending.slice(0, -1) : pending
  for (const [index, worksite] of covered.entries()) {
    const workers = seed.base.workers.filter((worker) => worker.worksiteId === worksite.id).sort((a, b) => a.id.localeCompare(b.id))
    const worker = workers[1] ?? workers[0]
    if (!worker) continue
    seed.count(await seed.db.insert(schema.preventionWorksiteDelegates).values({
      id: `dev-delegate-${worksite.id}`, worksiteId: worksite.id, workerId: worker.id,
      designatedOn: day(seed, 200 - index * 30), termEndsOn: day(seed, -165 - index * 30),
      createdByUserId: seed.actor("dev-prev"), createdAt: at(seed, 200 - index * 30), updatedAt: at(seed, 200 - index * 30),
    }).onConflictDoNothing().returning({ id: schema.preventionWorksiteDelegates.id }))
  }
}

/* ── Deudas de constancia ──────────────────────────────────────────────── */

/**
 * El programa del año vigente llega sin faenas ni calendario: se le planifican algunas
 * actividades de constancia desde su activación hasta el mes en curso, sin ejecutar.
 */
async function seedConstancias(seed: Seed) {
  const year = seed.today.getUTCFullYear()
  const [program] = await seed.db.select().from(schema.pdtpPrograms)
    .where(and(eq(schema.pdtpPrograms.year, year), eq(schema.pdtpPrograms.status, "active")))
  if (!program?.activatedAt) { seed.notes.push(`Sin programa preventivo ${year} activo: constancias sin deudas.`); return }
  const activities = await seed.db.select({ id: schema.pdtpActivities.id }).from(schema.pdtpActivities).where(and(
    eq(schema.pdtpActivities.programId, program.id), eq(schema.pdtpActivities.mechanism, "constancia"),
    eq(schema.pdtpActivities.status, "active"), eq(schema.pdtpActivities.scheduleMode, "scheduled"),
  )).orderBy(asc(schema.pdtpActivities.n)).limit(5)
  if (activities.length === 0) { seed.notes.push("El programa no tiene actividades de constancia."); return }

  const members = seed.base.worksites.map((worksite) => ({
    id: `dev-const-pw-${program.id}-${worksite.id}`, programId: program.id, worksiteId: worksite.id,
    addedByUserId: seed.actor("dev-prev"), addedAt: program.activatedAt!,
  }))
  seed.count(await seed.db.insert(schema.pdtpProgramWorksites).values(members).onConflictDoNothing().returning({ id: schema.pdtpProgramWorksites.id }))

  const activated = new Date(program.activatedAt)
  const firstMonth = activated.getUTCFullYear() < year ? 1 : activated.getUTCMonth() + 1
  const cells: (typeof schema.pdtpActivitySchedule.$inferInsert)[] = []
  for (let month = firstMonth; month <= seed.today.getUTCMonth() + 1; month++) {
    for (const activity of activities) {
      cells.push({ id: `dev-const-${activity.id}-${year}-${month}`, activityId: activity.id, year, month, week: 4, plannedQuantity: 1, sourceColumn: "dev-seed" })
    }
  }
  seed.count(await seed.db.insert(schema.pdtpActivitySchedule).values(cells).onConflictDoNothing().returning({ id: schema.pdtpActivitySchedule.id }))
}
