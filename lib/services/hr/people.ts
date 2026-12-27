/** Ficha de RR. HH. Dueña: línea 5. */
import type { HrActor, HrContractType, HrSource, VacationBalance } from "@/lib/hr/types"
import type { UpdateHrPersonInput, UpdateMyContactInput } from "@/lib/hr/schemas"

const pending = (): never => { throw new Error("Pendiente: línea 5") }

export type HrAccountStatus = "sin_cuenta" | "invitada" | "activa"

export interface HrPeopleFilters {
  q?: string
  worksiteId?: string
  contractType?: HrContractType
  /** Sólo quienes tienen algo por completar. */
  incomplete?: boolean
  /** Contrato que termina dentro de 30 días. */
  ending?: boolean
  /** Más de dos períodos de vacaciones sin tomar. */
  accumulated?: boolean
  page: number
  pageSize: number
}

/** Qué le falta a una ficha para poder pedir y resolver ausencias en Chome. */
export type HrPersonGap = "correo" | "correo_empresa" | "jefatura" | "jefatura_sin_cuenta" | "saldo" | "anios_acreditados"

export interface HrPersonListItem {
  workerId: string
  name: string
  rut: string | null
  positionName: string | null
  worksiteId: string
  worksiteName: string
  contractType: HrContractType | null
  contractEndsOn: string | null
  managerName: string | null
  /** Vacaciones disponibles hoy; nulo si no hay saldo inicial. */
  vacationDays: number | null
  source: HrSource
  account: HrAccountStatus
  gaps: HrPersonGap[]
}

export interface HrPersonDetail extends HrPersonListItem {
  personalEmail: string | null
  mobile: string | null
  phone: string | null
  address: string | null
  commune: string | null
  birthDate: string | null
  nationality: string | null
  /** `worker:<id>` o `user:<id>`. */
  manager: string | null
  hiredOn: string | null
  seniorityOn: string | null
  priorYears: number | null
  balance: VacationBalance
  version: number
}

export interface MyHrProfile {
  name: string
  rut: string | null
  positionName: string | null
  worksiteName: string | null
  managerName: string | null
  hiredOn: string | null
  personalEmail: string | null
  mobile: string | null
  phone: string | null
  address: string | null
  commune: string | null
  version: number
}

export async function listPeople(_actor: HrActor, _filters: HrPeopleFilters): Promise<{ rows: HrPersonListItem[]; total: number; counts: { total: number; incomplete: number; ending: number; accumulated: number } }> { return pending() }
export async function getPerson(_actor: HrActor, _workerId: string): Promise<HrPersonDetail> { return pending() }
/** Si cambia la jefatura, reasigna lo pendiente en la misma transacción (`reroutePendingAbsences`) y avisa al confirmar. */
export async function updatePerson(_actor: HrActor, _input: UpdateHrPersonInput): Promise<void> { return pending() }
/** Trabajadores con cuenta y cuentas sin ficha que pueden ser jefatura. */
export async function searchManagers(_actor: HrActor, _q: string): Promise<Array<{ value: string; label: string; hint: string | null }>> { return pending() }
export async function getMyProfile(_actor: HrActor): Promise<MyHrProfile> { return pending() }
export async function updateMyContact(_actor: HrActor, _input: UpdateMyContactInput): Promise<void> { return pending() }
