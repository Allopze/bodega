/**
 * Las reglas que cruzan campos de una ausencia: las mismas que los CHECK de `hr_absences`, dichas para quien llena el
 * formulario. Van sin zod para que el teléfono revise antes de enviar sin descargarlo; el servidor las aplica dentro
 * de sus esquemas (`schemas.ts`).
 */
import { isHealthAbsence } from "./catalog"
import type { AbsenceType, AbsenceUnit, HalfDayPart, LegalKind } from "./types"

export interface AbsenceFields {
  type: AbsenceType
  legalKind?: LegalKind
  startsOn: string
  endsOn: string
  unit?: AbsenceUnit
  halfDayPart?: HalfDayPart
  startTime?: string
  endTime?: string
  comment?: string
}

export interface FieldIssue { path: string; message: string }

export function absenceIssues(value: AbsenceFields): FieldIssue[] {
  const issues: FieldIssue[] = []
  const issue = (path: string, message: string) => { issues.push({ path, message }) }
  const unit = value.unit ?? "dias"
  const isPermit = value.type === "permiso_con_goce" || value.type === "permiso_sin_goce"
  if (value.endsOn < value.startsOn) issue("endsOn", "El último día no puede ser anterior al primero")
  if (value.legalKind && !isPermit) issue("legalKind", "El motivo sólo va en un permiso")
  // Sin motivo no se sabría si pide certificado ni si la jefatura puede ver de qué es.
  if (!value.legalKind && isPermit) issue("legalKind", "Elige el motivo")
  if (value.comment && isHealthAbsence(value)) issue("comment", "En una ausencia de salud no se guarda el motivo ni el diagnóstico")
  if (unit !== "dias" && value.startsOn !== value.endsOn) issue("endsOn", "Medio día y por horas son de un solo día")
  if (unit === "medio_dia" && !value.halfDayPart) issue("halfDayPart", "Elige mañana o tarde")
  if (unit === "horas") {
    if (!isPermit) issue("unit", "Sólo un permiso puede ser por horas")
    if (!value.startTime || !value.endTime) issue("startTime", "Indica desde y hasta qué hora")
    else if (value.endTime <= value.startTime) issue("endTime", "La hora de término debe ser posterior")
  }
  return issues
}

/** Lo que pide la persona: además, en «Otro motivo» tiene que decir para qué es. */
export function requestIssues(value: AbsenceFields): FieldIssue[] {
  const issues = absenceIssues(value)
  if (value.legalKind === "otro" && !value.comment) issues.push({ path: "comment", message: "Cuenta brevemente para qué es" })
  return issues
}
