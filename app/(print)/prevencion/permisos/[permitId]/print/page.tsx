import { cache } from "react"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import QRCode from "qrcode"
import { requirePermission } from "@/lib/auth/can"
import { getAppBaseUrl } from "@/lib/email/smtp"
import { redirectPrintRejection } from "../../../../print-access"
import { PrintButton } from "../../../informacion-riesgos/[id]/print/print-button"
import { ACTA_STYLES, PermitPrintDocument, loadPermitPrintData } from "./document"

export const dynamic = "force-dynamic"

interface PageProps { params: Promise<{ permitId: string }> }

/**
 * `generateMetadata` y la página piden el mismo permiso: `cache` las colapsa en
 * una lectura por solicitud (misma razón que el acta de inspección). Sin sesión
 * devuelve `"sin-sesion"` y sin permiso `"sin-acceso"`; la página manda cada caso
 * a donde corresponde y el título no se calcula para quien no puede ver el permiso.
 */
const loadPermit = cache(async (permitId: string) => {
  let session
  try {
    session = await requirePermission("prevention:permits:view")
  } catch (error) {
    return error instanceof Error && error.message.startsWith("Unauthorized")
      ? "sin-sesion" as const
      : "sin-acceso" as const
  }
  // El alcance de faena lo resuelve el servicio: fuera de alcance devuelve null (404).
  return loadPermitPrintData(permitId, session)
})

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { permitId } = await params
  const data = await loadPermit(permitId)
  if (!data || data === "sin-acceso" || data === "sin-sesion") return { title: "Permiso de trabajo" }
  return { title: `Permiso ${data.permit.code} · ${data.typeName}` }
}

export default async function PermitPrintPage({ params }: PageProps) {
  const { permitId } = await params
  const from = `/prevencion/permisos/${permitId}/print`
  const data = await loadPermit(permitId)
  if (data === "sin-sesion") redirect(`/login?callbackUrl=${encodeURIComponent(from)}`)
  if (data === "sin-acceso") redirectPrintRejection(new Error("Forbidden"), from)
  if (!data) notFound()

  const fichaUrl = `${getAppBaseUrl()}/prevencion/permisos/${permitId}`
  const qrSvg = await QRCode.toString(fichaUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M" })

  return (
    <>
      <style>{ACTA_STYLES}</style>
      <PrintButton backHref={`/prevencion/permisos/${permitId}`} backLabel="Volver al permiso" />
      <PermitPrintDocument data={data} qrSvg={qrSvg} fichaUrl={fichaUrl} />
    </>
  )
}
