import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { computeMapCoverage } from "@/lib/prevention/risk-map"
import { getCompanyProfile } from "@/lib/services/system-settings"
import { loadRiskMapProps } from "@/app/(app)/prevencion/cgrd/mapa/risk-map-data"
import { RiskMapFooter, RiskMapLegend, RiskMarkerGlyph, mapLevelLabel } from "@/app/(app)/prevencion/cgrd/mapa/risk-map-legend"
import { redirectPrintRejection } from "../../../../print-access"
import { PrintButton } from "../../../informacion-riesgos/[id]/print/print-button"
import { MAP_PRINT_STYLES } from "./print-styles"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Mapa de riesgos" }

/**
 * Mapa de riesgos a tamaño de exhibición (A3 horizontal): plano, marcadores,
 * leyenda y pie con la MIPER en que se basa (art. 62 DS 44). Lectura
 * únicamente; mismos permisos y alcance que la pantalla.
 */
export default async function RiskMapPrintPage({ searchParams }: { searchParams: Promise<{ faena?: string }> }) {
  const { faena } = await searchParams
  const from = `/prevencion/cgrd/mapa/imprimir${faena ? `?faena=${encodeURIComponent(faena)}` : ""}`
  let session
  try {
    session = await requirePermission("prevention:risk:view")
  } catch (error) {
    redirectPrintRejection(error, from)
  }
  const access = { userId: session.user.id, scope: resolveWorksiteScope(session), permissions: session.user.permissions ?? [] }
  const [props, company] = await Promise.all([loadRiskMapProps(access, false), getCompanyProfile()])
  const layout = props.layouts.find((item) => item.worksiteId === faena)
  if (!layout) notFound()
  const miper = props.miperByWorksite[layout.worksiteId]
  const entries = props.entriesByWorksite[layout.worksiteId] ?? []
  const coverage = computeMapCoverage(entries, layout.markers)

  return (
    <>
      <style>{MAP_PRINT_STYLES}</style>
      <PrintButton backHref="/prevencion/cgrd/mapa" backLabel="Volver al mapa" />
      <div className="map-sheet" data-print-ready="">
        <header>
          <div className="company">{company.name}</div>
          <h1>Mapa de riesgos · {layout.worksiteName}</h1>
          <div className="company">{layout.title}</div>
        </header>
        <div className="map-plan">
          <div className="map-plan-inner">
            {/* eslint-disable-next-line @next/next/no-img-element -- imagen servida por ruta autenticada */}
            <img src={`/api/prevencion/cgrd/mapa/${layout.imagePath.split("/").pop()}`} alt={layout.title} />
            {layout.markers.map((marker) => (
              <span key={marker.id} className="map-marker" style={{ left: `${marker.xPct}%`, top: `${marker.yPct}%` }} title={`${marker.hazard} · ${mapLevelLabel(marker.riskLevel)}`}>
                <RiskMarkerGlyph level={marker.riskLevel} size={28} />
              </span>
            ))}
          </div>
        </div>
        <div className="map-bottom">
          <div>
            <RiskMapLegend />
            <p style={{ marginTop: "3mm" }}>{coverage.placed} de {coverage.total} riesgos Importantes e Intolerables ubicados.</p>
          </div>
          <RiskMapFooter
            className="text-sm"
            data={{
              worksiteName: layout.worksiteName,
              currentVersion: miper?.versionNumber && miper.approvedAt ? { number: miper.versionNumber, approvedAt: miper.approvedAt } : null,
              layoutVersion: layout.miperVersionNumber && layout.miperVersionApprovedAt ? { number: layout.miperVersionNumber, approvedAt: layout.miperVersionApprovedAt } : null,
              createdAt: layout.createdAt,
              updatedAt: layout.updatedAt,
            }}
          />
        </div>
        <div className="map-signature">
          <div>Elaborado con asistencia técnica del Departamento de Prevención de Riesgos</div>
          <div>Participó el CPHS o el Delegado de Seguridad y Salud en el Trabajo · Fecha:</div>
        </div>
      </div>
    </>
  )
}
