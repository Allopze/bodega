/**
 * Del formulario de «Pedir» a la entrada del servicio. Puro, para probarlo sin pantalla.
 */
import { isStatutoryKind, LEGAL_KIND_RULES } from "@/lib/hr/catalog"
import { legalKindEndsOn } from "@/lib/hr/days"
import { requestAbsenceSchema, type RequestAbsenceInput } from "@/lib/hr/schemas"
import { LEGAL_KINDS, type LegalKind, type VacationBucket } from "@/lib/hr/types"

export type DayMode = "completo" | "manana" | "tarde" | "horas"

export interface RequestDraft {
  what: "vacaciones" | "permiso" | null
  legalKind: LegalKind | null
  /** Sólo en los motivos que no fija la ley: los de ley siempre son con goce. */
  paid: "con" | "sin" | null
  comment: string
  bucket: VacationBucket
  startsOn: string
  endsOn: string
  /** Permiso que se puede partir (nacimiento): la persona elige el último día. */
  splitDays: boolean
  dayMode: DayMode
  startTime: string
  endTime: string
}

export const EMPTY_DRAFT: RequestDraft = {
  what: null, legalKind: null, paid: null, comment: "", bucket: "normal",
  startsOn: "", endsOn: "", splitDays: false, dayMode: "completo", startTime: "", endTime: "",
}

/** Lo que se pide a menudo, en este orden. Lo demás (los duelos) va después. */
const COMMON_KINDS: readonly LegalKind[] = ["salud", "otro", "examenes_preventivos", "vacunacion", "matrimonio", "nacimiento"]
const kindRank = (kind: LegalKind) => COMMON_KINDS.includes(kind) ? COMMON_KINDS.indexOf(kind) : COMMON_KINDS.length

export const SELECTABLE_KINDS = LEGAL_KINDS
  .filter((kind) => LEGAL_KIND_RULES[kind].selectable)
  .sort((a, b) => kindRank(a) - kindRank(b))

/** No lo fija la ley: la persona elige las fechas, las horas y si es con goce. */
export function isFreeKind(kind: LegalKind | null): boolean {
  return kind === "otro" || kind === "salud"
}

/** Cuánto da cada motivo, dicho junto a su nombre. */
export function legalKindHint(kind: LegalKind): string {
  if (kind === "salud") return "Una hora médica, por ejemplo. Lo ve sólo Recursos Humanos"
  const length = LEGAL_KIND_RULES[kind].length
  if (!length) return "Un trámite, por ejemplo. Tú eliges las fechas"
  if (length.counting === "medio_dia") return "Medio día"
  return `${length.count} días ${length.counting === "corridos" ? "corridos" : "hábiles"}`
}

export function isHalfDayKind(kind: LegalKind | null): boolean {
  return !!kind && LEGAL_KIND_RULES[kind].length?.counting === "medio_dia"
}

export type BuiltRequest = { ok: true; input: RequestAbsenceInput } | { ok: false; missing: string }

/** Lo que se manda según lo elegido, o lo primero que falta (dicho como va en el botón). */
export function buildRequest(draft: RequestDraft): BuiltRequest {
  const missing = (text: string): BuiltRequest => ({ ok: false, missing: text })
  if (!draft.what) return missing("Elige qué vas a pedir")
  const kind = draft.what === "permiso" ? draft.legalKind : null
  if (draft.what === "permiso" && !kind) return missing("Elige el motivo")
  if (isFreeKind(kind) && !draft.paid) return missing("Elige con o sin goce de sueldo")
  if (!draft.startsOn) return missing("Elige el primer día")

  const type = draft.what === "vacaciones" ? "vacaciones" : isFreeKind(kind) && draft.paid === "sin" ? "permiso_sin_goce" : "permiso_con_goce"
  const base = {
    type,
    startsOn: draft.startsOn,
    ...(kind ? { legalKind: kind } : { bucket: draft.bucket }),
  } as const
  const half = draft.dayMode === "manana" || draft.dayMode === "tarde" ? draft.dayMode : null

  if (kind && isStatutoryKind(kind)) {
    if (isHalfDayKind(kind)) {
      if (!half) return missing("Elige mañana o tarde")
      return { ok: true, input: { ...base, endsOn: draft.startsOn, unit: "medio_dia", halfDayPart: half } }
    }
    const fixed = legalKindEndsOn(kind, draft.startsOn)
    const choosesEnd = !fixed || (!!LEGAL_KIND_RULES[kind].splittable && draft.splitDays)
    const endsOn = choosesEnd ? draft.endsOn : fixed
    if (!endsOn) return missing("Elige el último día")
    return { ok: true, input: { ...base, endsOn, unit: "dias" } }
  }

  if (!draft.endsOn) return missing("Elige el último día")
  const comment = kind === "otro" ? draft.comment.trim() : ""
  if (kind === "otro" && !comment) return missing("Cuenta para qué es")
  const single = draft.startsOn === draft.endsOn
  const rest = { ...base, endsOn: draft.endsOn, ...(comment ? { comment } : {}) }
  if (single && half) return { ok: true, input: { ...rest, unit: "medio_dia", halfDayPart: half } }
  if (single && draft.dayMode === "horas" && isFreeKind(kind)) {
    if (!draft.startTime || !draft.endTime) return missing("Indica desde y hasta qué hora")
    return { ok: true, input: { ...rest, unit: "horas", startTime: draft.startTime, endTime: draft.endTime } }
  }
  return { ok: true, input: { ...rest, unit: "dias" } }
}

/**
 * Lo que se manda a calcular. El texto de «para qué» no cambia ningún número: se reemplaza por uno fijo, así los días
 * se ven antes de escribirlo, escribir no vuelve a calcular y lo escrito no viaja hasta que se envía.
 */
export function previewInput(draft: RequestDraft): RequestAbsenceInput | null {
  const built = buildRequest({ ...draft, comment: "Por escribir" })
  return built.ok ? built.input : null
}

/** Primer error de cada campo según las mismas reglas del servidor. */
export function fieldErrorsOf(input: RequestAbsenceInput): Record<string, string> {
  const parsed = requestAbsenceSchema.safeParse(input)
  if (parsed.success) return {}
  const errors: Record<string, string> = {}
  for (const issue of parsed.error.issues) errors[String(issue.path[0] ?? "")] ??= issue.message
  return errors
}

/** `take()` devuelve una comprobación que deja de ser cierta cuando se pide otra: así se descartan respuestas viejas. */
export function latestOnly() {
  let current = 0
  return {
    take(): () => boolean {
      const mine = ++current
      return () => mine === current
    },
  }
}

export const CERTIFICATE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp"
const CERTIFICATE_MAX_BYTES = 10 * 1024 * 1024

/** Por qué no se puede subir este archivo; nulo si se puede. Vale en el teléfono y en el servidor. */
export function certificateProblem(file: { size: number; type: string }): string | null {
  if (file.size === 0) return "El archivo está vacío. Elige otro."
  if (!CERTIFICATE_ACCEPT.split(",").includes(file.type)) return "Sólo se puede subir un PDF o una foto (JPG, PNG o WEBP)."
  if (file.size > CERTIFICATE_MAX_BYTES) return "El archivo pesa más de 10 MB. Saca la foto con menos calidad o elige otro."
  return null
}
