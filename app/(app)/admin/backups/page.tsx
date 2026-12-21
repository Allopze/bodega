import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { getBackupStats, getRecentBackups, getBackupConfig } from "@/lib/services/backups"
import { probeCloudreveBackupPath } from "@/lib/services/cloudreve/client"
import { normalizeBackupCloudrevePath } from "@/lib/services/cloudreve/backup"
import { PageHeader, Breadcrumbs } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { BackupsStatusCards } from "./backup-status-cards"
import { BackupsList } from "./backup-list"
import { BackupsActions } from "./backup-actions"
import { BackupSettingsForm } from "./backup-settings-form"
import { BackupDestinationsForm } from "./backup-destinations-form"
import { buildBackupStatusCards } from "./backup-health"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Respaldos del sistema" }

const BACKUPS_BREADCRUMBS = (
  <Breadcrumbs items={[
    { label: "Inicio", href: "/dashboard" },
    { label: "Administración", href: "/admin" },
    { label: "Respaldos" },
  ]} />
)

const BACKUPS_ACTIONS = <BackupsActions />

export default async function BackupsPage() {
  let session
  try { session = await requirePermission("admin:backups") }
  catch { redirect("/forbidden") }
  const [stats, recent, backupConfig] = await Promise.all([
    getBackupStats(),
    getRecentBackups(30),
    getBackupConfig(),
  ])
  const cloudreveProbe = backupConfig.cloudreveBackupsEnabled
    ? await probeCloudreveBackupPath(normalizeBackupCloudrevePath(backupConfig.cloudreveBackupsPath)).catch(() => null)
    : null
  const statusCards = buildBackupStatusCards(stats, {
    enabled: backupConfig.cloudreveBackupsEnabled,
    reachable: cloudreveProbe?.ok ?? null,
  })
  // Sólo se muestra la carpeta cuando el servidor la declara: antes, con la variable vacía,
  // la pantalla decía «Snapshot en el disco del servidor ()».
  const localPath = process.env.BACKUP_DIR?.trim() ?? ""
  const hasBackups = stats.totalBackups > 0

  return (
    <PageContainer>
      <PageHeader
        title="Respaldos del sistema"
        description="Monitorea, ejecuta y verifica los respaldos automáticos de la plataforma."
        breadcrumb={BACKUPS_BREADCRUMBS}
        actions={BACKUPS_ACTIONS}
      />
      <AdminSectionNav session={session} href="/admin/backups" />
      {/* Una sola alarma: sin respaldos, las tarjetas de estado («Nunca se ha ejecutado»,
          «Sin respaldo en 7 días») y el historial vacío repetían este mismo aviso. */}
      {hasBackups ? (
        <BackupsStatusCards cards={statusCards} />
      ) : (
        <section role="alert" className="mb-5 rounded-[var(--radius-xl)] border border-[var(--color-danger)] bg-[var(--color-danger-tint)] p-4 text-[var(--color-danger-ink)]">
          <h2 className="font-semibold">Aún no existe un respaldo verificable</h2>
          <p className="mt-1 text-sm">Revisa la configuración y el destino remoto, y ejecuta el primer respaldo antes de depender de esta recuperación.</p>
          <a href="#backup-settings" className="mt-2 inline-flex min-h-6 items-center text-sm font-semibold underline underline-offset-2">Ir a la configuración</a>
        </section>
      )}

      {/* ── Backup Settings ──────────────────────────────────────────── */}
      <BackupSettingsForm initialConfig={backupConfig} />

      {/* ── Destinos ─────────────────────────────────────────────────── */}
      <BackupDestinationsForm initialConfig={backupConfig} localPath={localPath} />

      <BackupsList backups={recent.map((b) => ({
        id: b.id,
        date: b.backupDate,
        startedAt: b.startedAt,
        completedAt: b.completedAt,
        status: b.status,
        trigger: b.trigger,
        pgSizeBytes: b.pgSizeBytes,
        storageSizeBytes: b.storageSizeBytes,
        configSizeBytes: b.configSizeBytes,
        totalSizeBytes: b.totalSizeBytes,
        cloudreveUploaded: b.cloudreveUploaded,
        manifestSha256: b.manifestSha256?.slice(0, 16) ?? null,
        errorMessage: b.errorMessage,
        appVersion: b.appVersion,
      }))} />
    </PageContainer>
  )
}

