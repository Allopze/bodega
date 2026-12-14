import type { WorksiteScope } from "@/lib/auth/scope"
import { listKarinChannelNotices, listReservedCasesForMember } from "@/lib/services/prevention-reserved-cases"
import { todayInChile } from "@/lib/utils"
import { summarizeReservedCases, type ReservedCasesTile } from "./reserved-cases-tile"

/**
 * Carga lo que muestra el tile de casos reservados de Inicio (GR-2). Los casos son los mismos que la lista «Casos que
 * tienes asignados»: permiso, alcance de faena y membresía los resuelve `listReservedCasesForMember`. Sólo metadatos.
 * Los últimos semestres de difusión bastan para el actual y el anterior.
 */
export async function loadReservedCasesTile(args: {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<ReservedCasesTile> {
  const [cases, notices] = await Promise.all([
    listReservedCasesForMember(args),
    listKarinChannelNotices(4),
  ])
  return summarizeReservedCases({ cases, noticePeriods: notices.map((notice) => notice.period), today: todayInChile() })
}
