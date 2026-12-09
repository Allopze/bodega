/**
 * Ficha preventiva de la persona (plan Prevención normativa, PER-11 y PER-12):
 * reglas puras de la tira de 5 estados. Sin base de datos ni React: la usan la
 * tarjeta de la ficha y la exportación de la carpeta, y deben contestar lo mismo.
 *
 * Cada estado sale del registro que ya existe, no de uno nuevo:
 *  - información de riesgos (art. 15 DS 44): `prevention_risk_info_records`;
 *  - curso de prevención (art. 16, 8 h) y capacitación de EPP (art. 13, 1 h):
 *    sesiones de capacitación a las que asistió la persona;
 *  - EPP al día: brecha de cobertura contra las entregas de Bodega;
 *  - habilitación: licencia de conducir, que se mantiene en Flota.
 * Un estado que quien mira no tiene permiso para ver se rotula «Sin acceso»,
 * no «al día».
 */
import { COURSE_STATUS_META, EPP_TRAINING_LABELS, type Art16Evaluation, type EppTrainingStatus } from "@/lib/prevention/courses"
import { RISK_INFO_STATUS_LABELS, type RiskInfoStatus } from "@/lib/prevention/risk-information"
import { DRIVER_STATUS_LABEL, type DriverStatus } from "@/lib/validation/driver-licenses"

export type StripTone = "success" | "warning" | "danger" | "neutral"

export type StripKey = "risk_information" | "art16" | "epp_training" | "epp_delivery" | "habilitation"

export interface StripItem {
  key: StripKey
  label: string
  tone: StripTone
  /** Estado en pocas palabras: «Al día», «Sin registro», «2 brechas». */
  statusLabel: string
  /** Una línea con la fecha o lo que falta. `null` si no hay más que decir. */
  detail: string | null
  /** Ancla de esta página o ruta del registro. `null` si no hay dónde ir. */
  href: string | null
  /** Texto del enlace. */
  linkLabel: string | null
}

export const NO_ACCESS: Pick<StripItem, "tone" | "statusLabel" | "detail"> = {
  tone: "neutral",
  statusLabel: "Sin acceso",
  detail: "Tu perfil no ve este registro.",
}

export interface StripInput {
  /** `null` = sin permiso. Registros no anulados, el más nuevo primero. */
  riskInformation: Array<{ status: string; informedAt: string | null }> | null
  art16: Art16Evaluation | null
  eppTraining: { status: EppTrainingStatus; lastOn: string | null; refreshDueOn: string | null } | null
  /** `null` = sin permiso. */
  eppGaps: { total: number; requireRegularizing: number } | null
  /** `null` = sin permiso para ver licencias. */
  license: { requiresLicense: boolean; hasLicense: boolean; status: DriverStatus; expiresOn: string | null } | null
  /** Fecha para mostrar: ya formateada por quien arma la tarjeta. */
  formatDate: (value: string) => string
}

const ART16_TONE: Record<string, StripTone> = { success: "success", warning: "warning", danger: "danger", info: "warning", neutral: "danger" }

export function buildPreventiveStrip(input: StripInput): StripItem[] {
  const { formatDate } = input

  const risk: StripItem = (() => {
    const base = { key: "risk_information" as const, label: "Información de riesgos (art. 15)", href: "#informacion-riesgos", linkLabel: "Ver registros" }
    if (!input.riskInformation) return { ...base, ...NO_ACCESS, href: null, linkLabel: null }
    const latest = input.riskInformation.find((record) => record.status !== "anulado")
    if (!latest) return { ...base, tone: "danger", statusLabel: "Sin registro", detail: "No consta que se le haya informado de los riesgos de su puesto." }
    const label = RISK_INFO_STATUS_LABELS[latest.status as RiskInfoStatus] ?? latest.status
    if (latest.status === "firmado") {
      return { ...base, tone: "success", statusLabel: "Al día", detail: latest.informedAt ? `Informada el ${formatDate(latest.informedAt)}.` : label }
    }
    return { ...base, tone: latest.status === "firma_pendiente" ? "warning" : "danger", statusLabel: label, detail: latest.informedAt ? `Informada el ${formatDate(latest.informedAt)}, falta cerrar el registro.` : "Falta informar y registrar." }
  })()

  const art16: StripItem = (() => {
    const base = { key: "art16" as const, label: "Curso de prevención (art. 16, 8 h)", href: "#capacitacion", linkLabel: "Ver sesiones" }
    if (!input.art16) return { ...base, ...NO_ACCESS, href: null, linkLabel: null }
    const meta = COURSE_STATUS_META[input.art16.status]
    const detail = input.art16.expiresOn
      ? `${input.art16.status === "vencido" ? "Venció" : "Vale hasta"} el ${formatDate(input.art16.expiresOn)}.`
      : null
    return { ...base, tone: ART16_TONE[meta.variant] ?? "neutral", statusLabel: meta.label, detail }
  })()

  const eppTraining: StripItem = (() => {
    const base = { key: "epp_training" as const, label: "Capacitación de EPP (art. 13)", href: "#capacitacion", linkLabel: "Ver sesiones" }
    if (!input.eppTraining) return { ...base, ...NO_ACCESS, href: null, linkLabel: null }
    const { status, lastOn, refreshDueOn } = input.eppTraining
    return {
      ...base,
      tone: status === "vigente" ? "success" : status === "refuerzo_pendiente" ? "warning" : "danger",
      statusLabel: EPP_TRAINING_LABELS[status],
      detail: lastOn ? `Última el ${formatDate(lastOn)}${refreshDueOn ? `; refuerzo anual el ${formatDate(refreshDueOn)}` : ""}.` : "Sin una sesión de EPP de al menos 1 hora a la que haya asistido.",
    }
  })()

  const eppDelivery: StripItem = (() => {
    const base = { key: "epp_delivery" as const, label: "EPP al día", href: "#epp", linkLabel: "Ver entregas y brechas" }
    if (!input.eppGaps) return { ...base, ...NO_ACCESS, href: null, linkLabel: null }
    if (input.eppGaps.total === 0) return { ...base, tone: "success", statusLabel: "Al día", detail: "Sin brechas contra los requisitos que le aplican." }
    return {
      ...base,
      tone: input.eppGaps.requireRegularizing > 0 ? "danger" : "warning",
      statusLabel: input.eppGaps.total === 1 ? "1 brecha" : `${input.eppGaps.total} brechas`,
      detail: input.eppGaps.requireRegularizing > 0 ? `${input.eppGaps.requireRegularizing} exigen regularizar.` : "Son advertencias.",
    }
  })()

  const habilitation: StripItem = (() => {
    const base = { key: "habilitation" as const, label: "Habilitación", href: "#habilitacion", linkLabel: "Ver carpeta" }
    if (!input.license) return { ...base, ...NO_ACCESS, href: "#habilitacion" }
    const { requiresLicense, hasLicense, status, expiresOn } = input.license
    if (!requiresLicense && !hasLicense) return { ...base, tone: "success", statusLabel: "Sin licencia exigida", detail: "Su cargo no exige licencia de conducir." }
    const tone: StripTone = status === "vigente" ? "success" : status === "por_vencer" || status === "sin_fecha" ? "warning" : "danger"
    return { ...base, tone, statusLabel: DRIVER_STATUS_LABEL[status], detail: expiresOn ? `Licencia hasta el ${formatDate(expiresOn)}.` : null }
  })()

  return [risk, art16, eppTraining, eppDelivery, habilitation]
}
