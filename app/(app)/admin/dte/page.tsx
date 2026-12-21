import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { desc } from "drizzle-orm"
import { db } from "@/db"
import { dteSyncRuns } from "@/db/schema"
import { requirePermission } from "@/lib/auth/can"
import { readDtePortalAdminStatus } from "@/lib/services/dte-portal/settings"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { DteCredentialsForm } from "./credentials-form"
import { DteSyncActions, DteForceSyncControl } from "./dte-sync-actions"
import { DteSyncList } from "./dte-sync-list"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Sincronización DTE" }

const DTE_BREADCRUMBS = (
  <Breadcrumbs items={[
    { label: "Inicio", href: "/dashboard" },
    { label: "Administración", href: "/admin" },
    { label: "Sincronización DTE" },
  ]} />
)

/**
 * Release que clasifica y redacta el error antes de persistirlo
 * (`classifyDteFailure`, 2026-08-11). Las corridas anteriores pueden llevar
 * payload crudo del portal, así que su motivo no se muestra en pantalla.
 */
const REDACTED_ERROR_SINCE = "2026-08-11"

export default async function DtePage() {
  let session
  try { session = await requirePermission("admin:dte_sync") }
  catch { redirect("/forbidden") }

  const [runs, status] = await Promise.all([
    db.query.dteSyncRuns.findMany({
      orderBy: [desc(dteSyncRuns.startedAt)],
      limit: 30,
      // Las filas anteriores a la release que redacta pueden traer payload
      // crudo del portal: se seleccionan igual, pero sólo se envían al cliente
      // las posteriores (ver REDACTED_ERROR_SINCE). Sin el motivo, la alerta
      // manda a una pantalla donde no se puede diagnosticar nada.
      columns: {
        id: true,
        error: true,
        periodo: true,
        trigger: true,
        status: true,
        reconciliationStatus: true,
        reconciliationError: true,
        rowsSeen: true,
        rowsInserted: true,
        rowsUpdated: true,
        startedAt: true,
        finishedAt: true,
      },
    }),
    readDtePortalAdminStatus(),
  ])

  const syncPausedReason = status.syncEnabled
    ? undefined
    : "La sincronización está desactivada. Actívala en la configuración del portal para poder sincronizar."

  const runRows = runs.map((run) => ({
    ...run,
    error: run.startedAt >= REDACTED_ERROR_SINCE ? run.error : null,
  }))

  return (
    <PageContainer>
      <PageHeader
        title="Sincronización DTE"
        description="Documentos tributarios recibidos de proveedores (Bandeja de Entrada del portal DTE FacturaEnLínea). Sólo lectura: nunca acepta ni rechaza documentos en el portal."
        breadcrumb={DTE_BREADCRUMBS}
        actions={<DteSyncActions disabledReason={syncPausedReason} />}
      />
      <AdminSectionNav session={session} href="/admin/dte" />

      {/* Un solo aviso de estado: el recuadro de «Configuración» ya dice si el portal está sin configurar,
          pausado o habilitado, y avisa si falta la clave de cifrado. Antes la página repetía dos avisos
          que además se contradecían. */}
      <DteCredentialsForm status={status} />

      <div className="mt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-h2 text-[var(--color-text)]">Historial de sincronización</h2>
          <DteForceSyncControl disabledReason={syncPausedReason} />
        </div>
        <DteSyncList runs={runRows} />
      </div>
    </PageContainer>
  )
}
