/**
 * RIE-25 / FR-01: los datos de la ficha de la MIPER que el RE-04 importado NO trae
 * y sin los cuales no se puede enviar a revisión (`completeness.ts`). Se calculan
 * en la vista previa de la importación, no al final: así quien importa los ve
 * mientras decide y sabe a dónde ir a completarlos.
 *
 * Puro: lo que sabe la plataforma de la faena (representante, dotación) llega ya
 * resuelto desde el servicio (`buildMiperHeaderPrefill`).
 */
import type { DeadlineDecision, MeasureAnalysis } from "./re04-measures"

export type ImportSiteData = {
  siteRepresentativeName: string | null
  headcount: { total: number; male: number; female: number; other: number; unrecorded: number }
}

export type MissingImportDatum = {
  key: "representante" | "dotacion" | "plazos"
  label: string
  detail: string
  /** Dónde se completa fuera del diálogo, con el texto del enlace (distinto en cada dato: un lector de pantalla los lista juntos). */
  href?: string
  linkLabel?: string
  /** O qué paso del diálogo lo resuelve. */
  step?: "medidas"
}

export const MISSING_REPRESENTATIVE_LABEL = "Representante de la empresa en la faena (Administrador de contrato)"

/** Medidas «por implementar» cuyo plazo no trae fecha: cada una exige un plazo al enviar a revisión. */
export function measuresWithoutDeadline(analysis: MeasureAnalysis, deadlines: Readonly<Record<string, DeadlineDecision | undefined>>, loadableRows?: ReadonlySet<number>): number {
  let count = 0
  for (const measure of analysis.measures) {
    if (loadableRows && !loadableRows.has(measure.rowNumber)) continue
    const decision = deadlines[measure.deadlineKey]
    if (decision?.kind === "pending" && !decision.dueDate) count += 1
  }
  return count
}

export function missingImportData(input: { site: ImportSiteData | null | undefined; withoutDeadline: number }): MissingImportDatum[] {
  const missing: MissingImportDatum[] = []
  const { site } = input
  if (site && !site.siteRepresentativeName) {
    missing.push({
      key: "representante", label: MISSING_REPRESENTATIVE_LABEL, href: "/admin/usuarios", linkLabel: "Asignar el rol en Usuarios",
      detail: "El RE-04 no lo trae y la faena no tiene a nadie con el rol Administrador de contrato. Asígnalo en Administración o escribe su nombre en los antecedentes de la MIPER.",
    })
  }
  if (site && (site.headcount.total === 0 || site.headcount.unrecorded > 0)) {
    missing.push({
      key: "dotacion", label: "Dotación por sexo (hombres, mujeres y otro)", href: "/admin/trabajadores", linkLabel: "Completar en Trabajadores",
      detail: site.headcount.total === 0
        ? "La faena no tiene personas trabajadoras activas registradas, y la ficha pide el total y su distribución."
        : `${site.headcount.unrecorded} ${site.headcount.unrecorded === 1 ? "persona trabajadora sin sexo registrado se cuenta" : "personas trabajadoras sin sexo registrado se cuentan"} en «otro». Complétalo en su ficha para que la dotación sea fiel.`,
    })
  }
  if (input.withoutDeadline > 0) {
    missing.push({
      key: "plazos", label: "Plazos de las medidas por implementar", step: "medidas",
      detail: `${input.withoutDeadline} ${input.withoutDeadline === 1 ? "medida por implementar quedará sin fecha" : "medidas por implementar quedarán sin fecha"}: cada una exige un plazo para enviar a revisión. Decide la fecha de cada valor de PLAZOS en «Revisar medidas».`,
    })
  }
  return missing
}
