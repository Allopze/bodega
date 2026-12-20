import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { can, requirePermission } from "@/lib/auth/can"
import { listPdtpAdminCatalogs, listRoleSlugs, systemRoleLabels } from "@/lib/services/pdtp/admin-catalogs"
import { PdtpCatalogView } from "./pdtp-catalog-view"
import type { CatalogActivityRow } from "./activity-form"

export const metadata: Metadata = { title: "Catálogos PDTP" }

export default async function PdtpCatalogsPage() {
  let session
  try {
    session = await requirePermission("admin:pdtp_catalog")
  } catch {
    redirect("/forbidden")
  }

  const [{ responsibles, programs, sheets, activities }, roleOptions] = await Promise.all([
    listPdtpAdminCatalogs(),
    listRoleSlugs(),
  ])

  const roleLabels = systemRoleLabels()
  const canManagePrograms = can(session, "prevention:pdtp:program:manage")
  // Un programa se nombra por su título; el identificador interno nunca se muestra. Un título vacío
  // (hay programas creados sin él) cae a «PDTP {año}».
  const programTitle = (program: { title: string | null; year: number }) => program.title?.trim() || `PDTP ${program.year}`

  return (
    <PdtpCatalogView
      actionProps={{
        programs: programs.map((p) => ({ id: p.id, year: p.year, version: p.version, status: p.status, title: programTitle(p) })),
        roleOptions,
        roleLabels,
        canManagePrograms,
        responsibleCatalog: responsibles.filter((responsible) => responsible.isActive).map((responsible) => ({ slug: responsible.slug, displayName: responsible.displayName })),
        catalogActivities: activities.map((activity) => ({
          id: activity.id,
          code: activity.code,
          title: activity.title,
          description: activity.description,
          status: activity.status as "draft" | "active" | "retired",
          currentRevision: activity.currentRevision,
          executionGuidance: activity.executionGuidance,
        })),
      }}
      tabsProps={{
        activities: activities.map((activity) => ({
          ...activity,
          status: activity.status as CatalogActivityRow["status"],
          updatedAt: activity.updatedAt,
          revisions: activity.revisions.map((revision) => ({
            revision: revision.revision,
            title: revision.title,
            description: revision.description,
            executionGuidance: revision.executionGuidance,
            changeNote: revision.changeNote ?? "",
            createdAt: revision.createdAt,
          })),
        })),
        roleOptions,
        roleLabels,
        responsibles: responsibles.map((r) => ({
          slug: r.slug,
          displayName: r.displayName,
          roleName: r.roleName ?? "",
          kind: r.kind,
          notes: r.notes ?? "",
          isActive: r.isActive,
        })),
        sheets: sheets.map((s) => ({
          id: s.id,
          code: s.code,
          programId: s.programId ?? "",
          label: s.label,
          area: s.area,
          defaultScopeRoles: Array.isArray(s.defaultScopeRoles) ? s.defaultScopeRoles as string[] : [],
          isActive: s.isActive,
        })),
        programs: programs.map((p) => ({
          id: p.id,
          year: p.year,
          version: p.version,
          status: p.status,
          title: programTitle(p),
          href: `/prevencion/pdtp/${encodeURIComponent(p.id)}`,
        })),
        draftPrograms: programs.filter((p) => p.status === "draft").map((p) => ({
          id: p.id,
          year: p.year,
          version: p.version,
          status: p.status,
          title: programTitle(p),
          href: `/prevencion/pdtp/${encodeURIComponent(p.id)}/editar`,
        })),
        canManagePrograms,
      }}
    />
  )
}
