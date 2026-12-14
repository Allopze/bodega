import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { canAccessWorksite } from "@/lib/auth/scope"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { EmptyState } from "@/components/ui/empty-state"
import { Callout } from "@/components/ui/callout"
import { getDispatchGuideDetail, officeWorksiteStatus } from "@/lib/services/dispatch-guides"
import { loadGuideFormData } from "../../guide-form-data"
import { GuideForm } from "../../guide-form"
import { updateGuideAction } from "../../actions"
import type { GuideProductOption } from "../../guide-form.types"

export const metadata: Metadata = { title: "Editar guía de despacho" }

export default async function EditDispatchGuidePage({ params }: { params: Promise<{ id: string }> }) {
  let session
  try { session = await requirePermission("warehouse:create_guide") }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/bodega/guias")}`) }

  const { id } = await params

  // Sin bodega de oficina el formulario no tiene origen ni stock que ofrecer: se dice qué hacer en
  // vez de devolver un 500 (`loadGuideFormData` lanza a propósito, igual que donde se mueve stock).
  const office = await officeWorksiteStatus()
  if (!office.ok) {
    return (
      <PageContainer width="form">
        <PageHeader
          title="Editar guía de despacho"
          breadcrumb={<Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Bodega", href: "/bodega" },
            { label: "Guías de despacho", href: "/bodega/guias" },
            { label: "Editar" },
          ]} />}
        />
        <Callout tone="warning" role="alert" title="No se puede editar la guía todavía">
          {office.message}
        </Callout>
      </PageContainer>
    )
  }

  const [detail, data] = await Promise.all([
    getDispatchGuideDetail(id),
    loadGuideFormData(session),
  ])
  if (!detail) notFound()
  const { guide } = detail
  if (!canAccessWorksite(session, guide.destinationWorksiteId)) notFound()
  // La guía guarda su faena de origen: una histórica conserva el nombre con que
  // se emitió aunque después renombren la oficina.
  const originWorksiteName = guide.originWorksite?.name ?? data.office.name

  const breadcrumb = (
    <Breadcrumbs items={[
      { label: "Inicio", href: "/dashboard" },
      { label: "Bodega", href: "/bodega" },
      { label: "Guías de despacho", href: "/bodega/guias" },
      { label: guide.code, href: `/bodega/guias/${guide.id}` },
      { label: "Editar" },
    ]} />
  )

  if (guide.status !== "draft") {
    return (
      <PageContainer width="form">
        <PageHeader title={`Guía ${guide.code}`} breadcrumb={breadcrumb} />
        <div className="rounded-[var(--radius-2xl)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
          <EmptyState
            tone="warning"
            title="Esta guía ya no es un borrador"
            description="Una guía despachada documenta un hecho histórico y no se edita. Si hay un error, anúlala indicando el motivo y emite una nueva."
          />
        </div>
      </PageContainer>
    )
  }

  // Las opciones sólo traen productos con saldo hoy. Un producto que quedó sin
  // stock después de guardar el borrador seguiría en la guía pero desaparecería
  // del formulario, dejando su línea sin nombre: se agrega con saldo 0 para que
  // se vea, y el despacho será el que impida sacarlo.
  const optionIds = new Set(data.products.map((product) => product.productId))
  const missingProducts: GuideProductOption[] = guide.items
    .filter((item) => !optionIds.has(item.productId))
    .map((item) => ({
      productId:     item.productId,
      sku:           item.product?.sku ?? "",
      name:          item.product?.name ?? "Producto",
      unitOfMeasure: item.unitOfMeasure,
      available:     0,
    }))

  // Una GDI de adquisiciones puede traer el mismo producto en varias líneas de
  // OC. Cada fila viaja con su renglón de origen y, si el producto se repite,
  // con una etiqueta que permita distinguirlas en pantalla.
  const requestCodeByPoItem = new Map(
    (guide.purchaseOrder?.items ?? []).map((poItem) => [poItem.id, poItem.requestItem?.request?.code ?? null]),
  )
  const linesPerProduct = new Map<string, number>()
  for (const item of guide.items) linesPerProduct.set(item.productId, (linesPerProduct.get(item.productId) ?? 0) + 1)
  const seenPerProduct = new Map<string, number>()
  function sourceLabelFor(item: (typeof guide.items)[number]): string | undefined {
    const total = linesPerProduct.get(item.productId) ?? 1
    if (!item.purchaseOrderItemId || total < 2) return undefined
    const position = (seenPerProduct.get(item.productId) ?? 0) + 1
    seenPerProduct.set(item.productId, position)
    const requestCode = requestCodeByPoItem.get(item.purchaseOrderItemId)
    return [requestCode, `línea ${position} de ${total} de este producto en la OC`].filter(Boolean).join(" · ")
  }

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={`Editar guía ${guide.code}`}
        description={`Traslado desde ${originWorksiteName}. Solo los borradores pueden modificarse.`}
        breadcrumb={breadcrumb}
      />
      <GuideForm
        originWorksiteName={originWorksiteName}
        currentUserName={session.user.name ?? session.user.email ?? "el emisor"}
        worksites={data.worksites}
        workers={data.workers}
        vehicles={data.vehicles}
        products={[...data.products, ...missingProducts]}
        action={updateGuideAction}
        initial={{
          guideId: guide.id,
          destinationWorksiteId: guide.destinationWorksiteId,
          dispatcherWorkerId: guide.dispatcherWorkerId ?? "",
          receiverWorkerId: guide.receiverWorkerId ?? "",
          vehicleId: guide.vehicleId ?? "",
          driverWorkerId: guide.driverWorkerId ?? "",
          notes: guide.notes ?? "",
          items: guide.items.map((item) => ({
            productId: item.productId,
            quantity: String(item.quantity),
            unitOfMeasure: item.unitOfMeasure,
            notes: item.notes ?? "",
            ...(guide.purchaseOrderId ? { sourceGuideItemId: item.id, sourceLabel: sourceLabelFor(item) } : {}),
          })),
        }}
      />
    </PageContainer>
  )
}
