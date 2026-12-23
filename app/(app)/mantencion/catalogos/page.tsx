import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { PageContainer } from "@/components/ui/page-container"
import { CatalogsWorkbench, type CatalogCounts } from "@/components/mantencion/jefatura/catalogos/catalogs-workbench"
import { requirePermission } from "@/lib/auth/can"
import { canEditMantCatalogs, equipmentScope, isWorksiteInScope, viewerFromSession } from "@/lib/services/mantencion/access"
import { catalogFromSlug } from "@/lib/mantencion/catalog-labels"
import { listCatalogAdminRows } from "@/lib/services/mantencion/catalog-admin"
import { listMantCatalogs, listOwnWorkshops } from "@/lib/services/mantencion/catalogs"
import { listMantWorksites, type MantWorksite } from "@/lib/services/mantencion/worksites"

export const metadata: Metadata = { title: "Catálogos de Mantención" }
export const dynamic = "force-dynamic"

export default async function CatalogsPage({ searchParams }: { searchParams: Promise<{ catalogo?: string | string[] }> }) {
  let session
  try {
    session = await requirePermission("mant:equipment:manage", "/mantencion/catalogos")
  } catch {
    redirect("/forbidden")
  }
  // Son comunes a todas las faenas; un taller propio, de la suya (las acciones lo vuelven a exigir).
  const viewer = viewerFromSession(session)
  const canEdit = canEditMantCatalogs(viewer)
  const scope = equipmentScope(viewer)
  const raw = (await searchParams).catalogo
  const catalog = catalogFromSlug(Array.isArray(raw) ? raw[0] : raw)

  // `all.workshops` trae sólo los externos: la pestaña Talleres cuenta también los propios (activos o no). Las faenas
  // activas sólo las necesita el diálogo de talleres de quien puede editar.
  const [rows, all, ownWorkshops, worksites] = await Promise.all([
    listCatalogAdminRows(catalog),
    listMantCatalogs({ includeInactive: true }),
    listOwnWorkshops({ includeInactive: true }),
    catalog === "workshops" && canEdit ? listMantWorksites() : Promise.resolve<MantWorksite[]>([]),
  ])
  const counts: CatalogCounts = {
    brands: all.brands.length,
    workshops: all.workshops.length + ownWorkshops.length,
    drivers: all.drivers.length,
    workTypes: all.workTypes.length,
    oils: all.oils.length,
  }

  return (
    <PageContainer>
      <CatalogsWorkbench
        catalog={catalog}
        rows={rows}
        counts={counts}
        canEdit={canEdit}
        lockedIds={rows.filter((row) => row.worksiteId && !isWorksiteInScope(scope, row.worksiteId)).map((row) => row.id)}
        worksites={worksites.filter((site) => isWorksiteInScope(scope, site.id)).map((site) => ({ id: site.id, name: site.name }))}
      />
    </PageContainer>
  )
}
