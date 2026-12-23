"use server"

/**
 * Acciones de la vinculación entre actividades del PDTP e instrumentos de los
 * submódulos. Las usan los dos lados de la interfaz: el centro de habilitación
 * y el editor (vincular un instrumento a la actividad) y las pantallas de los
 * submódulos (vincular una actividad al instrumento). Ambos llegan al mismo
 * servicio (`lib/services/pdtp/instrument-links.ts`).
 *
 * Consultar exige `prevention:pdtp:view`. Escribir exige
 * `prevention:pdtp:program:manage` y, además, el permiso de configuración del
 * destino de la actividad: lo verifica el servicio, no la interfaz.
 *
 * Una Server Action puede invocarse sin pasar por la interfaz, así que cada
 * entrada se valida aquí. Los errores del contrato (conflicto de huella, falta
 * de permiso, regla de negocio) vuelven como mensaje para la persona; sólo el
 * conflicto trae `conflict: true`, para que la interfaz recargue y reintente.
 */

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardAnyPermission, guardPermission } from "@/lib/auth/can"
import { getPdtpExecutionConnector } from "@/lib/services/pdtp/connectors"
import { assertPdtpFulfillmentCoverage } from "@/lib/services/pdtp/fulfillment"
import {
  describePdtpInstrument,
  loadPdtpInstrumentOwnWorksite,
  pdtpFactImputationPermissions,
  resolvePdtpInstrumentKind,
  searchPdtpInstruments,
} from "@/lib/services/pdtp/instrument-catalog"
import {
  PDTP_BINDING_EVENT_TYPES,
  PDTP_LINK_STATES,
  PdtpLinkConflictError,
  PdtpLinkForbiddenError,
  PdtpLinkValidationError,
  type PdtpActivityLinkOverview,
  type PdtpActivityLinkSummary,
  type PdtpActivitySearchPage,
  type PdtpCatalogBindingSummary,
  type PdtpInstrumentRef,
  type PdtpInstrumentSearchInput,
  type PdtpInstrumentSummary,
  type PdtpInstrumentSearchPage,
  type PdtpLinkBatchApplyInput,
  type PdtpLinkBatchApplyResult,
  type PdtpLinkBatchPreviewRow,
  type PdtpLinkBatchRow,
  type PdtpLinkInstrumentInput,
  type PdtpLinkOperationResult,
  type PdtpReplaceInstrumentLinkInput,
  type PdtpActivitySearchInput,
  type PdtpUnlinkInstrumentInput,
} from "@/lib/services/pdtp/instrument-links-contract"
import {
  applyPdtpLinkBatch,
  describePdtpFactImputation,
  getPdtpLinkRevalidationFacts,
  linkPdtpInstrument,
  listPdtpProgramIdsOfActivities,
  listPdtpLinksForInstrument,
  pdtpLinkActorFromSession,
  previewPdtpLinkBatch,
  replacePdtpInstrumentLink,
  searchPdtpActivitiesForInstrument,
  unlinkPdtpInstrument,
  type PdtpFactImputationActivity,
} from "@/lib/services/pdtp/instrument-links"
import { loadPdtpActivityLinkOverview } from "@/lib/services/pdtp/link-state"

type LinkActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; conflict?: true }

const PDTP_ROOT = "/prevencion/pdtp"
const VIEW_PERMISSION = "prevention:pdtp:view"
const MANAGE_PERMISSION = "prevention:pdtp:program:manage"

/* ── Entradas ──────────────────────────────────────────────────────────── */

const idText = z.string().trim().min(1).max(200)
const instrumentRefSchema = z.object({
  sourceType: z.string().trim().min(1).max(60),
  sourceId: idText,
  eventType: z.enum(PDTP_BINDING_EVENT_TYPES),
})
const optionalId = z.string().trim().min(1).max(200).nullish()
const optionalText = z.string().max(1000).nullish()
const dateText = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener el formato AAAA-MM-DD.").nullish()
const fingerprintText = z.string().trim().max(60).nullish()

const instrumentSearchSchema = z.object({
  connectorKey: z.string().trim().min(1).max(60),
  sourceType: z.string().trim().min(1).max(60).optional(),
  eventType: z.enum(PDTP_BINDING_EVENT_TYPES).optional(),
  query: z.string().trim().max(100).optional(),
  page: z.number().int().min(1).max(1000).optional(),
  pageSize: z.number().int().min(1).max(50).optional(),
  worksiteId: optionalId,
})

const activitySearchSchema = z.object({
  instrument: instrumentRefSchema,
  year: z.number().int().min(2000).max(2100).nullish(),
  programId: optionalId,
  worksiteId: optionalId,
  query: z.string().trim().max(100).nullish(),
  state: z.enum([...PDTP_LINK_STATES, "all"]).nullish(),
  page: z.number().int().min(1).max(1000).optional(),
  pageSize: z.number().int().min(1).max(50).optional(),
})

const factImputationSchema = z.object({
  instrument: instrumentRefSchema,
  worksiteId: idText,
  date: dateText,
})

const linkSchema = z.object({
  activityId: idText,
  instrument: instrumentRefSchema,
  worksiteId: optionalId,
  requirementKey: z.string().trim().max(60).nullish(),
  validFrom: dateText,
  reason: optionalText,
  expectedFingerprint: fingerprintText,
})

const unlinkSchema = z.object({
  linkId: idText,
  reason: z.string().max(1000),
  expectedFingerprint: fingerprintText,
})

const replaceSchema = z.object({
  linkId: idText,
  instrument: instrumentRefSchema,
  reason: z.string().max(1000),
  expectedFingerprint: fingerprintText,
})

const batchRowSchema = z.object({
  activityId: idText,
  instrument: instrumentRefSchema,
  worksiteId: optionalId,
})
const batchPreviewSchema = z.array(batchRowSchema).min(1, "Agrega al menos una fila al lote.").max(200, "Un lote admite hasta 200 filas.")
const batchApplySchema = z.object({
  rows: z.array(batchRowSchema.extend({ expectedFingerprint: fingerprintText.transform((value) => value ?? null) })).min(1, "Agrega al menos una fila al lote.").max(200, "Un lote admite hasta 200 filas."),
  reason: z.string().max(1000),
})

/* ── Utilidades ────────────────────────────────────────────────────────── */

function fail(error: unknown): { ok: false; message: string; conflict?: true } {
  if (error instanceof PdtpLinkConflictError) return { ok: false, message: error.message, conflict: true }
  if (error instanceof PdtpLinkForbiddenError || error instanceof PdtpLinkValidationError) {
    return { ok: false, message: error.message }
  }
  return actionErrorResult(error, "No se pudo completar la acción. Intenta nuevamente.")
}

function refPaths(ref: PdtpInstrumentRef): string[] {
  switch (ref.sourceType) {
    case "capacitacion_ocurrencia": return ["/prevencion/capacitacion"]
    case "inspeccion": return ["/prevencion/inspecciones/plantillas"]
    case "emergencia": return [`/prevencion/emergencias/${ref.sourceId}`]
    case "documento": return ["/admin/taxonomia-sst"]
    default: return []
  }
}

/** Refresca sólo lo afectado: el programa, su centro de habilitación y su editor, y la pantalla nativa del instrumento. */
function revalidateLinks(programIds: Iterable<string>, refs: Iterable<PdtpInstrumentRef>) {
  for (const programId of new Set(programIds)) {
    revalidatePath(`${PDTP_ROOT}/${programId}`, "layout")
    revalidatePath(`${PDTP_ROOT}/${programId}/habilitacion`)
    revalidatePath(`${PDTP_ROOT}/${programId}/editar`)
  }
  for (const path of new Set([...refs].flatMap(refPaths))) revalidatePath(path)
}

/* ── Consultas ─────────────────────────────────────────────────────────── */

export async function searchPdtpInstrumentsAction(input: PdtpInstrumentSearchInput): Promise<LinkActionResult<PdtpInstrumentSearchPage>> {
  const guard = await guardPermission(VIEW_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = instrumentSearchSchema.parse(input)
    const actor = pdtpLinkActorFromSession(guard.session)
    const data = await searchPdtpInstruments({ ...parsed, worksiteId: parsed.worksiteId ?? null }, actor.access)
    return { ok: true, data }
  } catch (error) {
    return fail(error)
  }
}

export async function searchPdtpActivitiesForInstrumentAction(input: PdtpActivitySearchInput): Promise<LinkActionResult<PdtpActivitySearchPage>> {
  const guard = await guardPermission(VIEW_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = activitySearchSchema.parse(input)
    const data = await searchPdtpActivitiesForInstrument(parsed, pdtpLinkActorFromSession(guard.session))
    return { ok: true, data }
  } catch (error) {
    return fail(error)
  }
}

/**
 * `canLinkAllWorksites`: el alcance de quien consulta es global, así que puede
 * vincular a «todas las faenas». Sólo para que la interfaz no ofrezca una
 * opción que el servidor va a rechazar; el servidor sigue siendo la autoridad.
 */
export async function getPdtpActivityLinkOverviewAction(activityId: string): Promise<LinkActionResult<PdtpActivityLinkOverview & { canLinkAllWorksites: boolean }>> {
  const guard = await guardPermission(VIEW_PERMISSION)
  if (guard.error) return guard.error
  try {
    const id = idText.parse(activityId)
    const actor = pdtpLinkActorFromSession(guard.session)
    const options = { permissions: actor.access.permissions }
    let overview = await loadPdtpActivityLinkOverview(id, actor.access.scope, options)
    if (!overview) return { ok: false, message: "La actividad no existe o está fuera de tu alcance." }
    // Una actividad histórica (sin modo de acreditación) dice lo mismo que la fila, el editor y «Problemas»: su
    // estado sigue al diagnóstico de la compuerta, con el alcance de quien consulta. Las demás no lo necesitan.
    if (overview.accreditationMode === null) {
      const scope = actor.access.scope
      const issues = await assertPdtpFulfillmentCoverage(overview.programId, undefined, scope === "all" ? undefined : { worksiteIds: scope })
      const own = issues.filter((issue) => issue.activityId === id)
      if (own.length > 0) {
        overview = (await loadPdtpActivityLinkOverview(id, scope, { ...options, coverageIssues: own })) ?? overview
      }
    }
    return { ok: true, data: { ...overview, canLinkAllWorksites: actor.access.scope === "all" } }
  } catch (error) {
    return fail(error)
  }
}

export async function getPdtpInstrumentLinksAction(ref: PdtpInstrumentRef): Promise<LinkActionResult<{
  links: PdtpActivityLinkSummary[]
  catalogBindings: PdtpCatalogBindingSummary[]
  /** El instrumento mismo (estado, qué falta para habilitarlo, cuándo aporta),
   *  aunque todavía no tenga vínculos: la sección lo necesita para explicar qué
   *  pasará al vincular. `null` si no existe o no es visible. */
  instrument?: PdtpInstrumentSummary | null
  /** La faena propia del instrumento (hoy, un plan de emergencia pertenece a una sola): la interfaz abre el
   *  formulario ya fijado a ella. `null` si no pertenece a una faena o no es visible. */
  ownWorksite?: { id: string; name: string } | null
  canManage: boolean
  manageHint: string | null
  /** El alcance de quien consulta es global: puede vincular a «todas las faenas». */
  canLinkAllWorksites: boolean
}>> {
  const guard = await guardPermission(VIEW_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = instrumentRefSchema.parse(ref)
    const actor = pdtpLinkActorFromSession(guard.session)
    const [{ links, catalogBindings }, instrument] = await Promise.all([
      listPdtpLinksForInstrument(parsed, actor.access.scope, { permissions: actor.access.permissions }),
      describePdtpInstrument(parsed, { scope: actor.access.scope, permissions: actor.access.permissions }),
    ])

    const ownWorksite = instrument ? await loadPdtpInstrumentOwnWorksite(parsed) : null

    // Quién puede cambiar el vínculo desde este lado: administra el programa Y configura el destino que acepta este instrumento.
    const kind = resolvePdtpInstrumentKind(parsed)
    const connector = getPdtpExecutionConnector(kind?.connectorKey)
    const canManageProgram = actor.access.permissions.includes(MANAGE_PERMISSION)
    const canConfigure = connector ? actor.access.permissions.includes(connector.configurePermission) : false
    const canManage = canManageProgram && canConfigure
    const manageHint = canManage
      ? null
      : !canManageProgram
        ? "Pídeselo a quien administra el programa de trabajo de Prevención."
        : connector
          ? `Pídeselo a quien configura ${connector.label}.`
          : "Este instrumento no se puede vincular a actividades del programa."
    return { ok: true, data: { links, catalogBindings, instrument, ownWorksite, canManage, manageHint, canLinkAllWorksites: actor.access.scope === "all" } }
  } catch (error) {
    return fail(error)
  }
}

/* ── Escrituras ────────────────────────────────────────────────────────── */

export async function linkPdtpInstrumentAction(input: PdtpLinkInstrumentInput): Promise<LinkActionResult<PdtpLinkOperationResult>> {
  const guard = await guardPermission(MANAGE_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = linkSchema.parse(input)
    const data = await linkPdtpInstrument(parsed, pdtpLinkActorFromSession(guard.session))
    revalidateLinks(await listPdtpProgramIdsOfActivities([parsed.activityId]), [parsed.instrument])
    return { ok: true, data }
  } catch (error) {
    return fail(error)
  }
}

export async function unlinkPdtpInstrumentAction(input: PdtpUnlinkInstrumentInput): Promise<LinkActionResult<PdtpLinkOperationResult>> {
  const guard = await guardPermission(MANAGE_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = unlinkSchema.parse(input)
    const facts = await getPdtpLinkRevalidationFacts(parsed.linkId)
    const data = await unlinkPdtpInstrument(parsed, pdtpLinkActorFromSession(guard.session))
    if (facts) revalidateLinks([facts.programId], [facts.instrument])
    return { ok: true, data }
  } catch (error) {
    return fail(error)
  }
}

export async function replacePdtpInstrumentLinkAction(input: PdtpReplaceInstrumentLinkInput): Promise<LinkActionResult<PdtpLinkOperationResult>> {
  const guard = await guardPermission(MANAGE_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = replaceSchema.parse(input)
    const facts = await getPdtpLinkRevalidationFacts(parsed.linkId)
    const data = await replacePdtpInstrumentLink(parsed, pdtpLinkActorFromSession(guard.session))
    if (facts) revalidateLinks([facts.programId], [facts.instrument, parsed.instrument])
    return { ok: true, data }
  } catch (error) {
    return fail(error)
  }
}

export async function previewPdtpLinkBatchAction(rows: PdtpLinkBatchRow[]): Promise<LinkActionResult<PdtpLinkBatchPreviewRow[]>> {
  const guard = await guardPermission(VIEW_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = batchPreviewSchema.parse(rows)
    const data = await previewPdtpLinkBatch(parsed, pdtpLinkActorFromSession(guard.session))
    return { ok: true, data }
  } catch (error) {
    return fail(error)
  }
}

export async function applyPdtpLinkBatchAction(input: PdtpLinkBatchApplyInput): Promise<LinkActionResult<PdtpLinkBatchApplyResult>> {
  const guard = await guardPermission(MANAGE_PERMISSION)
  if (guard.error) return guard.error
  try {
    const parsed = batchApplySchema.parse(input)
    const data = await applyPdtpLinkBatch(parsed, pdtpLinkActorFromSession(guard.session))
    if (data.ok) {
      revalidateLinks(await listPdtpProgramIdsOfActivities(parsed.rows.map((row) => row.activityId)), parsed.rows.map((row) => row.instrument))
    }
    return { ok: true, data }
  } catch (error) {
    return fail(error)
  }
}

/**
 * A qué compromiso del programa se imputaría un hecho de este instrumento en
 * esa faena y fecha (hoy por omisión): lo que la persona que lo registra debe
 * ver antes de guardar. Lo consulta quien puede ver el programa de trabajo o
 * quien ejecuta en el submódulo que admite esa clase de instrumento (la
 * persona de terreno no ve el programa). Sólo faenas del alcance; el enlace al
 * Centro, sólo con `prevention:pdtp:view`.
 */
export async function getPdtpFactImputationAction(input: {
  instrument: PdtpInstrumentRef
  worksiteId: string
  date?: string | null
}): Promise<LinkActionResult<{ activities: PdtpFactImputationActivity[] }>> {
  const parsed = factImputationSchema.safeParse(input)
  // Ver el programa o ejecutar el módulo del instrumento: la regla que también usa la ficha de inspección.
  const guard = await guardAnyPermission(parsed.success ? pdtpFactImputationPermissions(parsed.data.instrument) : [VIEW_PERMISSION])
  if (guard.error) return guard.error
  try {
    if (!parsed.success) throw parsed.error
    const actor = pdtpLinkActorFromSession(guard.session)
    const activities = await describePdtpFactImputation(parsed.data, actor.access)
    return { ok: true, data: { activities } }
  } catch (error) {
    return fail(error)
  }
}
