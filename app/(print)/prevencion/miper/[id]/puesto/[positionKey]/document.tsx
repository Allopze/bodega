/**
 * Impreso «Información por puesto» de la MIPER (RIE-08): los riesgos que la
 * versión sellada vigente identifica para un puesto, con su nivel y sus medidas.
 * Calca la hoja de «Información de riesgos laborales» (`ACTA_STYLES`: A4, cabecera,
 * tablas, pie). Muestra lo sellado, no el borrador de trabajo.
 */
import { CLASSIFICATION_LABEL } from "@/lib/prevention/miper/methodology"
import { CONTROL_HIERARCHY_LABEL } from "@/lib/prevention/miper/snapshot"
import type { MiperPositionSheet } from "@/lib/services/miper/position-sheet"
import { formatDate } from "@/lib/utils"

export { ACTA_STYLES } from "../../../../../sst/[id]/print/acta-styles"

export function MiperPositionDocument({ sheet, companyName }: { sheet: MiperPositionSheet; companyName: string }) {
  return (
    <div className="sheet" data-print-ready="">
      <header className="doc-header">
        <div>
          <div className="brand-row">
            <div>
              <div className="company-name">{companyName}</div>
              <div className="doc-title">Información por puesto: {sheet.positionName}</div>
            </div>
          </div>
          <div className="doc-meta">{sheet.worksiteName}</div>
        </div>
        <div className="doc-box">
          <div className="doc-box-title">MIPER</div>
          <div className="doc-box-code">{sheet.period ?? "—"} · v{sheet.versionNumber}</div>
        </div>
      </header>

      <section className="section-block">
        <p>
          Estos son los peligros y riesgos identificados para el puesto «{sheet.positionName}» en la matriz de identificación de peligros
          y evaluación de riesgos de la faena, y las medidas con que se controlan. Consulta a tu jefatura por cualquier duda antes de iniciar la tarea.
        </p>
      </section>

      <section className="section-block">
        <table>
          <thead>
            <tr>
              <th style={{ width: "5%" }}>N°</th>
              <th style={{ width: "22%" }}>Peligro</th>
              <th>Riesgo y daño probable</th>
              <th style={{ width: "12%" }}>Nivel</th>
              <th style={{ width: "32%" }}>Medidas de control</th>
            </tr>
          </thead>
          <tbody>
            {sheet.entries.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.rowNumber}</td>
                <td>{entry.hazard ?? "—"}</td>
                <td>{[entry.risk, entry.probableDamage].filter(Boolean).join(" · ") || "—"}</td>
                <td>{entry.classification ? CLASSIFICATION_LABEL[entry.classification] : "—"}</td>
                <td>{entry.controls.length > 0 ? entry.controls.map((control) => `${CONTROL_HIERARCHY_LABEL[control.hierarchy]}: ${control.description}`).join("; ") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="section-block" style={{ breakInside: "avoid" }}>
        <p style={{ fontSize: "8.5pt", color: "var(--color-text-muted)" }}>
          Fuente: MIPER {sheet.period ?? ""} versión {sheet.versionNumber}, aprobada el {formatDate(sheet.approvedAt)} · huella {sheet.sha256.slice(0, 12)}.
          Este impreso no reemplaza la entrega y firma de la información de riesgos laborales de cada persona trabajadora.
        </p>
      </section>
    </div>
  )
}
