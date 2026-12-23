import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { serviceEquipment, worksites } from "@/db/schema"
import { requirePermission } from "@/lib/auth/can"
import { canAccessWorksite, serviceWorksiteScope } from "@/lib/auth/scope"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { MetaBadge } from "@/components/states/state-badge"
import { getEquipmentServiceHistory } from "@/lib/services/service-equipment-history"
import { formatDate, pluralize } from "@/lib/utils"
import { equipmentKindLabel } from "../catalog-contract"
import { EquipmentDetailActions } from "../equipment-actions"
import { loadEquipmentFormOptions } from "../form-options"
import { DetailItem } from "@/components/ui/detail-item"
import { EquipmentServiceHistory } from "./service-history"

export const metadata: Metadata = { title: "Equipo de servicio" }

/**
 * Ficha de un equipo y su historial de intervenciones. Es lo que el
 * registro existe para responder: cuándo se calibró por última vez, quién lo
 * pidió y cuánto costó.
 */
export default async function EquipoDetailPage({ params }: { params: Promise<{ id: string }> }) {
  let session
  try { session = await requirePermission("admin:service_equipment") }
  catch { redirect("/forbidden") }

  const { id } = await params

  const [equipment] = await db
    .select({
      id: serviceEquipment.id, code: serviceEquipment.code, name: serviceEquipment.name,
      kind: serviceEquipment.kind, brand: serviceEquipment.brand, model: serviceEquipment.model,
      serialNumber: serviceEquipment.serialNumber, notes: serviceEquipment.notes,
      isActive: serviceEquipment.isActive, needsReview: serviceEquipment.needsReview,
      createdAt: serviceEquipment.createdAt,
      worksiteId: serviceEquipment.worksiteId,
      worksiteName: worksites.name,
    })
    .from(serviceEquipment)
    .innerJoin(worksites, eq(serviceEquipment.worksiteId, worksites.id))
    .where(eq(serviceEquipment.id, id))

  if (!equipment || !canAccessWorksite(session, equipment.worksiteId)) notFound()

  const [history, formOptions] = await Promise.all([
    getEquipmentServiceHistory(equipment.id, undefined, serviceWorksiteScope(session)),
    loadEquipmentFormOptions(session, [equipment.kind]),
  ])
  const lastServiced = history.find((record) => record.costRecordedAt) ?? history[0]
  // Lo que la ficha no tiene se dice una vez, no con un «—» por campo.
  const missingDetails = [
    !equipment.brand && "marca",
    !equipment.model && "modelo",
    !equipment.serialNumber && "número de serie",
  ].filter((item): item is string => Boolean(item))

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={`${equipment.code} · ${equipment.name}`}
        description={`${equipmentKindLabel(equipment.kind)} · ${equipment.worksiteName}`}
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Administración", href: "/admin" },
            { label: "Equipos de servicio", href: "/admin/equipos" },
            { label: equipment.code },
          ]} />
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* La ficha la dio de alta una solicitud: le falta nombre real,
                marca, modelo y serie. Se apaga al editarla. */}
            {equipment.needsReview && (
              <MetaBadge meta={{ label: "Por completar", variant: "warning" }} />
            )}
            <MetaBadge meta={{ label: `${equipment.isActive ? "Activo" : "De baja"}`, variant: equipment.isActive ? "success" : "default" }} dot />
            <EquipmentDetailActions
              equipment={{
                id: equipment.id, code: equipment.code, name: equipment.name, kind: equipment.kind,
                brand: equipment.brand, model: equipment.model, serialNumber: equipment.serialNumber,
                worksiteId: equipment.worksiteId, notes: equipment.notes, isActive: equipment.isActive,
              }}
              worksites={formOptions.worksites}
              kindOptions={formOptions.kindOptions}
            />
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <section className="min-w-0">
          <h2 className="text-h2 text-[var(--color-text)]">
            Historial de servicios
            {history.length > 0 && (
              <span className="ml-2 text-xs font-normal text-[var(--color-text-subtle)]">
                {`${history.length} ${pluralize(history.length, "intervención", "intervenciones")}`}
              </span>
            )}
          </h2>
          <div className="mt-3">
            <EquipmentServiceHistory history={history.map((record) => ({
              requestItemId: record.requestItemId,
              requestId: record.requestId,
              requestCode: record.requestCode,
              serviceName: record.serviceName,
              itemStatus: record.itemStatus,
              requestedAt: record.requestedAt,
              requesterName: record.requesterName,
              orderId: record.orderId,
              orderCode: record.orderCode,
              subtotal: record.subtotal,
              costRecordedAt: record.costRecordedAt,
            }))} />
          </div>
        </section>

        <aside className="rounded-[var(--radius-2xl)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] p-4 lg:sticky lg:top-6">
          <h2 className="text-sm font-semibold text-[var(--color-text)]">Ficha</h2>
          <dl className="mt-3 divide-y divide-[var(--color-border)]">
            <DetailItem label="Código interno" value={equipment.code} mono />
            <DetailItem label="Tipo" value={equipmentKindLabel(equipment.kind)} />
            <DetailItem label="Faena" value={equipment.worksiteName} />
            {equipment.brand && <DetailItem label="Marca" value={equipment.brand} />}
            {equipment.model && <DetailItem label="Modelo" value={equipment.model} />}
            {equipment.serialNumber && <DetailItem label="N° de serie" value={equipment.serialNumber} mono />}
            <DetailItem label="Alta en el registro" value={formatDate(equipment.createdAt)} />
            <DetailItem
              label="Última intervención"
              value={lastServiced ? formatDate(lastServiced.requestedAt) : "Sin registro"}
            />
          </dl>
          {missingDetails.length > 0 && (
            <p className="mt-3 border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-text-muted)]">
              Falta {missingDetails.join(", ")}. Se completa con «Editar equipo».
            </p>
          )}
          {equipment.notes && (
            <p className="mt-3 border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-text-muted)]">
              {equipment.notes}
            </p>
          )}
        </aside>
      </div>
    </PageContainer>
  )
}
