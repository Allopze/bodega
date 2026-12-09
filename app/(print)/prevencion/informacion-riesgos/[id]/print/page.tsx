import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getCompanyProfile } from "@/lib/services/system-settings"
import { getRiskInformation } from "@/lib/services/prevention-risk-information"
import { redirectPrintRejection } from "../../../../print-access"
import { ACTA_STYLES, RiskInformationDocument } from "./document"
import { PrintButton } from "./print-button"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Información de riesgos laborales" }

export default async function RiskInformationPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const from = `/prevencion/informacion-riesgos/${id}/print`
  let session
  try {
    session = await requirePermission("prevention:risk_information:view")
  } catch (error) {
    redirectPrintRejection(error, from)
  }
  const [record, company] = await Promise.all([
    getRiskInformation(id, { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions ?? [] }),
    getCompanyProfile(),
  ])
  if (!record) notFound()
  if (record.status === "pendiente") redirect(`/prevencion/trabajador/${record.workerId}#informacion-riesgos`)

  return (
    <>
      <style>{ACTA_STYLES}</style>
      <PrintButton backHref={`/prevencion/trabajador/${record.workerId}#informacion-riesgos`} backLabel="Volver a la ficha" />
      <RiskInformationDocument record={record} companyName={company.name} />
    </>
  )
}
