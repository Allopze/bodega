import Link from "next/link"
import { CheckCircle } from "@phosphor-icons/react/dist/ssr"
import { MetaBadge } from "@/components/states/state-badge"
import { COMMITTEE_FUNCTIONS, COMMITTEE_FUNCTIONS_BASIS, isNegligenceAgreement } from "@/lib/prevention/cphs"
import { formatDate } from "@/lib/utils"

export interface AgreementInfo {
  id: string
  description: string
  meetingId: string
  meetingCode: string
  heldAt: string | null
}

/** Acuerdos de todas las sesiones, consultables sin abrir cada acta. */
export function CommitteeAgreements({ agreements }: { agreements: AgreementInfo[] }) {
  if (agreements.length === 0) return null
  return (
    <section id="acuerdos" className="space-y-3">
      <h2 className="text-sm font-semibold">Acuerdos ({agreements.length})</h2>
      <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
        {agreements.map((agreement) => (
          <li key={agreement.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-sm">
            <div className="min-w-0 max-w-prose">
              {isNegligenceAgreement(agreement.description) && <MetaBadge meta={{ label: "Negligencia inexcusable", variant: "info" }} className="mb-1" />}
              <p className="whitespace-normal break-words">{agreement.description}</p>
            </div>
            <Link className="shrink-0 text-xs underline" href={`/prevencion/cphs/reuniones/${agreement.meetingId}/print`}>
              Acta {agreement.meetingCode}{agreement.heldAt ? ` · ${formatDate(agreement.heldAt)}` : ""}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Funciones del comité (art. 47 DS 44) con la pantalla donde se ejerce cada una. */
export function CommitteeFunctionsChecklist({ committeeId }: { committeeId: string }) {
  return (
    <section id="funciones" className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold">Funciones del comité</h2>
        <p className="text-xs text-[var(--color-text-subtle)]">{COMMITTEE_FUNCTIONS_BASIS}</p>
      </div>
      <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
        {COMMITTEE_FUNCTIONS.map((item) => (
          <li key={item.key} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-sm">
            <div className="flex min-w-0 max-w-prose items-start gap-2">
              <CheckCircle size={18} className="mt-0.5 shrink-0 text-[var(--color-text-subtle)]" aria-hidden="true" />
              <div>
                <p className="font-medium">
                  {item.label}
                  {!item.backed && <MetaBadge meta={{ label: "Verificar", variant: "outline" }} className="ml-2" />}
                </p>
                <p className="text-xs text-[var(--color-text-subtle)]">{item.description}</p>
              </div>
            </div>
            <Link className="shrink-0 text-xs underline" href={item.href.replace("{committeeId}", committeeId)}>{item.hrefLabel}</Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
