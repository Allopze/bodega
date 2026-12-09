import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import type { InspectionAccess } from "@/lib/services/prevention-inspections"
import { NOT_FOUND } from "@/lib/services/prevention-inspections-access"
import { getIntakePageForReview } from "@/lib/services/prevention-inspections/paper-intake"
import { formatDate, todayInChile } from "@/lib/utils"
import { ReviewScreen } from "../_components/review-screen"
import { QUEUE_PATH, pageTitle } from "../_lib/queue"

export const metadata: Metadata = { title: "Revisar reporte de turno" }
export const dynamic = "force-dynamic"

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Revisión de una página del papel: foto a la izquierda, formulario a la derecha. `?fecha=` recalcula
 * los equipos con reporte programado ese día (al cambiar la fecha en el formulario). Protegida con
 * `prevention:inspections:ingest`; el servicio vuelve a acotar por faena.
 */
export default async function ReviewIntakePage({ params, searchParams }: {
  params: Promise<{ pageId: string }>
  searchParams: Promise<{ fecha?: string | string[] }>
}) {
  let session
  try { session = await requirePermission("prevention:inspections:ingest") }
  catch { redirect("/forbidden") }

  const { pageId } = await params
  const rawDate = (await searchParams).fecha
  const requestedDate = Array.isArray(rawDate) ? rawDate[0] : rawDate
  const date = requestedDate && ISO_DAY.test(requestedDate) ? requestedDate : undefined

  const access: InspectionAccess = {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }

  let review
  try {
    review = await getIntakePageForReview(pageId, access, { date })
  } catch (error) {
    // Una página inexistente o de una faena fuera del alcance responde igual: no se revela cuál de las dos.
    if (error instanceof Error && error.message === NOT_FOUND) notFound()
    throw error
  }

  // El mismo día con que el servicio calcula los programados: `?fecha=`, la sugerida de la página u hoy.
  const reviewDate = date ?? review.page.suggestedDate ?? todayInChile()

  return (
    <PageContainer>
      <PageHeader
        title="Revisar reporte de turno"
        description={`${pageTitle(review.page)} · ${review.page.worksiteName} · subido ${formatDate(review.page.uploadedAt)}`}
        breadcrumb={<Breadcrumbs items={[
          { label: "Reportes de turno", href: QUEUE_PATH },
          { label: pageTitle(review.page) },
        ]} />}
      />
      {/* `key`: al pasar a la siguiente página la pantalla se monta de nuevo, sin arrastrar lo tecleado. */}
      <ReviewScreen key={review.page.id} review={review} reviewDate={reviewDate} />
    </PageContainer>
  )
}
