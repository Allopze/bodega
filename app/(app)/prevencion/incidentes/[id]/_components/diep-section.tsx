import Link from "next/link"
import { can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { auth } from "@/lib/auth/auth"
import { cardSurface } from "@/components/ui/card"
import { cn, formatDate } from "@/lib/utils"
import { getIncidentDiepBundle } from "@/lib/services/prevention-occupational-health"
import { DiepForm } from "./diep-form"

/**
 * Sección DIEP de un incidente de presunta enfermedad profesional (INC-07): el
 * agente causal, el puesto, el inicio de síntomas y la exposición que pide la
 * denuncia, enlazados con la vigilancia de la salud. No guarda diagnóstico. Se
 * monta sólo cuando `eventType === 'suspected_occupational_disease'`.
 */
export async function DiepSection({ incidentId }: { incidentId: string }) {
  const session = await auth()
  if (!session) return null
  const bundle = await getIncidentDiepBundle(incidentId, {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }).catch(() => null)
  if (!bundle) return null
  const { diep, requests, canEdit } = bundle
  const canRequest = can(session, "prevention:hygiene:assess") || can(session, "prevention:health:manage_surveillance")

  return (
    <section className={cn(cardSurface(), "space-y-3 p-4")} aria-labelledby="diep-heading">
      <div>
        <h2 id="diep-heading" className="font-semibold">DIEP: denuncia de enfermedad profesional</h2>
        <p className="text-xs text-[var(--color-text-subtle)]">
          Para una enfermedad profesional se registra la DIEP en lugar de la DIAT. Acá queda el agente, el puesto y la exposición; el diagnóstico no se guarda en este expediente.
        </p>
      </div>

      {diep && !canEdit && (
        <dl className="grid gap-3 text-sm md:grid-cols-2">
          <div><dt className="text-[var(--color-text-subtle)]">Agente causal</dt><dd>{diep.causalAgent}</dd></div>
          <div><dt className="text-[var(--color-text-subtle)]">Puesto</dt><dd>{diep.positionSnapshot ?? "—"}</dd></div>
          <div><dt className="text-[var(--color-text-subtle)]">Inicio de síntomas</dt><dd>{diep.symptomsStartedOn ? formatDate(diep.symptomsStartedOn) : "—"}</dd></div>
          <div><dt className="text-[var(--color-text-subtle)]">Años de exposición</dt><dd>{diep.exposureYears ?? "—"}</dd></div>
        </dl>
      )}

      {canEdit && (
        <DiepForm
          incidentId={incidentId}
          diep={diep ? {
            causalAgent: diep.causalAgent,
            exposureAgentId: diep.exposureAgentId,
            exposureGroupId: diep.exposureGroupId,
            workerPositionId: diep.workerPositionId,
            symptomsStartedOn: diep.symptomsStartedOn,
            exposureYears: diep.exposureYears,
            riskEntryId: diep.riskEntryId,
            notes: diep.notes,
          } : null}
          agents={bundle.agents}
          groups={bundle.groups}
          positions={bundle.positions}
          risks={bundle.risks}
          workerId={bundle.workerIds[0] ?? null}
          canRequest={canRequest}
          requests={requests.map((item) => ({
            id: item.id, kind: item.kind, requestedOn: item.requestedOn, folio: item.folio, status: item.status,
            response: item.response, respondedOn: item.respondedOn, evidencePath: item.evidencePath, subject: "Este incidente",
          }))}
        />
      )}

      <p className="text-xs">
        Vigilancia de la salud:{" "}
        <Link href="/prevencion/higiene?tab=programs" className="underline">programas de vigilancia</Link>
        {diep?.exposureGroupId && <> · <Link href={`/prevencion/higiene/grupos/${diep.exposureGroupId}`} className="underline">grupo de exposición</Link></>}
      </p>
    </section>
  )
}
