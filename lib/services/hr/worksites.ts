/** Faenas abiertas en Chome: abrir una pasa las ausencias de su gente a Chome. Dueña: línea 1 (`docs/rrhh/contrato.md`, § 6). */
import type { HrActor, HrSource } from "@/lib/hr/types"

const pending = (): never => { throw new Error("Pendiente: línea 1") }

export interface HrWorksiteView {
  worksiteId: string
  name: string
  source: HrSource
  openedAt: string | null
  /** Personas activas con ficha de RR. HH. */
  people: number
  withAccount: number
  withoutEmail: number
  withoutManager: number
  withoutBalance: number
  unexplainedDifferences: number
  pendingRequests: number
  unconfirmedOutbox: number
  /** Qué falta para abrirla (si está en Talana) o para devolverla (si está en Chome). Vacío = se puede. */
  blockers: string[]
}

export async function listHrWorksites(_actor: HrActor): Promise<HrWorksiteView[]> { return pending() }
export async function openHrWorksite(_actor: HrActor, _worksiteId: string): Promise<{ switched: number }> { return pending() }
export async function returnHrWorksite(_actor: HrActor, _input: { worksiteId: string; reason: string }): Promise<{ returned: number }> { return pending() }
