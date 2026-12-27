/** Contratos y anexos, de sólo lectura en la entrega A. */
import { and, desc, eq, inArray, isNull } from "drizzle-orm"
import { db } from "@/db"
import { hrContracts, workers, worksites, type HrContractRow } from "@/db/schema"
import type { HrContractStatus, HrContractType, HrSource } from "@/lib/hr/types"
import { todayInChile } from "@/lib/utils"
import type { HrClient } from "./actor"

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

function warningFor(row: HrContractRow, today: string): string | null {
  if (row.missingSince) return "Talana ya no trae este registro."
  if (row.startsOn && row.endsOn && row.endsOn < row.startsOn) return "La fecha de término es anterior al inicio. Corrígelo en Talana."
  if (row.contractType === "indefinido" && row.endsOn) return "Dice indefinido y tiene fecha de término. Corrígelo en Talana."
  if (row.contractType === "plazo_fijo" && !row.endsOn) return "Es a plazo fijo y no tiene fecha de término. Corrígelo en Talana."
  if (row.status === "vigente" && row.endsOn && row.endsOn < today) return "Figura vigente y su fecha de término ya pasó. Revísalo en Talana."
  return null
}

function toView(row: HrContractRow, worksiteName: string | null, today: string): HrContractView {
  return {
    id: row.id,
    workerId: row.workerId,
    kind: row.kind as HrContractView["kind"],
    contractType: row.contractType as HrContractType,
    status: row.status as HrContractStatus,
    positionLabel: row.positionLabel,
    worksiteName,
    scheduleLabel: row.scheduleLabel,
    hiredOn: row.hiredOn,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    source: row.source as HrSource,
    warning: warningFor(row, today),
  }
}

const startOf = (contract: HrContractView) => contract.startsOn ?? contract.hiredOn ?? ""

/**
 * El documento que hoy define las condiciones de cada persona: el vigente que empezó al final, contrato o anexo.
 * Así un anexo que prorroga o deja indefinido reemplaza al plazo anterior. Un documento sin tipo reconocido
 * sólo manda si no hay otro, para que no esconda un término.
 */
export async function currentContracts(workerIds: string[], client: HrClient = db): Promise<Map<string, HrContractView>> {
  const current = new Map<string, HrContractView>()
  if (workerIds.length === 0) return current
  const today = todayInChile()
  const rows = await client.select({ contract: hrContracts, worksiteName: worksites.name }).from(hrContracts)
    .leftJoin(worksites, eq(worksites.id, hrContracts.worksiteId))
    .where(and(inArray(hrContracts.workerId, workerIds), eq(hrContracts.status, "vigente"), isNull(hrContracts.missingSince)))
  const rank = (contract: HrContractView) =>
    `${contract.contractType === "otro" ? 0 : 1}|${startOf(contract)}|${contract.kind === "anexo" ? 1 : 0}|${contract.id}`
  for (const row of rows) {
    const view = toView(row.contract, row.worksiteName, today)
    const previous = current.get(view.workerId)
    if (!previous || rank(view) > rank(previous)) current.set(view.workerId, view)
  }
  return current
}

/** Sin control de acceso: lo llama la ficha, que ya lo hizo. */
export async function listWorkerContracts(workerId: string, client: HrClient = db): Promise<HrContractView[]> {
  const today = todayInChile()
  const rows = await client.select({ contract: hrContracts, worksiteName: worksites.name }).from(hrContracts)
    .leftJoin(worksites, eq(worksites.id, hrContracts.worksiteId))
    .where(eq(hrContracts.workerId, workerId))
    .orderBy(desc(hrContracts.startsOn), desc(hrContracts.id))
  return rows.map((row) => toView(row.contract, row.worksiteName, today))
}

/** Personas activas cuyo documento vigente termina en el rango. */
export async function listContractsEnding(
  range: { from: string; to: string }, client: HrClient = db,
): Promise<Array<HrContractView & { workerName: string; worksiteId: string | null }>> {
  const people = await client.selectDistinct({
    workerId: workers.id, firstName: workers.firstName, lastName: workers.lastName, worksiteId: workers.worksiteId,
  }).from(workers)
    .innerJoin(hrContracts, eq(hrContracts.workerId, workers.id))
    .where(eq(workers.isActive, true))
  const current = await currentContracts(people.map((person) => person.workerId), client)
  return people.flatMap((person) => {
    const contract = current.get(person.workerId)
    if (!contract?.endsOn || contract.endsOn < range.from || contract.endsOn > range.to) return []
    return [{ ...contract, workerName: `${person.firstName} ${person.lastName}`, worksiteId: person.worksiteId }]
  }).sort((a, b) => a.endsOn!.localeCompare(b.endsOn!))
}
