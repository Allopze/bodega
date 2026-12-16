import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { can, requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { listInspectionWorksites, type InspectionAccess } from "@/lib/services/prevention-inspections"
import { listIntakePages } from "@/lib/services/prevention-inspections/paper-intake"
import { kickPaperHeaderReads } from "@/lib/services/prevention-inspections/paper-header-reads"
import { headerReadWanted } from "@/lib/services/inspection-forms/header-read"
import { listCommandCodeModels } from "@/lib/services/inspection-forms/paper-reader-client"
import {
  loadCommandCodeApiKey,
  loadPaperReaderSettings,
  localReaderUrl,
  readPaperReaderAdminStatus,
} from "@/lib/services/inspection-forms/paper-reader-settings"
import type { ReaderSettingsView } from "./_components/reader-settings-dialog"
import { QueueScreen } from "./_components/queue-screen"
import { statusOfTab, tabCounts } from "./_lib/queue"

export const metadata: Metadata = { title: "Reportes de turno" }
export const dynamic = "force-dynamic"

/**
 * Reportes de turno: la cola de los «Reporte de Equipos» en papel subidos con CamScanner. Se protege con
 * `prevention:inspections:ingest` (el mismo permiso que adjunta el papel a una inspección); el servicio
 * vuelve a exigirlo y acota por faena. Ocultar el ítem del menú no es autorización.
 */
export default async function ReportesTurnoPage({ searchParams }: { searchParams: Promise<{ estado?: string | string[] }> }) {
  let session
  try { session = await requirePermission("prevention:inspections:ingest") }
  catch { redirect("/forbidden") }

  const access: InspectionAccess = {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }
  const raw = (await searchParams).estado
  const status = statusOfTab(Array.isArray(raw) ? raw[0] : raw)

  // Una sola lectura de toda la cola: de ahí salen los tres contadores y la pestaña activa.
  const [allPages, worksites] = await Promise.all([
    listIntakePages(access, {}),
    // `listInspectionWorksites` pide `view`; quien sólo tiene `ingest` no las vería. El servicio de carga
    // acota por alcance igual, así que las faenas salen de lo que la cola ya trae si falla.
    listInspectionWorksites(access).catch(() => []),
  ])
  const pages = allPages.filter((page) => page.status === status)
  // Páginas cuya letra no se ha leído (el lector estaba caído al subir o recién volvió): se dispara la lectura,
  // sea la del encabezado o la del detalle (operador, área, control y observaciones). También las ya leídas
  // que esperan decidir si se registran solas (el registro automático recién encendido, por ejemplo).
  const wantsRun = (page: (typeof allPages)[number]) =>
    headerReadWanted(page.headerRead) || headerReadWanted(page.detailRead) || page.autoRegister.state === "waiting"
  if (allPages.some((page) => page.status === "pending" && wantsRun(page))) kickPaperHeaderReads()
  const readerSettings = can(session, "admin:config") ? await loadReaderSettingsView() : null
  const fallbackWorksites = Array.from(new Map(allPages.map((page) => [page.worksiteId, { id: page.worksiteId, name: page.worksiteName }])).values())

  return (
    <QueueScreen
      pages={pages}
      status={status}
      counts={tabCounts(allPages)}
      worksites={worksites.length > 0 ? worksites : fallbackWorksites}
      readerSettings={readerSettings}
    />
  )
}

/** Lo que el diálogo «Lector de letra» necesita, sin ninguna llave. */
async function loadReaderSettingsView(): Promise<ReaderSettingsView> {
  const [status, settings, commandCodeKey] = await Promise.all([
    readPaperReaderAdminStatus(),
    loadPaperReaderSettings(),
    loadCommandCodeApiKey(),
  ])
  // El catálogo vivo es un extra: si Command Code no responde, queda la lista de partida.
  const commandCodeModels = commandCodeKey
    ? await listCommandCodeModels(commandCodeKey)
      .then((models) => models.filter((model) => model.vision !== false).map(({ id, label }) => ({ id, label })))
      .catch(() => null)
    : null
  return {
    status,
    provider: settings.provider,
    enabled: settings.enabled,
    model: settings.model,
    effort: settings.effort,
    autoRegister: settings.autoRegister,
    localUrl: localReaderUrl(),
    commandCodeModels,
  }
}
