/**
 * Acta imprimible de una ejecución de inspección (función #3).
 *
 * Antes sólo existía el export Excel agregado: en fiscalización se pide el acta
 * de LA inspección, no una planilla de todas.
 *
 * Reusa `ACTA_STYLES` de la acta SST tal cual — son estilos de documento
 * (hoja A4, cabecera, tablas, pie), no del contenido SST. Una segunda copia
 * sería un segundo lugar donde ajustar los márgenes y olvidar uno.
 */
import type { Session } from "next-auth"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { getInspectionRunDetail } from "@/lib/services/prevention-inspections"
import {
  closingActFromDefinition,
  describeClosingSignatureMethod,
  LEGACY_NAME_SIGNATURE_LABEL,
  MISSING_PAPER_SIGNATURE_LABEL,
  fieldKindIsScorable,
  formatSignatureRole,
  FINDING_CRITICALITY_LABELS,
  FINDING_STATUS_LABELS,
  INSPECTION_KIND_LABELS,
  INSPECTION_ORIGIN_LABELS,
  inspectionResultLabel,
  INSPECTION_RUN_STATUS_LABELS,
} from "@/lib/prevention/inspections"
import {
  formatComplianceBasisPoints,
  formatInspectionAnswerValue,
  formatInspectionSubject,
} from "@/lib/prevention/inspection-answer-format"
import type { ChecklistDefinition } from "@/lib/sst/types"
import { formatDate, formatDateTime } from "@/lib/utils"

export { ACTA_STYLES } from "../../../../sst/[id]/print/acta-styles"

export type InspectionActaData = NonNullable<Awaited<ReturnType<typeof loadInspectionActaData>>>

export async function loadInspectionActaData(runId: string, session: Session) {
  const detail = await getInspectionRunDetail(runId, {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  })
  if (!detail) return null

  const definition = detail.definitionSnapshot as unknown as ChecklistDefinition
  return {
    detail,
    definition,
    closingAct: closingActFromDefinition(definition),
    suggestedFilename: `${detail.run.code}.pdf`,
  }
}

/**
 * Las dos cifras de cumplimiento con el mismo nombre que el detalle: «oficial»
 * es la que declara el documento fuente y «normalizado» la métrica transversal
 * de la plataforma. El acta decía «Cumplimiento» a secas, así que quien la
 * cotejaba con la pantalla no sabía cuál de las dos estaba leyendo.
 *
 * Las filas anteriores a las columnas de puntos base solo traen
 * `compliancePercent`; sin el respaldo, el acta de una inspección antigua
 * diría «No calculable» sobre un resultado que sí se firmó.
 */
export function actaComplianceLabels(run: {
  officialComplianceBasisPoints: number | null
  normalizedComplianceBasisPoints: number | null
  compliancePercent: number | null
}) {
  const normalized = run.normalizedComplianceBasisPoints
    ?? (run.compliancePercent === null ? null : run.compliancePercent * 100)
  return {
    official: formatComplianceBasisPoints(run.officialComplianceBasisPoints, "El instrumento no define puntaje"),
    normalized: formatComplianceBasisPoints(normalized, "No calculable"),
  }
}

export function InspectionActaDocument({ data }: { data: InspectionActaData }) {
  const { detail, definition, closingAct } = data
  const run = detail.run
  const answerByItem = new Map(detail.answers.map((answer) => [`${answer.sectionId}::${answer.itemId}`, answer]))
  const compliance = actaComplianceLabels(run)

  // `data-print-ready`: el render a PDF exige esta marca (lib/pdf/print-specs.ts).
  return (
    <div className="sheet" data-print-ready="">
      <header className="doc-header">
        <div>
          <div className="brand-row">
            <div>
              <div className="company-name">{detail.templateName}</div>
              <div className="doc-title">{INSPECTION_KIND_LABELS[detail.templateKind] ?? detail.templateKind}</div>
            </div>
          </div>
          <div className="doc-meta">
            {detail.worksiteName}
            {run.subjectLabel ? ` · ${run.subjectLabel}` : ""}
          </div>
        </div>
        <div className="doc-box">
          <div className="doc-box-title">Inspección</div>
          <div className="doc-box-code">{run.code}</div>
        </div>
      </header>

      <section className="info-grid">
        <FieldRow label="Estado" value={INSPECTION_RUN_STATUS_LABELS[run.status] ?? run.status} />
        <FieldRow label="Origen" value={INSPECTION_ORIGIN_LABELS[run.origin] ?? run.origin} />
        <FieldRow label="Programada" value={run.scheduledFor ? formatDate(run.scheduledFor) : "—"} />
        <FieldRow label="Ejecutada" value={run.executedAt ? formatDateTime(run.executedAt) : "Sin ejecutar"} />
        <FieldRow label="Ejecutó" value={detail.executorName ?? "—"} />
        <FieldRow label="Revisó" value={detail.reviewerName ?? "—"} />
        <FieldRow label="Sujeto" value={formatInspectionSubject(run.subjectType, run.subjectLabel)} />
        <FieldRow label="Resultado oficial" value={compliance.official} />
        <FieldRow label="Resultado normalizado" value={compliance.normalized} />
        {/* INS-17: la ubicación se capturaba en terreno y no salía en el acta,
            que es donde sirve como respaldo de dónde se hizo la inspección. */}
        <FieldRow
          label="Ubicación"
          value={run.locationLatitude && run.locationLongitude
            ? `${run.locationLatitude}, ${run.locationLongitude}`
            : "No capturada"}
        />
      </section>

      {definition.sections?.map((section) => (
        <section key={section.id} className="section-block">
          <h2 className="section-title">{section.title}</h2>
          <table>
            <thead>
              <tr>
                <th style={{ width: "40%" }}>Ítem</th>
                <th style={{ width: "16%" }}>Resultado</th>
                <th>Observación</th>
                {/* INS-17: el acta no decía qué ítems tienen respaldo
                    fotográfico, que es lo primero que se pide al fiscalizar. */}
                <th style={{ width: "12%" }}>Evidencia</th>
              </tr>
            </thead>
            <tbody>
              {section.items.map((item) => {
                const answer = answerByItem.get(`${section.id}::${item.id}`)
                const scorable = fieldKindIsScorable(item.kind)
                return (
                  <tr key={item.id}>
                    <td>{item.label}</td>
                    <td>
                      {/* Un ítem que no puntúa responde con su contenido, no con
                          un juicio de conformidad (B-08), y se imprime como lo
                          lee la pantalla: la etiqueta de la opción elegida y la
                          fecha en formato de la plataforma, no `pqs` ni ISO. */}
                      {!answer ? "—" : scorable
                        ? inspectionResultLabel(item.kind, answer.result)
                        : formatInspectionAnswerValue(item, answer.value)}
                    </td>
                    {/* El comentario sale siempre que exista: en un ítem que no
                        puntúa también es parte de lo que se registró. */}
                    <td>{answer?.comment ?? ""}</td>
                    <td>{answer?.evidence?.length
                      ? `${answer.evidence.length} ${answer.evidence.length === 1 ? "foto" : "fotos"}`
                      : ""}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      ))}

      <section className="section-block">
        <h2 className="section-title">Resumen de cumplimiento</h2>
        <table>
          <thead>
            <tr><th>Cumple</th><th>Regular</th><th>No cumple</th><th>No aplica</th><th>Resultado normalizado</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>{run.conformingCount}</td>
              <td>{run.partialCount}</td>
              <td>{run.nonConformingCount}</td>
              <td>{run.notApplicableCount}</td>
              <td>{compliance.normalized}</td>
            </tr>
          </tbody>
        </table>
      </section>

      {detail.findings.length > 0 && (
        <section className="section-block">
          <h2 className="section-title">Hallazgos</h2>
          <table>
            <thead>
              <tr><th style={{ width: "55%" }}>Hallazgo</th><th>Criticidad</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {detail.findings.map((finding) => (
                <tr key={finding.id}>
                  <td>{finding.description}</td>
                  <td>{FINDING_CRITICALITY_LABELS[finding.criticality] ?? finding.criticality}</td>
                  <td>{FINDING_STATUS_LABELS[finding.status] ?? finding.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {closingAct && (
        <section className="section-block">
          <h2 className="section-title">{closingAct.title}</h2>
          <div className="result-box" style={{ borderColor: "#b8c6bd" }}>
            <div className="result-title">Resultado</div>
            <div className="result-value">
              {closingAct.resultOptions.find((option) => option.value === run.closingResult)?.label
                ?? run.closingResult ?? "—"}
            </div>
            {run.closingRestrictions && <div className="result-detail">{run.closingRestrictions}</div>}
          </div>
          {closingAct.signatureRoles.length > 0 && (
            <table style={{ marginTop: "4mm" }}>
              <thead>
                <tr><th>Rol</th><th>Nombre</th><th>Firma</th></tr>
              </thead>
              <tbody>
                {closingAct.signatureRoles.map((role) => {
                  const signature = run.closingSignatures?.find((item) => item.role === role)
                  // CTL-20: la captura registrada de ese rol (la última vigente); sin ella es un acta anterior.
                  const record = [...detail.closingSignatureRecords].reverse().find((item) => item.role === role)
                  return (
                    <tr key={role}>
                      {/* I-21 creó `formatSignatureRole` justo para esto y el
                          acta —el documento que se entrega en fiscalización—
                          seguía imprimiendo la clave cruda ("jefe_area"). */}
                      <td>{formatSignatureRole(role)}</td>
                      {/* Una firma que el papel no traía se dice, en vez de dejar un hueco que se lee como olvido. */}
                      <td>{signature?.name ?? (closingAct.allowMissingSignatures ? MISSING_PAPER_SIGNATURE_LABEL : "")}</td>
                      {/* Con firma capturada se imprime cómo se firmó (y el trazo si fue en pantalla);
                          sin ella queda la línea en blanco para firmar sobre el papel. */}
                      <td style={{ height: "14mm" }}>
                        {record?.method === "pantalla" && record.imagePath && (
                          // eslint-disable-next-line @next/next/no-img-element -- la firma sale de una ruta con control de acceso
                          <img src={`/api/prevencion/firmas/${record.imagePath.split("/").pop()}`} alt={`Firma de ${record.signerName}`} style={{ height: "12mm", maxWidth: "100%", objectFit: "contain" }} />
                        )}
                        {record && (
                          <div style={{ fontSize: "8pt" }}>
                            {describeClosingSignatureMethod(record)}
                            {record.method !== "no_pudo_firmar" ? ` · ${formatDateTime(record.signedAt)}` : ""}
                          </div>
                        )}
                        {!record && signature && (
                          <div style={{ fontSize: "8pt" }}>{LEGACY_NAME_SIGNATURE_LABEL}</div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </section>
      )}

      <footer className="doc-footer">
        {run.code} · {detail.worksiteName} · Generado el {formatDateTime(new Date().toISOString())}
      </footer>
    </div>
  )
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="field-row">
      <span className="field-label">{label}</span>
      <span className="field-value">{value}</span>
    </div>
  )
}
