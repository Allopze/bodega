import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { can, requireAnyPermission } from "@/lib/auth/can"
import { loadEquipmentHistoryReport, parseReportView } from "@/lib/services/mantencion/equipment-history-report"
import { HistorialDocument } from "./historial-document"
import { HISTORIAL_PRINT_STYLES } from "./historial-print-styles"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "Historial de mantenciones" }

/**
 * Hoja imprimible del historial de mantenciones de un equipo (`?vista=completo|resumen`). La descarga
 * (`/mantencion/equipos/{id}/historial/pdf`) la abre con Chromium y la imprime. Exige leer el historial
 * (`mant:records:view_*`) y exportar (`mant:export`) igual que la ruta; un equipo fuera del alcance de faenas es
 * «no encontrado», como en la ficha. Abrir esta URL a mano no da nada que el PDF no dé.
 */
export default async function EquipmentHistoryPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  let session
  try {
    session = await requireAnyPermission(["mant:records:view_worksite", "mant:records:view_all"], "/mantencion/equipos")
  } catch {
    redirect("/forbidden")
  }
  if (!can(session, "mant:export")) redirect("/forbidden")
  const [{ id }, query] = await Promise.all([params, searchParams])
  const outcome = await loadEquipmentHistoryReport(session, id, parseReportView(query.vista))
  if (!outcome.ok) {
    if (outcome.reason === "forbidden") redirect("/forbidden")
    notFound()
  }
  return (
    <>
      <style>{HISTORIAL_PRINT_STYLES}</style>
      <HistorialDocument report={outcome.report} logoSrc="/chome_logo.svg" />
    </>
  )
}
