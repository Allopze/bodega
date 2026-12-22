/**
 * Lo que la bandeja necesita saber de cada caso abierto antes de ofrecer
 * «Reportar trabajo»: si el envío exige archivo y, cuando no es de esta
 * persona, quién lo reporta. Sólo orienta: quien decide sigue siendo
 * `reportPdtpObligation`.
 */
import { and, eq, gte, inArray, isNull, lte, or } from "drizzle-orm"
import { db } from "@/db"
import { pdtpActivities, pdtpActivityWorksiteAssignees, users } from "@/db/schema"
import { pdtpObligationRequiresFile } from "@/lib/services/pdtp/obligation-evidence-policy"
import { todayInChile } from "@/lib/utils"

type Row = { obligation: { id: string; activityId: string; worksiteId: string; origin: string } }

export async function readPdtpReportContext(rows: readonly Row[], foreignRows: readonly Row[]) {
  const fileRequiredObligationIds: string[] = []
  const reporterByObligationId: Record<string, string> = {}
  if (rows.length === 0) return { fileRequiredObligationIds, reporterByObligationId }

  const activities = await db.select({
    id: pdtpActivities.id,
    manualEvidencePolicy: pdtpActivities.manualEvidencePolicy,
    responsibleDisplay: pdtpActivities.responsibleDisplay,
  }).from(pdtpActivities).where(inArray(pdtpActivities.id, [...new Set(rows.map((row) => row.obligation.activityId))]))
  const activityById = new Map(activities.map((activity) => [activity.id, activity]))

  // Con alguien asignado, reporta esa persona y no el cargo.
  const today = todayInChile()
  const assignees = foreignRows.length === 0 ? [] : await db.select({
    activityId: pdtpActivityWorksiteAssignees.activityId,
    worksiteId: pdtpActivityWorksiteAssignees.worksiteId,
    name: users.name,
  }).from(pdtpActivityWorksiteAssignees)
    .innerJoin(users, eq(users.id, pdtpActivityWorksiteAssignees.userId))
    .where(and(
      inArray(pdtpActivityWorksiteAssignees.activityId, [...new Set(foreignRows.map((row) => row.obligation.activityId))]),
      lte(pdtpActivityWorksiteAssignees.validFrom, today),
      or(isNull(pdtpActivityWorksiteAssignees.validUntil), gte(pdtpActivityWorksiteAssignees.validUntil, today)),
    ))

  for (const row of rows) {
    if (pdtpObligationRequiresFile(row.obligation.origin, activityById.get(row.obligation.activityId)?.manualEvidencePolicy)) {
      fileRequiredObligationIds.push(row.obligation.id)
    }
  }
  for (const row of foreignRows) {
    const assigned = assignees
      .filter((item) => item.activityId === row.obligation.activityId && item.worksiteId === row.obligation.worksiteId)
      .map((item) => item.name)
    const reporter = assigned.join(", ") || activityById.get(row.obligation.activityId)?.responsibleDisplay
    if (reporter) reporterByObligationId[row.obligation.id] = reporter
  }
  return { fileRequiredObligationIds, reporterByObligationId }
}
