/** Saldos de vacaciones. Dueña: línea 2. El cálculo puro está en `lib/hr/balance.ts`. */
import type { HrActor, VacationBalance, VacationBucket } from "@/lib/hr/types"
import type { AdjustVacationInput } from "@/lib/hr/schemas"
import type { HrClient } from "./actor"

const pending = (): never => { throw new Error("Pendiente: línea 2") }

export interface BalanceOptions { asOf?: string; client?: HrClient }

export interface VacationEntryView {
  id: string
  kind: "apertura" | "ajuste" | "progresivo_anual"
  bucket: VacationBucket
  days: number
  effectiveOn: string
  reason: string | null
  createdByName: string | null
  createdAt: string
}

/** Sin control de acceso: lo llaman servicios que ya lo hicieron. */
export async function getVacationBalance(_workerId: string, _options?: BalanceOptions): Promise<VacationBalance> { return pending() }
export async function getVacationBalances(_workerIds: string[], _options?: BalanceOptions): Promise<Map<string, VacationBalance>> { return pending() }
export async function listVacationEntries(_actor: HrActor, _workerId: string): Promise<VacationEntryView[]> { return pending() }
export async function adjustVacationBalance(_actor: HrActor, _input: AdjustVacationInput): Promise<VacationBalance> { return pending() }
/** Días progresivos de quienes cumplen años de trabajo hoy (o desde la última corrida). Repetirla no duplica. */
export async function grantProgressiveDays(_today: string): Promise<{ granted: number }> { return pending() }
