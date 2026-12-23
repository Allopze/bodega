import { mantFeatureDifferenceText } from "@/lib/mantencion/features"
import { formatNumber, formatReading, plural } from "@/lib/mantencion/format"
import type { RecordDetail } from "@/lib/services/mantencion/records-detail"
import { STAMP_GAP_LIMIT_HOURS } from "@/lib/services/mantencion/records-filters"
import { formatDate, formatDateTime } from "@/lib/utils"
import { photoCaption } from "./photo-labels"

/**
 * Alertas de un registro, leídas del detalle que ya trajo el servidor: la
 * pantalla y el PDF dicen lo mismo. Módulo puro.
 *
 * Cada alerta lleva dos niveles de texto. `label` es el nombre corto (lo que
 * imprime el PDF y lo que nombra el filtro de la lista). El resto —`title`,
 * `message`, `action`— es lo que lee quien revisa en pantalla: qué pasó y por
 * qué importa, y qué hacer. Ninguno depende de un `title` del navegador, que no
 * se ve en el teléfono ni con teclado.
 */
export interface RecordAlertTag {
  key: "workOrder" | "jump" | "outside" | "manual" | "milestone" | "duplicate" | "features" | "stamp"
  /** Nombre corto de la alerta (PDF y filtro). */
  label: string
  /** Titular en tipo oración. */
  title: string
  /** Qué pasó y por qué importa. */
  message: string
  /** Qué hacer con ello. */
  action: string
  /** Registro al que apunta la alerta (el duplicado anterior). */
  linkTo?: { id: string; folio: string | null }
  /** Ancla dentro del propio detalle: la foto o los datos que la explican. */
  anchor?: { href: string; label: string }
}

type AlertSource = Pick<
  RecordDetail,
  | "readingJumpAlert" | "readingJumpConfirmed" | "outOfWorksite" | "worksiteName" | "schedule" | "milestone" | "duplicateOf" | "duplicateConfirmed"
  | "checklistFeatures" | "featuresAlert" | "stampGap" | "photos" | "reading" | "unit" | "previousReading" | "equipment" | "receivedAt" | "offlineSince"
  | "sinOrdenTrabajo"
>

/** «5 horas», «12 días», «3 meses»: la diferencia dicha como la diría una persona. */
export function gapText(hours: number): string {
  if (hours < 48) return plural(Math.max(1, Math.round(hours)), "hora", "horas")
  const days = Math.round(hours / 24)
  if (days < 60) return plural(days, "día", "días")
  return plural(Math.round(days / 30), "mes", "meses")
}

export const DATA_ANCHOR = "#datos-del-registro"

export interface RecordAlertOptions {
  /**
   * Quien mira puede confirmar aquí el hito por confirmar (el botón «Confirmar hito» va dentro del aviso). Sin esto
   * —el PDF, la supervisión— el aviso dice quién lo confirma.
   */
  canConfirmMilestone?: boolean
  /**
   * Quien mira puede anular el registro (`mant:records:void` sobre él). Por omisión sí: el PDF y la lista dicen «anúlalo» sin
   * mirar a nadie. Con `false`, las alertas que piden anular mandan a la jefatura en vez de decirle a quien no puede
   * «anúlalo» (AR-10).
   */
  canVoid?: boolean
  /** Quien mira, sin poder anular, puede «Pedir anulación» desde este registro: la alerta nombra el botón. */
  canRequestVoid?: boolean
}

/**
 * «Pide al jefe de mantención que lo anule»: lo que dice una alerta a quien no puede anular. Con el botón a mano lo
 * nombra, sin él sólo manda a la jefatura.
 */
function askToVoid(options: RecordAlertOptions, what: string): string {
  return `pide al administrador de contrato que ${what}${options.canRequestVoid ? " con «Pedir anulación»" : ""}`
}

const canVoidHere = (options: RecordAlertOptions) => options.canVoid !== false

export function recordAlertTags(detail: AlertSource, options: RecordAlertOptions = {}): RecordAlertTag[] {
  const tags: RecordAlertTag[] = []

  // Lo primero: sin OT el registro no aparece en el talonario de ninguna orden (ver `isWithoutWorkOrderAlert`).
  if (detail.sinOrdenTrabajo) {
    tags.push({
      key: "workOrder",
      label: "Registro sin OT",
      title: "Registro sin orden de trabajo",
      message: "Llegó desde una app que todavía no pedía una OT asignada. Se guardó con aviso y no está ligado a ninguna orden de trabajo, así que no aparece en el detalle de ninguna OT.",
      action: `Pregunta al mecánico a qué OT correspondía con «Observar». Si debió ir en una OT, ${canVoidHere(options) ? "anúlalo" : askToVoid(options, "lo anule")} y que lo registren de nuevo desde esa OT; si fue un trabajo sin OT, revísalo.`,
    })
  }

  if (detail.readingJumpAlert) {
    const previous = detail.previousReading
    const diff = previous ? detail.reading - previous.value : null
    const how = previous && diff !== null && diff > 0
      ? `La lectura es ${formatReading(detail.reading, detail.unit)}, ${formatNumber(diff)} ${detail.unit} más que la anterior (${formatReading(previous.value, detail.unit)}, del ${formatDate(previous.date)}), más de lo esperado para ese lapso.`
      : "La lectura supera lo esperado desde el registro anterior."
    tags.push({
      key: "jump",
      label: "Salto de lectura",
      title: "Salto de lectura",
      message: `${how}${detail.readingJumpConfirmed ? " El mecánico la confirmó en el teléfono." : ""}`,
      action: "Compárala con el uso real del equipo; si no cuadra, pide una corrección con «Observar».",
      anchor: { href: DATA_ANCHOR, label: "Ver las lecturas" },
    })
  }

  if (detail.outOfWorksite) {
    const own = detail.equipment.worksite
    tags.push({
      key: "outside",
      label: "Fuera de faena",
      title: "Registrado fuera de la faena del equipo",
      message: own && own !== detail.worksiteName
        ? `Se registró en la faena ${detail.worksiteName}, pero el equipo pertenece a ${own}.`
        : `El equipo no pertenece a la faena ${detail.worksiteName}, donde se registró.`,
      action: `Confirma que el equipo trabajó ahí; si se registró en el equipo equivocado, ${canVoidHere(options) ? "anula el registro" : askToVoid(options, "lo anule")}.`,
      anchor: { href: DATA_ANCHOR, label: "Ver la faena del equipo" },
    })
  }

  const milestone = detail.milestone
  if (milestone?.basis === "salto" && milestone.covered !== null && milestone.due !== null) {
    const reason = milestone.reason?.trim()
    tags.push({
      key: "manual",
      label: "Salto de hito",
      title: "Salto de hito decidido por jefatura",
      message: `Tocaba la de ${formatReading(milestone.due, detail.unit)} y se hizo la de ${formatReading(milestone.covered, detail.unit)}, que cubre las dos${milestone.decidedByName ? `: lo decidió ${milestone.decidedByName}${milestone.decidedAt ? ` el ${formatDate(milestone.decidedAt)}` : ""}` : ""}. Motivo: ${reason || "sin motivo registrado"}.`,
      action: "Verifica que el motivo justifique saltarse la mantención pendiente.",
      anchor: { href: DATA_ANCHOR, label: "Ver la pauta usada" },
    })
  } else if (!milestone && detail.schedule && detail.schedule.intervalValue !== detail.schedule.suggestedIntervalValue) {
    // Un registro anterior a los hitos (sin fila): la comparación de siempre.
    const reason = detail.schedule.manualReason?.trim()
    tags.push({
      key: "manual",
      label: "Intervalo elegido a mano",
      title: "Intervalo elegido a mano",
      message: `Se hizo la mantención de ${formatReading(detail.schedule.intervalValue, detail.unit)} en vez de la sugerida, de ${formatReading(detail.schedule.suggestedIntervalValue, detail.unit)}. Motivo: ${reason || "sin motivo registrado"}.`,
      action: reason ? "Verifica que el motivo justifique el cambio." : "Pide el motivo al mecánico con «Observar».",
      anchor: { href: DATA_ANCHOR, label: "Ver la pauta usada" },
    })
  } else if (milestone && milestone.basis !== "pendiente" && milestone.basis !== "migrada" && milestone.basis !== "por_confirmar" && detail.schedule && detail.schedule.intervalValue !== detail.schedule.suggestedIntervalValue) {
    // Ancla, repetida o confirmada con otro intervalo del sugerido: el motivo es el del mecánico o de jefatura.
    const reason = detail.schedule.manualReason?.trim()
    tags.push({
      key: "manual",
      label: "Intervalo elegido a mano",
      title: "Intervalo elegido a mano",
      message: `Se hizo la mantención de ${formatReading(detail.schedule.intervalValue, detail.unit)} en vez de la sugerida, de ${formatReading(detail.schedule.suggestedIntervalValue, detail.unit)}. Motivo: ${reason || "sin motivo registrado"}.`,
      action: reason ? "Verifica que el motivo justifique el cambio." : "Pide el motivo al mecánico con «Observar».",
      anchor: { href: DATA_ANCHOR, label: "Ver la pauta usada" },
    })
  }

  if (milestone?.basis === "por_confirmar") {
    // Dos líneas: qué falta y por qué importa; y qué hacer (con el botón al lado, para quien puede). El motivo técnico
    // («la mantención anterior también está por confirmar») queda en «Hito», en los datos del registro.
    tags.push({
      key: "milestone",
      label: "Hito por confirmar",
      title: "Hito por confirmar",
      message: "Falta confirmar qué hito cubrió esta preventiva. Mientras tanto, la próxima mantención del equipo es provisoria.",
      action: options.canConfirmMilestone
        ? "Elige el hito que cubrió: queda con tu nombre y un motivo."
        : "Lo confirma quien administra las pautas.",
      anchor: options.canConfirmMilestone ? undefined : { href: DATA_ANCHOR, label: "Ver los datos del registro" },
    })
  }

  if (detail.duplicateOf) {
    tags.push({
      key: "duplicate",
      label: "Preventiva duplicada",
      title: "Posible preventiva duplicada",
      message: `Hay otra preventiva vigente de este equipo y esta pauta, muy cerca en el tiempo o en la lectura.${detail.duplicateConfirmed ? " El mecánico confirmó en el teléfono que era otro trabajo." : ""}`,
      action: canVoidHere(options) ? "Si es el mismo trabajo, anula uno de los dos." : `Si es el mismo trabajo, ${askToVoid(options, "anule uno de los dos")}.`,
      linkTo: detail.duplicateOf,
    })
  }

  if (detail.featuresAlert === "features_outdated") {
    // La ficha que se comparó es la de la foto del registro; un registro anterior a 0408 no la trae y el texto queda sin la diferencia.
    const ficha = detail.equipment.features
    const difference = ficha && detail.checklistFeatures ? mantFeatureDifferenceText(detail.checklistFeatures, ficha) : ""
    tags.push({
      key: "features",
      label: "Características distintas a la ficha",
      title: "Características distintas a las de la ficha",
      message: `El teléfono usó características distintas a las de la ficha del equipo al firmar${difference ? `: ${difference}` : ""}. El checklist quedó con las que usó el teléfono.`,
      action: "Confirma con el mecánico qué tiene el equipo; si la ficha está mal, corrígela en el equipo.",
      anchor: { href: DATA_ANCHOR, label: "Ver la pauta usada" },
    })
  } else if (detail.featuresAlert === "features_missing") {
    tags.push({
      key: "features",
      label: "Sin características en el teléfono",
      title: "La app no envió las características del equipo",
      message: "El checklist se armó con todos los puntos de la pauta, sin filtrarlos por las características del equipo. Los puntos que el equipo no tiene quedaron con lo que marcó el mecánico.",
      action: "Confirma con el mecánico que los puntos que no aplican están como «No aplica»; si no cuadra, pide una corrección con «Observar».",
      anchor: { href: DATA_ANCHOR, label: "Ver la pauta usada" },
    })
  }

  if (detail.stampGap) {
    const { hours, subject, photoId, at } = detail.stampGap
    const gap = gapText(hours)
    const direction = new Date(at).getTime() <= new Date(detail.receivedAt).getTime() ? "antes" : "después"
    const label = `Hora del sello y de recepción difieren más de ${STAMP_GAP_LIMIT_HOURS} h`
    // Un período sin señal declarado explica la diferencia, sin comprobarla: la alerta sigue visible (decisión 2026-11-28).
    const silence = detail.offlineSince
      ? `El teléfono declaró que estuvo sin señal desde ${formatDateTime(detail.offlineSince)}: eso puede explicar la diferencia, pero no la comprueba.`
      : null
    if (subject === "foto") {
      const index = detail.photos.findIndex((photo) => photo.id === photoId)
      const caption = index >= 0 ? photoCaption(detail.photos, index) : "Foto"
      tags.push({
        key: "stamp",
        label,
        title: "La fecha de una foto no cuadra",
        message: silence
          ? `La foto «${caption}» es del ${formatDate(at)}, ${gap} ${direction} de que se recibiera el registro. ${silence} Puede ser una foto de otra mantención.`
          : `La foto «${caption}» es del ${formatDate(at)}, ${gap} ${direction} de que se recibiera el registro, y el teléfono no declaró un período sin señal. Puede ser una foto de otra mantención.`,
        action: "Pide una foto nueva o confirma con el mecánico.",
        anchor: photoId ? { href: `#foto-${photoId}`, label: "Ver la foto" } : undefined,
      })
    } else {
      tags.push({
        key: "stamp",
        label,
        title: "Firma con hora que no cuadra",
        message: silence
          ? `El teléfono firmó el registro el ${formatDateTime(at)}, ${gap} ${direction} de que llegara a la plataforma. ${silence} La hora del teléfono puede estar mal.`
          : `El teléfono firmó el registro el ${formatDateTime(at)}, ${gap} ${direction} de que llegara a la plataforma, y no declaró un período sin señal. La hora del teléfono puede estar mal.`,
        action: "Confirma con el mecánico la fecha en que hizo el trabajo.",
        anchor: { href: DATA_ANCHOR, label: "Ver las fechas" },
      })
    }
  }

  return tags
}
