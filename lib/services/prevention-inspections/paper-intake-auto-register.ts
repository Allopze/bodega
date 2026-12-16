import { and, asc, eq, inArray, or, sql } from "drizzle-orm"
import { db } from "@/db"
import { preventionInspectionIntakePages } from "@/db/schema"
import { getUserRbacById } from "@/lib/auth/rbac"
import type { WorksiteScope } from "@/lib/auth/scope"
import { safeActionMessage } from "@/lib/action-error"
import { logger } from "@/lib/logger"
import { todayInChile } from "@/lib/utils"
import type { PaperAutoRegister } from "@/lib/services/inspection-forms/paper-read"
import { autoRegisterActive, loadPaperReaderSettings } from "@/lib/services/inspection-forms/paper-reader-settings"
import { scopeAllows, type InspectionAccess } from "@/lib/services/prevention-inspections-access"
import { getIntakePageForReview, registerIntakePage } from "./paper-intake"
import { AUTO_REGISTER_VERSION, autoRegisterVerdict } from "./paper-intake-auto"

/* ── Registro automático de las páginas limpias (2026-12-16) ─────────────────
 * Cuando terminan las dos lecturas de una página (encabezado y detalle), la
 * corrida en segundo plano (`paper-header-reads.ts`) llama acá: se arma la
 * misma revisión que vería la persona, se decide si está limpia
 * (`autoRegisterVerdict`) y, si lo está, se registra por el camino de siempre
 * (`registerIntakePage`, que exige los mismos permisos y pasa por las mismas
 * puertas de la plantilla). Cada decisión queda en `extraction.autoRegister`,
 * con los motivos si la página queda para revisar.
 *
 * A nombre de quién: de quien subió la página, con sus permisos de HOY (si ya no
 * puede registrar reportes en esa faena, la página queda para revisar). El
 * historial y la revisión de la inspección dicen que se registró sola.
 */

const PERMISSION_INGEST = "prevention:inspections:ingest"
const PERMISSION_EXECUTE = "prevention:inspections:execute"
/** Páginas por pasada: lo que sobre queda para la siguiente corrida. */
const SWEEP_LIMIT = 50

export interface AutoRegisterResult {
  registered: number
  /** Quedaron para revisar (con sus motivos). */
  skipped: number
  /** Estaban limpias pero el registro falló (el motivo queda guardado). */
  failed: number
}

const AUTO_REGISTER_PATH = sql.raw(`'{autoRegister}'`)

async function writeDecision(pageId: string, decision: Pick<PaperAutoRegister, "status" | "reasons">): Promise<void> {
  const value: PaperAutoRegister = { version: AUTO_REGISTER_VERSION, ...decision, at: new Date().toISOString() }
  await db.update(preventionInspectionIntakePages)
    .set({ extraction: sql`jsonb_set(${preventionInspectionIntakePages.extraction}, ${AUTO_REGISTER_PATH}, ${JSON.stringify(value)}::jsonb)` })
    .where(eq(preventionInspectionIntakePages.id, pageId))
}

/** El acceso de quien subió la página, con sus permisos y faenas de hoy; o por qué no puede registrar. */
async function uploaderAccess(userId: string | null, worksiteId: string): Promise<{ access: InspectionAccess } | { reason: string }> {
  if (!userId) return { reason: "La página no dice quién la subió." }
  // Sin caché: un rol revocado recién no debe seguir registrando a su nombre.
  const rbac = await getUserRbacById(userId, true)
  if (!rbac || !rbac.isActive) return { reason: "Quien subió la página ya no tiene una cuenta activa." }
  const scope: WorksiteScope = rbac.isGlobal
    ? { mode: "all", ids: [] }
    : rbac.worksiteIds.length > 0 ? { mode: "some", ids: rbac.worksiteIds } : { mode: "none", ids: [] }
  const permitted = rbac.permissions.includes(PERMISSION_EXECUTE) && rbac.permissions.includes(PERMISSION_INGEST)
  if (!permitted || !scopeAllows(scope, worksiteId)) return { reason: "Quien subió la página no puede registrar reportes en esta faena." }
  return { access: { userId: rbac.id, scope, permissions: rbac.permissions } }
}

type Outcome = keyof AutoRegisterResult

/** Decide y, si está limpia, registra una página. Nunca lanza: lo que falla queda guardado como motivo. */
async function autoRegisterPage(page: { id: string; worksiteId: string; uploadedByUserId: string | null }): Promise<Outcome> {
  try {
    const actor = await uploaderAccess(page.uploadedByUserId, page.worksiteId)
    if ("reason" in actor) {
      await writeDecision(page.id, { status: "skipped", reasons: [actor.reason] })
      return "skipped"
    }
    const review = await getIntakePageForReview(page.id, actor.access, { kickReads: false })
    const verdict = autoRegisterVerdict(review, { today: todayInChile() })
    if (!verdict.clean) {
      await writeDecision(page.id, { status: "skipped", reasons: verdict.reasons })
      return "skipped"
    }
    try {
      await registerIntakePage(verdict.input, actor.access, { auto: true })
    } catch (error) {
      const reason = safeActionMessage(error, "No se pudo registrar sola.")
      logger.warn("[paper-intake-auto] una página limpia no se pudo registrar", { pageId: page.id, error: reason })
      await writeDecision(page.id, { status: "failed", reasons: [`No se pudo registrar sola: ${reason}`] })
      return "failed"
    }
    await writeDecision(page.id, { status: "registered", reasons: [] })
    return "registered"
  } catch (error) {
    logger.error("[paper-intake-auto] no se pudo evaluar la página", { pageId: page.id, error: error instanceof Error ? error.message : String(error) })
    await writeDecision(page.id, { status: "failed", reasons: ["No se pudo comprobar si la página estaba limpia."] })
      .catch((writeError) => logger.error("[paper-intake-auto] no se pudo guardar la decisión", writeError))
    return "failed"
  }
}

/**
 * Registra solas las páginas pendientes ya leídas que no tienen una decisión con
 * las reglas vigentes: las indicadas (recién leídas) o, sin `pageIds`, hasta 50
 * de la cola (las leídas antes de encender el registro, o en otra corrida). Con
 * el registro apagado o con otro lector que Claude no hace nada.
 */
export async function autoRegisterReadPages(options: { pageIds?: readonly string[] } = {}): Promise<AutoRegisterResult> {
  const result: AutoRegisterResult = { registered: 0, skipped: 0, failed: 0 }
  if (options.pageIds?.length === 0) return result
  if (!autoRegisterActive(await loadPaperReaderSettings())) return result

  const extraction = preventionInspectionIntakePages.extraction
  const pages = await db.select({
    id: preventionInspectionIntakePages.id,
    worksiteId: preventionInspectionIntakePages.worksiteId,
    uploadedByUserId: preventionInspectionIntakePages.uploadedByUserId,
  })
    .from(preventionInspectionIntakePages)
    .where(and(
      eq(preventionInspectionIntakePages.status, "pending"),
      options.pageIds ? inArray(preventionInspectionIntakePages.id, [...options.pageIds]) : undefined,
      sql`${extraction}->'header'->>'status' = 'done'`,
      sql`${extraction}->'detail'->>'status' = 'done'`,
      or(
        sql`${extraction}->'autoRegister' IS NULL`,
        sql`jsonb_typeof(${extraction}->'autoRegister') <> 'object'`,
        sql`${extraction}->'autoRegister'->>'version' IS DISTINCT FROM ${AUTO_REGISTER_VERSION}`,
      ),
    ))
    .orderBy(asc(preventionInspectionIntakePages.createdAt), asc(preventionInspectionIntakePages.id))
    .limit(SWEEP_LIMIT)

  for (const page of pages) result[await autoRegisterPage(page)] += 1
  if (pages.length > 0) logger.info("[paper-intake-auto] pasada", result)
  return result
}
