/**
 * Impreso de un permiso de trabajo (Tanda 3, CTL-16): lo que se exhibe en el
 * punto de trabajo, ante el mandante o ante quien fiscaliza (skill 7.7: quién
 * autoriza y quién cierra; peligros y controles coherentes con la MIPER y el
 * PTS). Reusa los estilos de documento del acta SST, como el acta de inspección.
 *
 * Es de sólo lectura: el QR lleva a la ficha, que pide sesión y alcance de faena.
 */
import type { Session } from "next-auth"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  ENERGY_SOURCE_LABELS,
  PERMIT_CATEGORY_LABELS,
  PERMIT_CREW_ROLE_LABELS,
  RESIDUAL_RISK_LABELS,
  permitStatusMeta,
  type PermitCategory,
} from "@/lib/prevention/permits"
import { getPermitPrintData } from "@/lib/services/prevention-permits"
import { ADMIN_ORGANIZATION_LABEL } from "@/lib/services/system-settings"
import { formatDateTime } from "@/lib/utils"

export { ACTA_STYLES } from "../../../../sst/[id]/print/acta-styles"

export type PermitPrintData = NonNullable<Awaited<ReturnType<typeof loadPermitPrintData>>>

export async function loadPermitPrintData(permitId: string, session: Session) {
  return getPermitPrintData(permitId, {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  })
}

export function PermitPrintDocument({ data, qrSvg, fichaUrl }: {
  data: PermitPrintData
  /** SVG del QR a la ficha; `null` si el servidor no tiene dirección pública configurada. */
  qrSvg: string | null
  fichaUrl: string
}) {
  const { permit, links, competence, liftingPlan, company } = data
  const status = permitStatusMeta(permit)
  const competenceByWorker = new Map(competence.rows.map((row) => [row.workerId, row]))
  const category = PERMIT_CATEGORY_LABELS[data.typeCategory as PermitCategory] ?? data.typeCategory

  // `data-print-ready`: la marca que exige el render a PDF (lib/pdf/print-specs.ts).
  return (
    <div className="sheet" data-print-ready="">
      <header className="doc-header">
        <div>
          <div className="brand-row">
            <div>
              <div className="company-name">{company.name}</div>
              <div className="doc-title">Permiso de trabajo · {data.typeName}</div>
            </div>
          </div>
          <div className="doc-meta">
            {company.rut ? `RUT ${company.rut} · ` : ""}{data.worksiteName} · {permit.location}
            {data.adminOrganization ? ` · Organismo administrador: ${ADMIN_ORGANIZATION_LABEL[data.adminOrganization]}` : ""}
          </div>
        </div>
        <div className="doc-box">
          <div className="doc-box-title">Permiso</div>
          <div className="doc-box-code">{permit.code}</div>
        </div>
      </header>

      <section className="info-grid">
        <FieldRow label="Estado" value={status.label} />
        <FieldRow label="Tipo" value={`${data.typeName} (${data.typeCode}) · ${category}`} />
        <FieldRow label="Faena" value={data.worksiteName} />
        <FieldRow label="Lugar" value={permit.location} />
        <FieldRow label="Vigencia" value={`${formatDateTime(permit.plannedStartAt)} a ${formatDateTime(permit.extendedUntilAt ?? permit.plannedEndAt)}${permit.extendedUntilAt ? " (extendido)" : ""}`} />
        <FieldRow label="Supervisor" value={data.supervisorName} />
        <FieldRow label="Solicitó" value={data.requesterName} />
        <FieldRow label="Autorizó" value={data.approverName ? `${data.approverName}${permit.approvedAt ? ` · ${formatDateTime(permit.approvedAt)}` : ""}` : "Sin autorizar"} />
        <FieldRow label="Habilitó" value={data.activatorName ? `${data.activatorName}${permit.activatedAt ? ` · ${formatDateTime(permit.activatedAt)}` : ""}` : "Sin habilitar"} />
        {permit.closedAt && <FieldRow label="Cerró" value={`${data.closerName ?? "—"} · ${formatDateTime(permit.closedAt)}`} />}
      </section>

      <section className="section-block">
        <h2 className="section-title">Tarea</h2>
        <p>{permit.taskDescription}</p>
      </section>

      <section className="section-block">
        <h2 className="section-title">Peligros de la MIPER y procedimiento</h2>
        {links.risks.length === 0 ? (
          <p>Sin peligros de la MIPER vinculados.</p>
        ) : (
          <table>
            <thead><tr><th>Peligro de la MIPER</th><th style={{ width: "22%" }}>Nivel</th></tr></thead>
            <tbody>
              {links.risks.map((risk) => (
                <tr key={risk.id}>
                  <td>{risk.hazard}{risk.isPrimary ? " (principal)" : ""}</td>
                  <td>{risk.levelLabel ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p style={{ marginTop: "2mm" }}>
          Procedimiento de trabajo seguro: {links.pts ? `${links.pts.internalCode ? `${links.pts.internalCode} · ` : ""}${links.pts.title}` : "no referenciado"}
        </p>
      </section>

      {data.jsaSteps.length > 0 && (
        <section className="section-block">
          <h2 className="section-title">AST / JSA</h2>
          <table>
            <thead><tr><th style={{ width: "5%" }}>N°</th><th>Paso</th><th>Peligros</th><th>Controles</th><th style={{ width: "12%" }}>Riesgo residual</th></tr></thead>
            <tbody>
              {data.jsaSteps.map((step) => (
                <tr key={step.stepOrder}>
                  <td>{step.stepOrder}</td>
                  <td>{step.stepDescription}</td>
                  <td>{(step.hazards as string[]).join("; ")}</td>
                  <td>{(step.controls as string[]).join("; ")}</td>
                  <td>{RESIDUAL_RISK_LABELS[step.residualRisk] ?? step.residualRisk}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="section-block">
        <h2 className="section-title">Controles</h2>
        {data.controls.length === 0 ? <p>Sin controles declarados.</p> : (
          <table>
            <thead><tr><th>Control</th><th style={{ width: "14%" }}>Obligatorio</th><th style={{ width: "30%" }}>Estado</th></tr></thead>
            <tbody>
              {data.controls.map((control) => (
                <tr key={control.id}>
                  <td>{control.description}</td>
                  <td>{control.isMandatory ? "Sí" : "No"}</td>
                  <td>{control.verified ? "Verificado" : control.notApplicableReason ? `No aplica: ${control.notApplicableReason}` : "Pendiente"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {data.isolations.length > 0 && (
        <section className="section-block">
          <h2 className="section-title">Aislamiento de energías (LOTO)</h2>
          <table>
            <thead><tr><th>Equipo</th><th>Candado</th><th>Energía</th><th>Estado</th></tr></thead>
            <tbody>
              {data.isolations.map((item) => (
                <tr key={item.id}>
                  <td>{item.equipmentTag}<br />{item.isolationMethod}</td>
                  <td>{item.lockTagId}</td>
                  <td>{ENERGY_SOURCE_LABELS[item.energySource] ?? item.energySource}</td>
                  <td>{item.removedAt
                    ? `Retirado ${formatDateTime(item.removedAt)}`
                    : item.appliedAt
                      ? (item.verifiedZeroEnergy ? "Aplicado, energía cero verificada" : "Aplicado sin verificar energía cero")
                      : "Sin aplicar"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {data.measurements.length > 0 && (
        <section className="section-block">
          <h2 className="section-title">Mediciones</h2>
          <table>
            <thead><tr><th>Parámetro</th><th>Equipo</th><th>Valor</th><th>Rango aceptable</th><th>Resultado</th><th>Tomada</th></tr></thead>
            <tbody>
              {data.measurements.map((item) => (
                <tr key={item.id}>
                  <td>{item.parameter}</td>
                  <td>{item.equipmentTag}</td>
                  <td>{item.value} {item.unit}</td>
                  <td>{item.acceptableMin ?? "—"} a {item.acceptableMax ?? "—"}</td>
                  <td>{item.withinRange ? "En rango" : "Fuera de rango"}</td>
                  <td>{formatDateTime(item.takenAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {liftingPlan && (
        <section className="section-block">
          <h2 className="section-title">Plan de izaje</h2>
          <table>
            <tbody>
              <tr><th style={{ width: "30%" }}>Equipo de izaje</th><td>{liftingPlan.craneDescription}{liftingPlan.craneIdentifier ? ` (${liftingPlan.craneIdentifier})` : ""}</td></tr>
              <tr><th>Carga y accesorios</th><td>{liftingPlan.loadWeightKg} kg de carga{liftingPlan.riggingWeightKg != null ? ` + ${liftingPlan.riggingWeightKg} kg de accesorios` : ""}</td></tr>
              <tr><th>Radio y capacidad de tabla</th><td>{liftingPlan.radiusM} m{liftingPlan.chartCapacityKg ? ` · ${liftingPlan.chartCapacityKg} kg` : ""}</td></tr>
              <tr><th>Viento máximo</th><td>{liftingPlan.maxWindKmh != null ? `${liftingPlan.maxWindKmh} km/h${liftingPlan.hasAnemometer ? " (con anemómetro)" : " (sin anemómetro)"}` : "—"}</td></tr>
              <tr><th>Líneas eléctricas</th><td>{liftingPlan.powerLinesNearby ? `Sí, a ${liftingPlan.powerLineClearanceM ?? "—"} m` : "No hay cerca"}</td></tr>
            </tbody>
          </table>
        </section>
      )}

      <section className="section-block">
        <h2 className="section-title">Cuadrilla y acuses</h2>
        {data.crew.length === 0 ? <p>Sin cuadrilla asignada.</p> : (
          <table>
            <thead><tr><th>Persona</th><th style={{ width: "16%" }}>Rol</th><th>Competencia</th><th style={{ width: "22%" }}>Acuse del AST</th></tr></thead>
            <tbody>
              {data.crew.map((member) => {
                const row = competenceByWorker.get(member.workerId)
                return (
                  <tr key={member.id}>
                    <td>{member.workerLastName}, {member.workerFirstName}</td>
                    <td>{PERMIT_CREW_ROLE_LABELS[member.role] ?? member.role}</td>
                    <td>{row ? [row.art16.label, row.license?.label].filter(Boolean).join(" · ") : "—"}</td>
                    <td>{member.acknowledgedAt ? formatDateTime(member.acknowledgedAt) : "Pendiente"}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      {(permit.suspensionReason || permit.closureSummary || permit.rejectionReason || permit.cancellationReason) && (
        <section className="section-block">
          <h2 className="section-title">Detención y cierre</h2>
          {permit.suspensionReason && <p>Motivo de la suspensión: {permit.suspensionReason}</p>}
          {permit.closureSummary && <p>Resumen de cierre: {permit.closureSummary}</p>}
          {permit.rejectionReason && <p>Motivo del rechazo: {permit.rejectionReason}</p>}
          {permit.cancellationReason && <p>Motivo de la cancelación: {permit.cancellationReason}</p>}
        </section>
      )}

      <section className="section-block" style={{ display: "flex", gap: "6mm", alignItems: "center" }}>
        {qrSvg && (
          // El SVG lo genera el servidor con la librería `qrcode` a partir de una URL propia.
          <div style={{ width: "28mm", height: "28mm" }} role="img" aria-label="Código QR a la ficha del permiso" dangerouslySetInnerHTML={{ __html: qrSvg }} />
        )}
        <p>Ficha del permiso en solo lectura (requiere sesión): {fichaUrl}</p>
      </section>

      <footer className="doc-footer">
        {permit.code} · {data.worksiteName} · Generado el {formatDateTime(new Date().toISOString())}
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
