/**
 * Ausencias: pedir, registrar, resolver, anular y consultar. Dueña: línea 2 (`docs/rrhh/contrato.md`).
 * Todo devuelve `AbsenceView`, ya filtrado por lo que la sesión puede ver.
 */
import type { AbsencePreview, AbsenceStatus, AbsenceType, AbsenceView, HrActor, HrSource, VacationBalance } from "@/lib/hr/types"
import type { CancelAbsenceInput, ChangeAbsenceDatesInput, DecideAbsenceInput, RegisterAbsenceInput, RequestAbsenceInput } from "@/lib/hr/schemas"

const pending = (): never => { throw new Error("Pendiente: línea 2") }

export interface AbsenceFilters {
  /** `por_resolver` = las que esta sesión puede resolver hoy. */
  view: "por_resolver" | "todas"
  status?: AbsenceStatus
  type?: AbsenceType
  worksiteId?: string
  workerId?: string
  /** Nombre o RUT. */
  q?: string
  from?: string
  to?: string
  page: number
  pageSize: number
}

export interface AbsencePage {
  rows: AbsenceView[]
  total: number
  counts: { porResolver: number; ausentesHoy: number; ausentesProximos7: number }
}

export interface AbsenceCalendarRow {
  workerId: string
  workerName: string
  positionName: string | null
  worksiteName: string
  /** Aprobadas y por resolver que tocan el rango. */
  absences: AbsenceView[]
}

export interface TeamMember {
  workerId: string
  workerName: string
  positionName: string | null
  worksiteName: string
  /** Ausencia aprobada que lo tiene afuera hoy. */
  today: AbsenceView | null
  /** Próxima ausencia aprobada. */
  next: AbsenceView | null
}

export interface MyTeam {
  members: TeamMember[]
  /** Lo que me toca resolver. */
  pending: AbsenceView[]
}

export interface MyHrHome {
  /** `sin_ficha`: la cuenta no está vinculada a un trabajador. `faena_no_abierta`: sus ausencias siguen en Talana. */
  state: "abierto" | "sin_ficha" | "faena_no_abierta"
  workerName: string | null
  worksiteName: string | null
  balance: VacationBalance | null
  next: AbsenceView | null
  pendingMine: number
  /** Es jefatura directa de alguien: muestra «Mi equipo» aunque no tenga ficha propia. */
  isManager: boolean
  pendingTeam: number
}

/** Días, saldo proyectado, quién resuelve y avisos, sin guardar nada. */
export async function previewAbsence(_actor: HrActor, _input: RequestAbsenceInput): Promise<AbsencePreview> { return pending() }
export async function requestAbsence(_actor: HrActor, _input: RequestAbsenceInput): Promise<AbsenceView> { return pending() }
/** RR. HH. a nombre de alguien: queda aprobada. */
export async function registerAbsence(_actor: HrActor, _input: RegisterAbsenceInput): Promise<AbsenceView> { return pending() }
export async function previewRegisteredAbsence(_actor: HrActor, _input: RegisterAbsenceInput): Promise<AbsencePreview> { return pending() }
export async function decideAbsence(_actor: HrActor, _input: DecideAbsenceInput): Promise<AbsenceView> { return pending() }
export async function cancelAbsence(_actor: HrActor, _input: CancelAbsenceInput): Promise<AbsenceView> { return pending() }
/** Anula la aprobada y crea otra con las fechas nuevas. Devuelve la nueva. */
export async function changeAbsenceDates(_actor: HrActor, _input: ChangeAbsenceDatesInput): Promise<AbsenceView> { return pending() }
/** Avisa a la persona que falta su certificado. */
export async function askForCertificate(_actor: HrActor, _absenceId: string): Promise<void> { return pending() }

export interface AbsenceWorkerOption {
  workerId: string
  name: string
  /** Cargo y faena, para distinguir a dos personas con el mismo nombre. */
  hint: string
  /** Con `talana` se muestra y no se puede elegir. */
  source: HrSource
}

/** Personas a quienes RR. HH. puede registrar una ausencia, por nombre o RUT. */
export async function searchAbsenceWorkers(_actor: HrActor, _q: string): Promise<AbsenceWorkerOption[]> { return pending() }
export async function getAbsenceWorker(_actor: HrActor, _workerId: string): Promise<AbsenceWorkerOption> { return pending() }

export async function getAbsence(_actor: HrActor, _absenceId: string): Promise<AbsenceView> { return pending() }
export async function listAbsences(_actor: HrActor, _filters: AbsenceFilters): Promise<AbsencePage> { return pending() }
export async function getAbsenceCalendar(
  _actor: HrActor, _range: { from: string; to: string; worksiteId?: string; q?: string },
): Promise<{ rows: AbsenceCalendarRow[]; holidays: string[] }> { return pending() }
export async function listMyAbsences(_actor: HrActor): Promise<AbsenceView[]> { return pending() }
export async function getMyTeam(_actor: HrActor): Promise<MyTeam> { return pending() }
export async function getMyHrHome(_actor: HrActor): Promise<MyHrHome> { return pending() }
