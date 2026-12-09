import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Callout } from "@/components/ui/callout"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { LIFTING_ACCESSORY_KIND_LABEL, LIFTING_CERT_WARNING_DAYS, LIFTING_LEGAL_NOTE, liftingCertificateExpiry, type LiftingAccessoryKind } from "@/lib/prevention/lifting"
import { listLiftingAccessories, summarizeAccessoryCertificates } from "@/lib/services/prevention-lifting"
import { listPermitWorksites } from "@/lib/services/prevention-permits"
import { pluralize, todayInChile } from "@/lib/utils"
import { AccessoryList, type AccessoryItem } from "./accessory-list"
import { CreateAccessoryDialog } from "./accessory-dialogs"

export const metadata: Metadata = { title: "Accesorios de izaje" }

export default async function AccesoriosIzajePage() {
  let session
  try { session = await requirePermission("prevention:permits:view") }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/permisos/izaje")}`) }

  const scope = resolveWorksiteScope(session)
  const canManage = session.user.permissions.includes("prevention:lifting:manage")
  const today = todayInChile()
  const [rows, worksites] = await Promise.all([
    listLiftingAccessories(scope),
    canManage
      ? listPermitWorksites({ userId: session.user.id, scope, permissions: session.user.permissions })
      : Promise.resolve([]),
  ])

  const items: AccessoryItem[] = rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    kindLabel: LIFTING_ACCESSORY_KIND_LABEL[row.kind as LiftingAccessoryKind] ?? row.kind,
    identifier: row.identifier,
    description: row.description,
    worksiteId: row.worksiteId,
    worksiteName: row.worksiteName,
    workingLoadLimitKg: row.workingLoadLimitKg,
    status: row.status,
    certificatePath: row.certificatePath,
    certificateExpiry: liftingCertificateExpiry(row, today),
    lastInspection: row.lastInspection,
  }))
  const { expired, expiring } = summarizeAccessoryCertificates(rows, today)
  const createButton = canManage && worksites.length > 0 ? <CreateAccessoryDialog worksites={worksites} hasAccessories={items.length > 0} /> : undefined

  return (
    <PageContainer>
      <PageHeader
        title="Accesorios de izaje"
        description="Eslingas, estrobos, grilletes y ganchos con su certificado y su estado. Los planes de izaje sólo pueden usar los que están vigentes."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención", href: "/prevencion" },
          { label: "Permisos de trabajo", href: "/prevencion/permisos" },
          { label: "Accesorios de izaje" },
        ]} />}
        actions={createButton}
      />
      <div className="space-y-4">
        {expired > 0 && (
          <Callout tone="danger" role="alert" title={`${expired} ${pluralize(expired, "accesorio")} con el certificado vencido`}>
            No se pueden usar en un plan de izaje hasta renovar el certificado. Usa «Renovar certificado» en cada fila.
          </Callout>
        )}
        {expiring > 0 && (
          <Callout tone="warning" title={`${expiring} ${pluralize(expiring, "certificado")} por vencer en ${LIFTING_CERT_WARNING_DAYS} días o menos`}>
            Renuévalos antes de la fecha para no detener los izajes que los usan.
          </Callout>
        )}
        <AccessoryList items={items} canManage={canManage} today={today} createAction={createButton} />
        <p className="text-xs text-[var(--color-text-muted)]">{LIFTING_LEGAL_NOTE}</p>
      </div>
    </PageContainer>
  )
}
