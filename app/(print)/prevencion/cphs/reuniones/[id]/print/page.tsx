import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getCompanyProfile } from "@/lib/services/system-settings"
import { getCommitteeMinutesDocument } from "@/lib/services/prevention-cphs"
import { redirectPrintRejection } from "../../../../../print-access"
import { PrintButton } from "../../../../informacion-riesgos/[id]/print/print-button"
import { ACTA_STYLES, CommitteeMinutesDocument } from "./document"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Acta del comité paritario" }

export default async function CommitteeMinutesPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const from = `/prevencion/cphs/reuniones/${id}/print`
  let session
  try {
    session = await requirePermission("prevention:cphs:view")
  } catch (error) {
    redirectPrintRejection(error, from)
  }
  const [data, company] = await Promise.all([
    getCommitteeMinutesDocument(id, { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions ?? [] }),
    getCompanyProfile(),
  ])
  if (!data) notFound()

  return (
    <>
      <style>{ACTA_STYLES}</style>
      <PrintButton backHref={`/prevencion/cphs/${data.committee.id}#sesiones`} backLabel="Volver al comité" />
      <CommitteeMinutesDocument data={data} companyName={company.name} />
    </>
  )
}
