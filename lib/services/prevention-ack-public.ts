import { eq } from "drizzle-orm"
import { db } from "@/db"
import {
  preventionPermitCrew,
  preventionWorkPermits,
  workers,
} from "@/db/schema"
import { verifyPreventionAckToken } from "@/lib/services/prevention-ack-token"
import { permitCrewAckWindow } from "@/lib/prevention/permits"
import { permitAstPreview } from "@/lib/prevention/permit-ast"
import { loadPermitAstSource } from "@/lib/services/prevention-permits"

/**
 * `CAP-002` / `PER-002` (auditoría 2026-09-14): lecturas de la vía de acuse sin
 * cuenta. Sirven sólo lo que el trabajador necesita ver para saber qué está
 * acusando —qué curso o qué permiso, y su propio nombre—; nada del expediente
 * interno viaja al enlace público, igual que en PPA y TAE.
 *
 * La autorización es la posesión del token. Sin token válido no se devuelve
 * nada: `null`, para que la página responda 404 y el enlace no funcione como
 * oráculo de existencia de ids.
 */
export interface PublicAckView {
  kind: "permiso"
  targetId: string
  workerName: string
  title: string
  detail: string
  acknowledgedAt: string | null
  /** El acuse sólo tiene sentido sobre una asistencia registrada. */
  eligible: boolean
  ineligibleReason: string | null
  /** F19/F97: peligros y controles del AST para leer antes de acusar: los 5 primeros de cada uno y, aparte, todo el resto. */
  ast: ReturnType<typeof permitAstPreview>
}

export async function getPermitCrewAckPublicView(crewId: string, token: unknown): Promise<PublicAckView | null> {
  if (!crewId || !verifyPreventionAckToken("permiso", crewId, token)) return null
  const [row] = await db.select({
    crew: preventionPermitCrew,
    permitId: preventionWorkPermits.id,
    permitCode: preventionWorkPermits.code,
    permitStatus: preventionWorkPermits.status,
    taskDescription: preventionWorkPermits.taskDescription,
    location: preventionWorkPermits.location,
    firstName: workers.firstName,
    lastName: workers.lastName,
  })
    .from(preventionPermitCrew)
    .innerJoin(preventionWorkPermits, eq(preventionPermitCrew.permitId, preventionWorkPermits.id))
    .innerJoin(workers, eq(workers.id, preventionPermitCrew.workerId))
    .where(eq(preventionPermitCrew.id, crewId))
    .limit(1)
  if (!row) return null
  // PREV-M06: la misma ventana que aplica la mutación. Un acuse ya dado se
  // sigue mostrando como dado (`acknowledgedAt`), aunque el permiso termine.
  const ast = permitAstPreview(await loadPermitAstSource(db, row.permitId))
  const window = permitCrewAckWindow(row.permitStatus)
  return {
    kind: "permiso",
    targetId: crewId,
    workerName: `${row.firstName} ${row.lastName}`.trim(),
    title: `Permiso ${row.permitCode}`,
    detail: `${row.taskDescription} · ${row.location}`,
    acknowledgedAt: row.crew.acknowledgedAt,
    eligible: window.open,
    ineligibleReason: window.reason,
    ast,
  }
}
