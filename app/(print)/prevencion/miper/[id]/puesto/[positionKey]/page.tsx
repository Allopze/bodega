import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getMiperPositionSheet } from "@/lib/services/miper/position-sheet"
import { getCompanyProfile } from "@/lib/services/system-settings"
import { redirectPrintRejection } from "../../../../../print-access"
import { PrintButton } from "../../../../informacion-riesgos/[id]/print/print-button"
import { ACTA_STYLES, MiperPositionDocument } from "./document"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Información por puesto (MIPER)" }

export default async function MiperPositionPrintPage({ params }: { params: Promise<{ id: string; positionKey: string }> }) {
  const { id, positionKey: rawKey } = await params
  const positionKey = decodeURIComponent(rawKey)
  const from = `/prevencion/miper/${id}/puesto/${rawKey}`
  let session
  try {
    session = await requirePermission("prevention:risk:view")
  } catch (error) {
    redirectPrintRejection(error, from)
  }
  const [sheet, company] = await Promise.all([
    getMiperPositionSheet(id, positionKey, { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions ?? [] }).catch(() => null),
    getCompanyProfile(),
  ])
  if (!sheet) notFound()

  return (
    <>
      <style>{ACTA_STYLES}</style>
      <PrintButton backHref={`/prevencion/miper/${id}`} backLabel="Volver a la MIPER" />
      <MiperPositionDocument sheet={sheet} companyName={company.name} />
    </>
  )
}
