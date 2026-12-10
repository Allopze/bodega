import Link from "next/link"
import { auth } from "@/lib/auth/auth"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { cardSurface } from "@/components/ui/card"
import { MetaBadge } from "@/components/states/state-badge"
import { cn, formatDate } from "@/lib/utils"
import { isNegligenceAgreement } from "@/lib/prevention/cphs"
import { listIncidentCphsRulings } from "@/lib/services/prevention-cphs"

/**
 * «Pronunciamiento del CPHS» (CTL-11): lo que el comité decidió sobre la
 * negligencia inexcusable de este incidente (art. 47 DS 44), con enlace al acta.
 * Se oculta si el comité no se ha pronunciado o la persona no ve CPHS.
 */
export async function CphsRulingCard({ incidentId }: { incidentId: string }) {
  const session = await auth()
  if (!session) return null
  const rulings = await listIncidentCphsRulings(incidentId, {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }).catch(() => [])
  const items = rulings.filter((ruling) => isNegligenceAgreement(ruling.description))
  if (items.length === 0) return null

  return (
    <section className={cn(cardSurface(), "space-y-2 p-4")} aria-labelledby="cphs-ruling-heading">
      <h2 id="cphs-ruling-heading" className="font-semibold">Pronunciamiento del CPHS</h2>
      <ul className="divide-y divide-[var(--color-border)] text-sm">
        {items.map((ruling) => (
          <li key={ruling.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
            <div className="min-w-0">
              <MetaBadge meta={{ label: "Negligencia inexcusable", variant: "info" }} className="mb-1" />
              <p className="whitespace-normal break-words">{ruling.description.replace(/^\[Negligencia inexcusable\]\s*/, "")}</p>
              <p className="text-xs text-[var(--color-text-subtle)]">{ruling.committeeName}</p>
            </div>
            <Link className="shrink-0 text-xs underline" href={`/prevencion/cphs/reuniones/${ruling.meetingId}/print`}>
              Acta {ruling.meetingCode}{ruling.heldAt ? ` · ${formatDate(ruling.heldAt)}` : ""}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
