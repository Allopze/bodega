import { and, asc, eq, isNull, like, or, sql } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import { pdtpCatalogActivities, pdtpResponsibleCatalog, pdtpSheets } from "@/db/schema"
import { isUniqueViolation } from "@/lib/action-error"
import { recordAudit } from "@/lib/audit"
import { addPdtpActivity, type PdtpActivityAddInput } from "./activities"
import { historicalPdtpMeasurement } from "./activity-config-rules"
import { createCatalogActivity, publishCatalogActivity } from "./catalog-activities"
import { resolveSheetForProgram } from "./helpers"
import { linkPdtpInstrumentInTransaction, type PdtpLinkAccess } from "./instrument-links"
import type { PdtpActivityAccreditationInput, PdtpLinkOperationResult } from "./instrument-links-contract"

type Client = DB | Tx

function isTransactionHost(client: Client): client is DB {
  return typeof (client as DB).transaction === "function"
}

export type PdtpActivityDefinitionInput = {
  /** Ausente o vacío = se genera desde el título. */
  code?: string
  title: string
  /** Ausente o vacía = el título. */
  description?: string
  /** Ausente o vacía = la descripción. */
  executionGuidance?: string
}

const CODE_UNIQUE_INDEX = "pdtp_catalog_activities_code_unique"
const GENERATED_CODE_ATTEMPTS = 5

/** `PDT-` + el título sin tildes. Siempre cumple el formato del catálogo, con espacio para el sufijo. */
export function pdtpCatalogCodeFromTitle(title: string): string {
  const slug = title.normalize("NFKD").replace(/\p{M}/gu, "").toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-").replace(/^-+/, "").slice(0, 100).replace(/-+$/, "")
  // El formato exige cuatro caracteres después de «PDT-».
  if (!slug) return "PDT-ACTIVIDAD"
  return `PDT-${slug.length < 4 ? `ACT-${slug}` : slug}`
}

async function nextFreeCatalogCode(title: string, client: Client): Promise<string> {
  const base = pdtpCatalogCodeFromTitle(title)
  // `base` sólo tiene letras, números y guiones: no hay comodines que escapar.
  const rows = await client.select({ code: pdtpCatalogActivities.code }).from(pdtpCatalogActivities)
    .where(like(pdtpCatalogActivities.code, `${base}%`))
  const taken = new Set(rows.map((row) => row.code))
  if (!taken.has(base)) return base
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}

export type PdtpProgramActivityExecutionInput = Omit<
  PdtpActivityAddInput,
  "programId" | "catalogActivityId" | "activity" | "program" | "responsibleSlugs" | "responsibleDisplay" | "sheetCodes" | "accreditation"
> & {
  responsibleSlug: string
  sheetCode?: string
  /**
   * «¿Cómo se acredita?», con el vínculo inicial («Vincular ahora») si lo hay.
   * Ausente = comportamiento histórico (sin intención declarada).
   */
  accreditation?: PdtpActivityAccreditationInput
}

export type CreatePublishedCatalogActivityInput = {
  programId: string
  definition: PdtpActivityDefinitionInput
  execution: PdtpProgramActivityExecutionInput
}

export type PdtpActivityCreationActor = {
  userId: string
  userEmail?: string
  /**
   * Alcance de faenas y permisos de quien crea (`pdtpLinkActorFromSession`): el
   * vínculo inicial a una faena exige tenerla, «todas las faenas» exige alcance
   * global y el servicio de vínculos vuelve a exigir el permiso de gestión del
   * programa y el de configuración del destino. Obligatorio sólo cuando hay
   * vínculo inicial.
   */
  access?: PdtpLinkAccess
}

export class PdtpCatalogCodeConflictError extends Error {
  constructor() {
    super("Este código ya existe")
    this.name = "PdtpCatalogCodeConflictError"
  }
}

async function resolveDefaultSheetCode(programId: string, requestedCode: string | undefined, client: Client): Promise<string> {
  if (requestedCode) {
    const requested = await resolveSheetForProgram(programId, requestedCode, client)
    if (!requested?.isActive) throw new Error("La hoja seleccionada no existe o está inactiva.")
    return requested.code
  }

  const general = await resolveSheetForProgram(programId, "pdtp_general", client)
  if (general?.isActive) return general.code

  const [fallback] = await client.select({ code: pdtpSheets.code }).from(pdtpSheets)
    .where(and(
      eq(pdtpSheets.isActive, true),
      or(isNull(pdtpSheets.programId), eq(pdtpSheets.programId, programId)),
    ))
    .orderBy(sql`${pdtpSheets.programId} ASC NULLS LAST`, asc(pdtpSheets.code))
    .limit(1)
  if (!fallback) throw new Error("El programa no tiene una hoja activa donde incorporar la actividad.")
  return fallback.code
}

async function resolveResponsible(slug: string, client: Client) {
  const [responsible] = await client.select({
    slug: pdtpResponsibleCatalog.slug,
    displayName: pdtpResponsibleCatalog.displayName,
  }).from(pdtpResponsibleCatalog).where(and(
    eq(pdtpResponsibleCatalog.slug, slug),
    eq(pdtpResponsibleCatalog.isActive, true),
  )).limit(1)
  if (!responsible) throw new Error("El responsable seleccionado no existe o está inactivo.")
  return responsible
}

function annualInput(
  programId: string,
  catalogActivityId: string,
  definition: { description: string; executionGuidance: string },
  execution: PdtpProgramActivityExecutionInput,
  responsible: { slug: string; displayName: string },
  sheetCode: string,
): PdtpActivityAddInput {
  const { responsibleSlug: _responsibleSlug, sheetCode: _sheetCode, accreditation, ...annualExecution } = execution
  // Sin `measurement` (ni campos sueltos) el creador conserva sus valores
  // históricos según cuándo se hace la actividad. El servidor ya no los fija a
  // ciegas: con `measurement` manda lo que eligió la persona.
  const measurement = annualExecution.measurement
    ?? (annualExecution.indicatorMode === undefined ? historicalPdtpMeasurement(annualExecution.scheduleMode ?? "scheduled") : undefined)
  return {
    ...annualExecution,
    ...(measurement ? { measurement } : {}),
    ...(accreditation ? { accreditation: { mode: accreditation.mode, completionEventKey: accreditation.completionEventKey } } : {}),
    programId,
    catalogActivityId,
    activity: definition.description,
    program: definition.executionGuidance,
    responsibleSlugs: [responsible.slug],
    responsibleDisplay: responsible.displayName,
    sheetCodes: [sheetCode],
  }
}

/**
 * «Vincular ahora»: el vínculo se abre en la MISMA transacción que la actividad,
 * así que si no se puede (faena fuera del alcance, instrumento que el destino no
 * admite, período cerrado) tampoco se crea la actividad y la persona no queda
 * con media operación hecha.
 */
async function linkInitialInstrument(
  tx: Client,
  annualActivityId: string,
  accreditation: PdtpActivityAccreditationInput | undefined,
  actor: PdtpActivityCreationActor,
): Promise<PdtpLinkOperationResult | null> {
  const initial = accreditation?.initialLink
  if (!initial) return null
  if (!actor.access) throw new Error("No se pudo comprobar tu alcance de faenas para vincular el instrumento.")
  return linkPdtpInstrumentInTransaction(tx as Tx, {
    activityId: annualActivityId,
    instrument: initial.instrument,
    worksiteId: initial.worksiteId ?? null,
    origin: "manual",
  }, { userId: actor.userId, userEmail: actor.userEmail, access: actor.access })
}

export async function createPublishedCatalogActivityAndAddToProgram(
  input: CreatePublishedCatalogActivityInput,
  actor: PdtpActivityCreationActor,
  client: Client = db,
): Promise<{ catalogActivityId: string; annualActivityId: string; code: string; link: PdtpLinkOperationResult | null }> {
  const writtenCode = input.definition.code?.trim()
  const title = input.definition.title.trim()
  const description = input.definition.description?.trim() || title
  // La guía admite menos texto que la descripción.
  const executionGuidance = input.definition.executionGuidance?.trim() || description.slice(0, 2000).trim()
  const content = { title, description, executionGuidance }

  const create = async (tx: Client) => {
    // Resolver todas las dependencias antes de la primera escritura mantiene el
    // error operativo cerca de su causa y evita trabajo que terminará en rollback.
    const responsible = await resolveResponsible(input.execution.responsibleSlug, tx)
    const sheetCode = await resolveDefaultSheetCode(input.programId, input.execution.sheetCode, tx)

    const catalog = await createCatalogActivity({
      ...content,
      code: writtenCode || await nextFreeCatalogCode(title, tx),
      createdByUserId: actor.userId,
    }, tx)
    await publishCatalogActivity(catalog.id, tx)
    const annual = await addPdtpActivity(
      annualInput(input.programId, catalog.id, content, input.execution, responsible, sheetCode),
      actor.userId,
      tx,
      true,
    )

    await recordAudit({
      userId: actor.userId,
      userEmail: actor.userEmail,
      action: "create",
      entityType: "pdtp_catalog_activity",
      entityId: catalog.id,
      entityCode: catalog.code,
      newState: { status: "active", annualActivityId: annual.id, programId: input.programId },
    }, tx)
    const link = await linkInitialInstrument(tx, annual.id, input.execution.accreditation, actor)

    return { catalogActivityId: catalog.id, annualActivityId: annual.id, code: catalog.code, link }
  }

  // Sólo se reintenta si la transacción es nuestra: Postgres la deja abortada
  // tras un choque, y con la de quien llama es él quien debe repetirla entera.
  const attempts = !writtenCode && client === db ? GENERATED_CODE_ATTEMPTS : 1
  for (let attempt = 1; ; attempt++) {
    try {
      return await (isTransactionHost(client) ? client.transaction((tx) => create(tx)) : create(client))
    } catch (error) {
      if (!isUniqueViolation(error, CODE_UNIQUE_INDEX)) throw error
      if (writtenCode) throw new PdtpCatalogCodeConflictError()
      // Nadie escribió el código: no se le puede pedir que lo corrija.
      if (attempt >= attempts) {
        throw new Error("Otra persona guardó al mismo tiempo una actividad con este título. Vuelve a guardar.")
      }
    }
  }
}

export async function addCatalogActivityToProgram(input: {
  programId: string
  catalogActivityId: string
  execution: PdtpProgramActivityExecutionInput
}, actor: PdtpActivityCreationActor, client: Client = db): Promise<{ catalogActivityId: string; annualActivityId: string; link: PdtpLinkOperationResult | null }> {
  const add = async (tx: Client) => {
    const responsible = await resolveResponsible(input.execution.responsibleSlug, tx)
    const sheetCode = await resolveDefaultSheetCode(input.programId, input.execution.sheetCode, tx)
    const annual = await addPdtpActivity(
      annualInput(input.programId, input.catalogActivityId, {
        description: "Contenido resuelto desde catálogo",
        executionGuidance: "Contenido resuelto desde catálogo",
      }, input.execution, responsible, sheetCode),
      actor.userId,
      tx,
      true,
    )
    await recordAudit({
      userId: actor.userId,
      userEmail: actor.userEmail,
      action: "create",
      entityType: "pdtp_program_activity",
      entityId: annual.id,
      entityCode: String(annual.n),
      newState: { catalogActivityId: input.catalogActivityId, programId: input.programId },
    }, tx)
    const link = await linkInitialInstrument(tx, annual.id, input.execution.accreditation, actor)
    return { catalogActivityId: input.catalogActivityId, annualActivityId: annual.id, link }
  }
  return isTransactionHost(client) ? client.transaction((tx) => add(tx)) : add(client)
}
