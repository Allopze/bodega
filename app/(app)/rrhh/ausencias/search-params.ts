/** Lectura de la URL de `/rrhh/ausencias`. Lo que no calza se ignora: un enlace viejo nunca rompe la pantalla. */
import { ABSENCE_STATUSES, ABSENCE_TYPES, type AbsenceStatus, type AbsenceType } from "@/lib/hr/types"
import { civilDate } from "@/lib/validation/dates"

export type AbsenceViewKey = "por-resolver" | "calendario" | "todas"

export interface AbsenceParams {
  view: AbsenceViewKey
  /** «YYYY-MM», del calendario. */
  month: string
  status?: AbsenceStatus
  type?: AbsenceType
  worksiteId?: string
  workerId?: string
  q?: string
  from?: string
  to?: string
  page: number
  /** Ficha con la que se abre el registro. */
  register?: string
}

export type RawSearchParams = Record<string, string | string[] | undefined>

/** Lo que sólo se ofrece a quien puede saber que una ausencia es de salud. */
export function absenceTypeOptions(canSeeHealth: boolean): AbsenceType[] {
  return ABSENCE_TYPES.filter((type) => canSeeHealth || (type !== "licencia_medica" && type !== "licencia_maternal"))
}

export function parseAbsenceParams(raw: RawSearchParams, options: { canSeeHealth: boolean; today: string }): AbsenceParams {
  const one = (key: string) => {
    const value = raw[key]
    return (Array.isArray(value) ? value[0] : value)?.trim() || undefined
  }
  const date = (key: string) => {
    const parsed = civilDate().safeParse(one(key))
    return parsed.success ? parsed.data : undefined
  }
  const view = one("vista")
  const month = one("mes")
  const from = date("desde")
  const to = date("hasta")
  const page = Number(one("page"))
  return {
    view: view === "calendario" || view === "todas" ? view : "por-resolver",
    month: month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : options.today.slice(0, 7),
    status: ABSENCE_STATUSES.find((status) => status === one("estado")),
    type: absenceTypeOptions(options.canSeeHealth).find((type) => type === one("tipo")),
    worksiteId: one("faena"),
    workerId: one("persona"),
    q: one("q")?.slice(0, 80),
    from,
    to: from && to && to < from ? undefined : to,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    register: one("registrar"),
  }
}
