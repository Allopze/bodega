/**
 * Acta impresa de una sesión del comité paritario (arts. 39 y 42 DS 44): comité,
 * fecha, tipo, asistentes, temas, acuerdos con responsable y plazo, y firmas.
 * Reusa `ACTA_STYLES` (hoja A4, cabecera, tablas, pie). Las firmas de presidencia
 * y secretaría quedan en blanco para firmar a mano; el acuse de la gerencia sale
 * de la firma guardada, si la hay.
 */
import {
  COMMITTEE_MEETING_STATUS_LABELS,
  MEETING_TYPE_LABELS,
  MEMBER_ROLE_LABELS,
  REPRESENTATION_LABELS,
  SEAT_LABELS,
  isNegligenceAgreement,
} from "@/lib/prevention/cphs"
import { EXTRAORDINARY_MEETING_REASON_LABEL, type ExtraordinaryMeetingReason } from "@/lib/prevention/cphs-deliveries"
import { SIGNATURE_ROLE_LABELS } from "@/lib/prevention/signatures"
import type { getCommitteeMinutesDocument } from "@/lib/services/prevention-cphs"
import { formatDate, formatDateTime } from "@/lib/utils"

export { ACTA_STYLES } from "../../../../../sst/[id]/print/acta-styles"

export type MinutesDocumentData = NonNullable<Awaited<ReturnType<typeof getCommitteeMinutesDocument>>>

const SIGNATURE_IMAGE_BASE = "/api/prevencion/firmas/"

function FieldRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="field-row">
      <div className="field-label">{label}</div>
      <div className="field-value">{value}</div>
    </div>
  )
}

function BlankSignature({ label }: { label: string }) {
  return (
    <div style={{ border: "1px solid var(--color-border)", borderRadius: 4, padding: "3mm", minHeight: "30mm", breakInside: "avoid" }}>
      <div style={{ height: "18mm" }} />
      <div style={{ borderTop: "1px solid var(--color-text)", marginTop: "2mm", paddingTop: "1mm", fontSize: "9pt" }}><strong>{label}</strong></div>
    </div>
  )
}

function BlankLines({ count }: { count: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: count }, (_, index) => <div key={index} style={{ borderBottom: "1px solid var(--color-border)", height: "8mm" }} />)}
    </div>
  )
}

export function CommitteeMinutesDocument({ data, companyName }: { data: MinutesDocumentData; companyName: string }) {
  const { meeting, committee, attendance, agreements, signatures } = data
  const members = attendance.filter((row) => !row.isGuest)
  const guests = attendance.filter((row) => row.isGuest)
  const reception = signatures.find((signature) => signature.role === "receptor" && signature.method !== "no_pudo_firmar")
  const reason = meeting.extraordinaryReason as ExtraordinaryMeetingReason | null
  // Sesión convocada: formulario en blanco para llenar y firmar a mano en la reunión (D44 opción A).
  const blank = meeting.status === "scheduled"

  return (
    <div className="sheet" data-print-ready="">
      <header className="doc-header">
        <div>
          <div className="brand-row">
            <div>
              <div className="company-name">{companyName}</div>
              <div className="doc-title">Acta del Comité Paritario de Higiene y Seguridad</div>
            </div>
          </div>
          <div className="doc-meta">{committee.name} · {data.worksiteName}</div>
        </div>
        <div className="doc-box">
          <div className="doc-box-title">Acta</div>
          <div className="doc-box-code">{meeting.code}</div>
        </div>
      </header>

      <section className="info-grid">
        <FieldRow label="Tipo de sesión" value={`${MEETING_TYPE_LABELS[meeting.meetingType] ?? meeting.meetingType}${reason ? ` · ${EXTRAORDINARY_MEETING_REASON_LABEL[reason] ?? reason}` : ""}`} />
        <FieldRow label="Convocada para" value={formatDateTime(meeting.scheduledFor)} />
        <FieldRow label="Realizada" value={meeting.heldAt ? formatDateTime(meeting.heldAt) : "Aún no realizada"} />
        <FieldRow label="Estado" value={COMMITTEE_MEETING_STATUS_LABELS[meeting.status] ?? meeting.status} />
        <FieldRow label="Quórum" value={meeting.status === "closed" ? (meeting.quorumReached ? "Alcanzado" : "No alcanzado") : blank ? "☐ Alcanzado   ☐ No alcanzado" : "—"} />
      </section>

      <section className="section-block">
        <h2 className="section-title">Temas de la sesión</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>{meeting.agenda}</p>
      </section>

      <section className="section-block">
        <h2 className="section-title">Asistentes</h2>
        <table>
          <thead><tr><th>Integrante</th><th style={{ width: "28%" }}>Representación</th><th style={{ width: "14%" }}>Asiento</th><th style={{ width: "26%" }}>Asistencia</th></tr></thead>
          <tbody>
            {members.map((row) => (
              <tr key={`${row.name}-${row.seat}`}>
                <td>{row.name}{row.role && row.role !== "integrante" ? ` (${MEMBER_ROLE_LABELS[row.role] ?? row.role})` : ""}</td>
                <td>{row.representation ? REPRESENTATION_LABELS[row.representation] ?? row.representation : "—"}</td>
                <td>{row.seat ? SEAT_LABELS[row.seat] ?? row.seat : "—"}</td>
                <td>{blank ? "☐ Presente   ☐ Ausente" : row.attended ? "Presente" : row.excuseReason ? `Ausente: ${row.excuseReason}` : "Ausente"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {guests.length > 0 && <p>Invitados: {guests.map((guest) => guest.name).join("; ")}.</p>}
      </section>

      {(meeting.minutes || blank) && (
        <section className="section-block">
          <h2 className="section-title">Desarrollo de la sesión</h2>
          {blank ? <BlankLines count={8} /> : <p style={{ whiteSpace: "pre-wrap" }}>{meeting.minutes}</p>}
        </section>
      )}

      <section className="section-block">
        <h2 className="section-title">Acuerdos</h2>
        {blank ? (
          <table>
            <thead><tr><th style={{ width: "5%" }}>N°</th><th>Acuerdo</th><th style={{ width: "20%" }}>Responsable</th><th style={{ width: "14%" }}>Plazo</th></tr></thead>
            <tbody>
              {[1, 2, 3, 4].map((n) => <tr key={n} style={{ height: "12mm" }}><td>{n}</td><td /><td /><td /></tr>)}
            </tbody>
          </table>
        ) : agreements.length === 0 ? <p>La sesión no registra acuerdos.</p> : (
          <table>
            <thead><tr><th style={{ width: "5%" }}>N°</th><th>Acuerdo</th><th style={{ width: "20%" }}>Responsable</th><th style={{ width: "14%" }}>Plazo</th></tr></thead>
            <tbody>
              {agreements.map((agreement, index) => (
                <tr key={agreement.id}>
                  <td>{index + 1}</td>
                  <td>{agreement.description}</td>
                  <td>{isNegligenceAgreement(agreement.description) ? "Decisión del comité" : agreement.responsibleName ?? "Sin asignar"}</td>
                  <td>{agreement.targetDate ? formatDate(agreement.targetDate) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="section-block" style={{ breakInside: "avoid" }}>
        <h2 className="section-title">Firmas</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "4mm" }}>
          <BlankSignature label="Presidente del comité" />
          <BlankSignature label="Secretario del comité" />
          {reception ? (
            <div style={{ border: "1px solid var(--color-border)", borderRadius: 4, padding: "3mm", minHeight: "30mm", breakInside: "avoid" }}>
              {reception.method === "pantalla" && reception.imagePath && (
                // eslint-disable-next-line @next/next/no-img-element -- la firma sale de una ruta con control de acceso
                <img src={`${SIGNATURE_IMAGE_BASE}${reception.imagePath.split("/").pop()}`} alt={`Firma de ${reception.signerName}`} style={{ height: "18mm", maxWidth: "100%", objectFit: "contain" }} />
              )}
              {reception.method === "papel" && <p style={{ fontSize: "9pt" }}>Acuse firmado en el impreso en papel; el escaneo está guardado como respaldo.</p>}
              <div style={{ borderTop: "1px solid var(--color-text)", marginTop: "2mm", paddingTop: "1mm", fontSize: "9pt" }}>
                <strong>Recibe en la gerencia ({SIGNATURE_ROLE_LABELS.receptor.toLowerCase()})</strong>: {reception.signerName} · {formatDateTime(reception.signedAt)}
              </div>
            </div>
          ) : (
            <BlankSignature label="Recibe en la gerencia" />
          )}
        </div>
      </section>
    </div>
  )
}
