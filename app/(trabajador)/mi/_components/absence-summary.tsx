import { AbsenceStatusBadge } from "@/components/hr/absence-status-badge"
import { absenceLength, absencePeriod } from "@/lib/hr/format"
import type { AbsenceView } from "@/lib/hr/types"
import { DatedText } from "./mi-screen"

/** Qué, cuándo, cuánto y en qué está. Con `name`, para quien mira la de otra persona. */
export function AbsenceSummary({ absence, name }: { absence: AbsenceView; name?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0 text-base font-semibold text-(--color-text)">{name ? absence.workerName : absence.label}</span>
        <AbsenceStatusBadge status={absence.status} />
      </div>
      {name && <span className="text-sm text-(--color-text)">{absence.label}</span>}
      <span className="text-sm text-(--color-text-muted)">
        <DatedText text={`${absencePeriod(absence)} · ${absenceLength(absence)}`} />
      </span>
    </div>
  )
}
