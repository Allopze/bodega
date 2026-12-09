/**
 * Registro impreso de la información de riesgos laborales (art. 15 DS 44).
 *
 * Reusa `ACTA_STYLES` (hoja A4, cabecera, tablas, pie). Muestra lo que quedó
 * congelado al informar —no lo que dice hoy la MIPER—, la marca roja si se
 * entregó después del inicio de labores y las firmas: la imagen capturada, el
 * respaldo en papel, o el espacio en blanco para firmar a mano si falta.
 */
import {
  LATE_DELIVERY_LABEL,
  RISK_INFO_BLOCKS,
  RISK_INFO_MEDIUM_LABELS,
  RISK_INFO_REASON_LABELS,
  RISK_INFO_STATUS_LABELS,
  WORK_START_SOURCE_LABELS,
  type RiskInfoMedium,
  type RiskInfoReason,
  type RiskInfoStatus,
  type WorkStartSource,
} from "@/lib/prevention/risk-information"
import { SIGNATURE_PRESENCE_NOTICE, SIGNATURE_ROLE_LABELS } from "@/lib/prevention/signatures"
import type { RiskInformationDetail } from "@/lib/services/prevention-risk-information"
import { formatDate, formatDateTime } from "@/lib/utils"

export { ACTA_STYLES } from "../../../../sst/[id]/print/acta-styles"

const RISK_LEVEL_LABELS: Record<string, string> = { tolerable: "Tolerable", moderate: "Moderado", important: "Importante", intolerable: "Intolerable" }
const SIGNATURE_IMAGE_BASE = "/api/prevencion/firmas/"

function FieldRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="field-row">
      <div className="field-label">{label}</div>
      <div className="field-value">{value}</div>
    </div>
  )
}

function SignatureBox({ role, signature }: { role: "trabajador" | "informante"; signature: RiskInformationDetail["signatures"][number] | undefined }) {
  const label = SIGNATURE_ROLE_LABELS[role]
  const effective = signature && (signature.method === "pantalla" || signature.method === "papel")
  return (
    <div style={{ border: "1px solid var(--color-border)", borderRadius: 4, padding: "3mm", minHeight: "30mm", breakInside: "avoid" }}>
      {signature?.method === "pantalla" && signature.imagePath && (
        // eslint-disable-next-line @next/next/no-img-element -- la firma sale de una ruta con control de acceso
        <img src={`${SIGNATURE_IMAGE_BASE}${signature.imagePath.split("/").pop()}`} alt={`Firma de ${signature.signerName}`} style={{ height: "18mm", maxWidth: "100%", objectFit: "contain" }} />
      )}
      {signature?.method === "papel" && <p style={{ fontSize: "9pt" }}>Firmó en el impreso en papel; el escaneo está guardado como respaldo.</p>}
      {signature?.method === "no_pudo_firmar" && (
        <p style={{ fontSize: "9pt", color: "var(--color-danger-ink)", fontWeight: 600 }}>Firma pendiente: {signature.unableReason}</p>
      )}
      {!signature && <div style={{ height: "18mm" }} />}
      <div style={{ borderTop: "1px solid var(--color-text)", marginTop: "2mm", paddingTop: "1mm", fontSize: "9pt" }}>
        <strong>{label}</strong>{signature ? `: ${signature.signerName}` : ""}
        {effective ? ` · ${formatDateTime(signature.signedAt)}` : ""}
      </div>
    </div>
  )
}

export function RiskInformationDocument({ record, companyName }: { record: RiskInformationDetail; companyName: string }) {
  const content = record.content
  const late = record.timing === "despues_inicio"
  const signatureOf = (role: string) => record.signatures.find((s) => s.role === role)
  const unsigned = record.status === "firma_pendiente" || record.status === "pendiente"

  return (
    <div className="sheet" data-print-ready="">
      <header className="doc-header">
        <div>
          <div className="brand-row">
            <div>
              <div className="company-name">{companyName}</div>
              <div className="doc-title">Información de riesgos laborales (art. 15 DS 44)</div>
            </div>
          </div>
          <div className="doc-meta">{record.worksiteName}</div>
        </div>
        <div className="doc-box">
          <div className="doc-box-title">Estado</div>
          <div className="doc-box-code">{RISK_INFO_STATUS_LABELS[record.status as RiskInfoStatus] ?? record.status}</div>
        </div>
      </header>

      {late && (
        <div style={{ border: "1.5px solid var(--color-danger-ink)", color: "var(--color-danger-ink)", padding: "2mm 3mm", fontWeight: 700 }} role="alert">
          {LATE_DELIVERY_LABEL}
          {record.workStartedOn ? `: la persona inició labores el ${formatDate(record.workStartedOn)} y se informó el ${record.informedAt ? formatDate(record.informedAt) : "—"}.` : "."}
        </div>
      )}

      <section className="info-grid">
        <FieldRow label="Persona trabajadora" value={`${record.workerName} · RUT ${record.workerRut}`} />
        <FieldRow label="Cargo" value={content?.lugar.positionName ?? "—"} />
        <FieldRow label="Motivo" value={RISK_INFO_REASON_LABELS[record.reason as RiskInfoReason] ?? record.reason} />
        <FieldRow label="Medio" value={record.medium ? RISK_INFO_MEDIUM_LABELS[record.medium as RiskInfoMedium] ?? record.medium : "—"} />
        <FieldRow label="Informó" value={record.informerName ? `${record.informerName}${record.informerRole ? ` (${record.informerRole})` : ""}` : "—"} />
        <FieldRow label="Fecha y hora" value={record.informedAt ? formatDateTime(record.informedAt) : "Sin informar"} />
        <FieldRow
          label="Inicio de labores"
          value={record.workStartedOn
            ? `${formatDate(record.workStartedOn)}${record.workStartedSource ? ` (${WORK_START_SOURCE_LABELS[record.workStartedSource as WorkStartSource] ?? record.workStartedSource})` : ""}`
            : "No registrado"}
        />
        <FieldRow label="MIPER usada" value={content?.riesgos.matrixVersion ? `Versión ${content.riesgos.matrixVersion}${record.matrixHashSha256 ? ` · huella ${record.matrixHashSha256.slice(0, 12)}` : ""}` : "La faena no tenía MIPER vigente"} />
      </section>

      {content ? (
        <>
          <section className="section-block">
            <h2 className="section-title">N°1 · {RISK_INFO_BLOCKS[0].title}{content.checks.lugar ? " (informado)" : ""}</h2>
            <p>{content.lugar.worksiteName}{content.lugar.address ? `, ${content.lugar.address}` : ""}</p>
          </section>

          <section className="section-block">
            <h2 className="section-title">N°2 · {RISK_INFO_BLOCKS[1].title}{content.checks.riesgos ? " (informado)" : ""}</h2>
            {!content.riesgos.linked && <p>Este cargo no tiene puesto en la MIPER vigente: se informó el contenido general de la faena.</p>}
            {content.riesgos.items.length > 0 && (
              <table>
                <thead><tr><th style={{ width: "26%" }}>Peligro</th><th>Riesgo y daño probable</th><th style={{ width: "14%" }}>Nivel</th><th style={{ width: "30%" }}>Medidas de control</th></tr></thead>
                <tbody>
                  {content.riesgos.items.map((item, index) => (
                    <tr key={`${item.hazard}-${index}`}>
                      <td>{item.hazard}</td>
                      <td>{item.risk}{item.probableDamage ? ` · ${item.probableDamage}` : ""}</td>
                      <td>{item.level ? RISK_LEVEL_LABELS[item.level] ?? item.level : "—"}</td>
                      <td>{item.controls.join("; ") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p>{content.riesgos.emergencyPlan ? `Plan de emergencia de la faena: ${content.riesgos.emergencyPlan.title} (versión ${content.riesgos.emergencyPlan.version}).` : "La faena no tenía un plan de emergencia aprobado."}</p>
          </section>

          <section className="section-block">
            <h2 className="section-title">N°3 · {RISK_INFO_BLOCKS[2].title}{content.checks.pts ? " (entregados)" : ""}</h2>
            {content.pts.length > 0 ? <ul>{content.pts.map((doc) => <li key={doc.documentId}>{doc.internalCode ? `${doc.internalCode} · ` : ""}{doc.title}</li>)}</ul> : <p>No había procedimientos de trabajo seguro vigentes en la biblioteca de la faena.</p>}
          </section>

          <section className="section-block">
            <h2 className="section-title">N°4 · {RISK_INFO_BLOCKS[3].title}{content.checks.sustancias ? " (entregadas)" : ""}</h2>
            <p>{content.sustancias.notes || "—"}</p>
          </section>
        </>
      ) : (
        <section className="section-block"><p>Este registro todavía no se informa: no tiene contenido.</p></section>
      )}

      <section className="section-block" style={{ breakInside: "avoid" }}>
        <h2 className="section-title">Firmas</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6mm" }}>
          <SignatureBox role="trabajador" signature={signatureOf("trabajador")} />
          <SignatureBox role="informante" signature={signatureOf("informante")} />
        </div>
        {unsigned && <p style={{ marginTop: "3mm", fontSize: "9pt" }}>Si firman en este impreso, sube el escaneo a la plataforma como respaldo.</p>}
        <p style={{ marginTop: "3mm", fontSize: "8.5pt", color: "var(--color-text-muted)" }}>{SIGNATURE_PRESENCE_NOTICE}</p>
      </section>

      {record.status === "anulado" && (
        <div style={{ border: "1.5px solid var(--color-danger-ink)", color: "var(--color-danger-ink)", padding: "2mm 3mm", fontWeight: 700 }}>
          Registro anulado{record.voidReason ? `: ${record.voidReason}` : ""}.
        </div>
      )}
    </div>
  )
}
