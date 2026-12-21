import { and, asc, eq, isNull, or, sql } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import { pdtpResponsibleCatalog, pdtpSheets } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { addPdtpActivity, type PdtpActivityAddInput } from "./activities"
import { historicalPdtpMeasurement } from "./activity-config-rules"
import { createCatalogActivity, publishCatalogActivity } from "./catalog-activities"
import { isUniqueViolation, resolveSheetForProgram } from "./helpers"
import { linkPdtpInstrumentInTransaction, type PdtpLinkAccess } from "./instrument-links"
import type { PdtpActivityAccreditationInput, PdtpLinkOperationResult } from "./instrument-links-contract"

type Client = DB | Tx

function isTransactionHost(client: Client): client is DB {
  return typeof (client as DB).transaction === "function"
}

export type PdtpActivityDefinitionInput = {
  code: string
  title: string
  description: string
  executionGuidance: string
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
  definition: Pick<PdtpActivityDefinitionInput, "description" | "executionGuidance">,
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
  const create = async (tx: Client) => {
    // Resolver todas las dependencias antes de la primera escritura mantiene el
    // error operativo cerca de su causa y evita trabajo que terminará en rollback.
    const responsible = await resolveResponsible(input.execution.responsibleSlug, tx)
    const sheetCode = await resolveDefaultSheetCode(input.programId, input.execution.sheetCode, tx)

    const catalog = await createCatalogActivity({
      ...input.definition,
      createdByUserId: actor.userId,
    }, tx)
    await publishCatalogActivity(catalog.id, tx)
    const annual = await addPdtpActivity(
      annualInput(input.programId, catalog.id, input.definition, input.execution, responsible, sheetCode),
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

  try {
    return await (isTransactionHost(client) ? client.transaction((tx) => create(tx)) : create(client))
  } catch (error) {
    if (isUniqueViolation(error)) throw new PdtpCatalogCodeConflictError()
    throw error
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
