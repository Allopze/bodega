/**
 * lib/prevention/lifting.ts
 *
 * Reglas puras del izaje (Tanda 3, CTL-01), sin base de datos: las comparten el
 * servicio, las pantallas y el formulario del plan (que calcula la utilización
 * en vivo en el navegador).
 *
 * Marco: fuera de la minería no hay una ley general que fije el plan de izaje ni
 * la certificación de grúas, operadores o riggers. Es exigencia del mandante
 * [MANDANTE] o buena práctica [BP]; el deber de fondo es el art. 184 CT y el
 * art. 10 DS 44. No se cita ninguna NCh como obligación.
 */

import { expiryState, type ExpiryStatus } from "@/lib/expiry"

export const LIFTING_ACCESSORY_KINDS = ["eslinga", "estrobo", "grillete", "gancho", "cadena", "balancin", "otro"] as const
export type LiftingAccessoryKind = (typeof LIFTING_ACCESSORY_KINDS)[number]

export const LIFTING_ACCESSORY_KIND_LABEL: Record<LiftingAccessoryKind, string> = {
  eslinga: "Eslinga",
  estrobo: "Estrobo",
  grillete: "Grillete",
  gancho: "Gancho",
  cadena: "Cadena",
  balancin: "Balancín",
  otro: "Otro",
}

export const LIFTING_ACCESSORY_STATUSES = ["operativo", "observado", "fuera_de_servicio", "dado_de_baja"] as const
export type LiftingAccessoryStatus = (typeof LIFTING_ACCESSORY_STATUSES)[number]

export const LIFTING_ACCESSORY_STATUS_LABEL: Record<LiftingAccessoryStatus, string> = {
  operativo: "Operativo",
  observado: "Observado",
  fuera_de_servicio: "Fuera de servicio",
  dado_de_baja: "Dado de baja",
}

export const LIFTING_ACCESSORY_STATUS_VARIANT: Record<LiftingAccessoryStatus, "success" | "warning" | "danger" | "neutral"> = {
  operativo: "success",
  observado: "warning",
  fuera_de_servicio: "danger",
  dado_de_baja: "neutral",
}

export const LIFTING_INSPECTION_RESULTS = ["conforme", "observado", "rechazado"] as const
export type LiftingInspectionResult = (typeof LIFTING_INSPECTION_RESULTS)[number]

export const LIFTING_INSPECTION_RESULT_LABEL: Record<LiftingInspectionResult, string> = {
  conforme: "Conforme",
  observado: "Observado",
  rechazado: "Rechazado: queda fuera de servicio",
}

/** Ventana de aviso de los certificados de accesorios (días). */
export const LIFTING_CERT_WARNING_DAYS = 30

/**
 * Estados del permiso en que el plan todavía se puede editar (el resto es solo lectura).
 * `suspended` entra: un izaje suspendido por viento o por un accesorio observado se corrige
 * y se reactiva (la reactivación vuelve a pasar la compuerta). En `approved` se puede editar,
 * pero el permiso vuelve a `pending_approval` (ver `saveLiftingPlan`): la aprobación se dio
 * sobre otro plan.
 */
export const LIFTING_PLAN_EDITABLE_PERMIT_STATUSES: readonly string[] = ["draft", "pending_approval", "approved", "suspended"]

export const LIFTING_LEGAL_NOTE =
  "Fuera de la minería no hay una ley general que fije el plan de izaje ni la certificación de grúas, operadores o riggers: es una exigencia del mandante [MANDANTE] o buena práctica [BP]. El deber de fondo es proteger la vida y salud de las personas trabajadoras (art. 184 CT; art. 10 DS 44)."

export const LIFTING_CRITICAL_NOTE =
  "El umbral de «izaje crítico» lo fija el mandante [MANDANTE]. La plataforma no define una cifra: pregúntale a tu mandante y aplícalo en la aprobación del permiso."

/** % de utilización de la grúa: (carga + accesorios) / capacidad de tabla. `null` sin capacidad. */
export function liftingUtilizationPct(plan: { loadWeightKg: number; riggingWeightKg?: number | null; chartCapacityKg: number }): number | null {
  if (!plan.chartCapacityKg || plan.chartCapacityKg <= 0) return null
  return Math.round(((plan.loadWeightKg + (plan.riggingWeightKg ?? 0)) / plan.chartCapacityKg) * 1000) / 10
}

/** Número escrito a la chilena («1.250,5», «1250,5» o «1250.5»); `null` si no es un número finito. */
export function parseDecimal(raw: string | null | undefined): number | null {
  if (raw == null) return null
  let text = raw.trim().replace(/\s/g, "")
  if (!text) return null
  if (text.includes(",")) text = text.replace(/\./g, "").replace(",", ".")
  else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, "")
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

export interface LiftingAccessoryState {
  status: string
  certificateExpiresOn: string | null
}

/**
 * Por qué un accesorio no se puede usar hoy (texto en minúscula, sin punto), o `null` si
 * está apto. Un accesorio sin fecha de certificado no se puede dar por certificado.
 */
export function liftingAccessoryBlockReason(accessory: LiftingAccessoryState, today: string): string | null {
  if (accessory.status === "dado_de_baja") return "está dado de baja"
  if (accessory.status === "fuera_de_servicio") return "está fuera de servicio"
  if (accessory.status !== "operativo") return "está observado y falta reponerlo con una inspección conforme"
  const expiry = expiryState(accessory.certificateExpiresOn, today, LIFTING_CERT_WARNING_DAYS)
  if (expiry.state === "vencido") return "tiene el certificado vencido"
  if (expiry.state === "sin_fecha") return "no tiene fecha de certificado"
  return null
}

export function liftingCertificateExpiry(accessory: LiftingAccessoryState, today: string): ExpiryStatus {
  return expiryState(accessory.certificateExpiresOn, today, LIFTING_CERT_WARNING_DAYS)
}

export interface LiftingGapInput {
  plan: {
    loadWeightKg: number
    riggingWeightKg: number
    chartCapacityKg: number
    operatorWorkerId: string | null
    riggerWorkerId: string | null
  } | null
  accessories: Array<LiftingAccessoryState & { identifier: string }>
  today: string
  /**
   * Vencimiento de la certificación del equipo de la flota al que apunta el plan.
   * `undefined`/`null` = sin dato (equipo no identificado, sin documento o sin fecha):
   * no bloquea, la ficha pide verificarlo a mano.
   */
  craneCertificationExpiresOn?: string | null
}

/** Lo que falta para habilitar un permiso de izaje: frases en minúscula y sin punto final. */
export function computeLiftingGaps({ plan, accessories, today, craneCertificationExpiresOn }: LiftingGapInput): string[] {
  if (!plan) return ["falta el plan de izaje"]
  const gaps: string[] = []
  const utilization = liftingUtilizationPct(plan)
  if (utilization !== null && utilization > 100) gaps.push(`la carga supera la capacidad de la tabla (${utilization} %)`)
  if (!plan.operatorWorkerId) gaps.push("falta el operador de la grúa")
  if (!plan.riggerWorkerId) gaps.push("falta el rigger")
  if (accessories.length === 0) gaps.push("falta al menos un accesorio de izaje vigente")
  if (craneCertificationExpiresOn && expiryState(craneCertificationExpiresOn, today, LIFTING_CERT_WARNING_DAYS).state === "vencido") {
    gaps.push("la certificación de la grúa está vencida")
  }
  for (const accessory of accessories) {
    const reason = liftingAccessoryBlockReason(accessory, today)
    if (reason) gaps.push(`el accesorio ${accessory.identifier} ${reason}`)
  }
  return gaps
}
