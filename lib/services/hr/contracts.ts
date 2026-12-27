/** Contratos y anexos, de sólo lectura en la entrega A. Dueña: línea 5. */
import type { HrContractStatus, HrContractType, HrSource } from "@/lib/hr/types"
import type { HrClient } from "./actor"

const pending = (): never => { throw new Error("Pendiente: línea 5") }

export interface HrContractView {
  id: string
  workerId: string
  kind: "contrato" | "anexo"
  contractType: HrContractType
  status: HrContractStatus
  positionLabel: string | null
  worksiteName: string | null
  scheduleLabel: string | null
  hiredOn: string | null
  startsOn: string | null
  endsOn: string | null
  source: HrSource
  /** «Indefinido» con fecha de término u otra contradicción que RR. HH. debe corregir en origen. */
  warning: string | null
}

/** Sin control de acceso: lo llama la ficha, que ya lo hizo. */
export async function listWorkerContracts(_workerId: string, _client?: HrClient): Promise<HrContractView[]> { return pending() }
export async function listContractsEnding(
  _range: { from: string; to: string }, _client?: HrClient,
): Promise<Array<HrContractView & { workerName: string; worksiteId: string | null }>> { return pending() }
