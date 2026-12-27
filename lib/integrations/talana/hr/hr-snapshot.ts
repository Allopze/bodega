/**
 * La foto de Talana: si vino completa y de quién es cada fila (`docs/rrhh/contrato.md`, § 5). Puro.
 *
 * Pasa al módulo lo de las personas con un contrato activo. Lo demás se cuenta: en cada dato,
 * recibidos = pasan + quedan fuera + rechazados.
 */
import type { HrEntityCount } from "@/lib/hr/types"
import { primaryActiveContract } from "../contract-utils"
import { FUSIBLE_DROP_RATIO, FUSIBLE_MIN_BASE } from "../talana-snapshot"
import type {
  TalanaHrAbsence, TalanaHrBalance, TalanaHrContract, TalanaHrList, TalanaHrPerson, TalanaHrVacation, TalanaPersonRef,
} from "./hr-client"
import {
  fingerprintOf, mapAbsence, mapContract, mapPerson, mapVacation,
  type AbsenceProblem, type ContractValues, type MappedAbsence, type PersonValues,
} from "./hr-mapping"

export interface HrSnapshot {
  people: TalanaHrList<TalanaHrPerson>
  contracts: TalanaHrList<TalanaHrContract>
  vacations: TalanaHrList<TalanaHrVacation>
  absences: TalanaHrList<TalanaHrAbsence>
  balances: TalanaHrList<TalanaHrBalance>
}

export type TransferEntity = "persona" | "contrato" | "saldo" | "vacaciones" | "ausencia" | "comprobante"
export type TransferOutcome = "creado" | "actualizado" | "anulado" | "rechazado" | "conflicto" | "diferencia" | "por_resolver"

export type TransferReason =
  /* No pasó. */
  | "sin_trabajador" | "rut_invalido" | "rut_repetido" | "rut_cambiado" | "persona_desconocida" | "dato_ilegible" | AbsenceProblem | "saldo_repetido"
  | "error_al_guardar"
  /* Talana y Chome no dicen lo mismo. */
  | "cambio_manual_en_chome" | "dias_distintos" | "saldo_distinto" | "saldo_ausente" | "solo_en_talana" | "solo_en_chome" | "distinta_en_talana"
  /* Lo resuelve una persona. */
  | "sin_jefatura" | "jefatura_sin_contrato" | "correo_empresa" | "sin_correo" | "saldo_sin_contrato" | "indefinido_con_termino"
  | "progresivos_sin_anios_acreditados" | "progresivos_en_contra"
  | "pasa_a_chome" | "vuelve_a_entrar" | "comprobante_no_disponible" | "comprobante_invalido"

export interface TransferItem {
  entity: TransferEntity
  outcome: TransferOutcome
  reasonCode: TransferReason | null
  workerId: string | null
  externalId: string | null
  /**
   * Nombres de campos, fechas y cantidades, nunca un dato de contacto. De qué es una ausencia va sólo en `solo_en_talana`,
   * que lo necesita para traerla: quien lo muestra (`hr-read.ts`) lo oculta a quien no puede saberlo.
   */
  detail: Record<string, unknown>
  /** Con la entidad, el id y el motivo, dice si es la misma diferencia de ayer. */
  fingerprint: string | null
}

export const TRANSFER_KEYS = ["personas", "contratos", "saldos", "vacaciones", "ausencias"] as const
export type TransferKey = (typeof TRANSFER_KEYS)[number]

export interface MappedContract { externalId: string; values: ContractValues; fingerprint: string }

/** Todo lo que Talana dice de una persona. */
export interface TalanaPersonData {
  workerId: string
  personId: number
  /** Tiene un contrato activo. Quien no lo tiene sólo pone al día sus contratos y cierra sus envíos. */
  current: boolean
  /** Valores reales, sin enmascarar. Nulo sin contrato activo. */
  values: PersonValues | null
  /** `named`: Talana nombra una jefatura, aunque no se haya podido reconocer. */
  manager: { workerId: string | null; named: boolean }
  hiredOn: string | null
  contracts: MappedContract[]
  absences: MappedAbsence[]
  balance: Pick<TalanaHrBalance, "asOf" | "normal" | "progressive"> | null
  /** Lo suyo que no pasó. */
  rejected: TransferItem[]
  /** Cuántas filas suyas pasan, para descontarlas si no se logra guardar. */
  rows: Record<TransferKey, number>
}

export interface Directory {
  /** RUT canónico → trabajadores. Más de uno es un RUT repetido en Chome. */
  workerIdsByRut: ReadonlyMap<string, readonly string[]>
  /** Id de la persona en Talana → a quién se trasladó. */
  workerIdByPerson: ReadonlyMap<number, string>
  /** Id de un contrato que ya está en Chome → de quién es. Así se reconoce la otra ficha de alguien. */
  workerIdByContract: ReadonlyMap<string, string>
  worksiteIdFor: (costCenter: string | null) => string | null
}

export type SnapshotCounts = Record<TransferKey, Pick<HrEntityCount, "received" | "current" | "archived" | "rejected">>

export interface GroupedSnapshot {
  current: TalanaPersonData[]
  /** Trabajadores con una ficha activa en Talana, haya pasado o no: no se han ido. */
  active: ReadonlySet<string>
  /** Personas de Chome sin contrato activo en Talana, por trabajador. */
  former: Map<string, TalanaPersonData>
  /** Lo que no es de nadie que pase al módulo. */
  items: TransferItem[]
  counts: SnapshotCounts
  /** Ids que venían ilegibles, sin equivalencia o de alguien que no se reconoce: siguen en Talana, no se pueden dar por desaparecidos. */
  unreadable: ReadonlySet<string>
  /** Prefijos con filas ilegibles que ni siquiera traían id: ahí no se puede afirmar que falte nada. */
  uncertain: ReadonlySet<string>
  /** ¿Talana sigue teniendo a esa persona, aunque no se la haya podido leer? */
  knows: (personId: number) => boolean
}

const listsOf = (snapshot: HrSnapshot) => Object.values(snapshot) as TalanaHrList<{ id?: number }>[]

/** No trajo ninguna fila, ni ilegible. */
export const isEmpty = (list: TalanaHrList<unknown>) => list.rows.length + list.rejected === 0

/** Una lista cortada, con filas repetidas o ilegible haría desaparecer en Chome lo que en Talana sigue. */
export function isIncomplete(snapshot: HrSnapshot): boolean {
  if (isEmpty(snapshot.people) && !isEmpty(snapshot.contracts)) return true
  return listsOf(snapshot).some((list) => {
    const received = list.rows.length + list.rejected
    const ids = list.rows.flatMap((row) => row.id ?? [])
    return list.truncated
      || (list.declaredCount !== null && received !== list.declaredCount)
      || new Set(ids).size !== ids.length
      // Si Talana cambia el formato, las filas llegan pero no se entienden.
      || (received >= FUSIBLE_MIN_BASE && list.rejected > received * FUSIBLE_DROP_RATIO)
  })
}

/** Dos lecturas de las vacaciones son la misma si nada se aprobó ni se borró entre medio. */
export function sameVacations(a: TalanaHrList<TalanaHrVacation>, b: TalanaHrList<TalanaHrVacation>): boolean {
  const signature = (list: TalanaHrList<TalanaHrVacation>) =>
    fingerprintOf([list.rejected, ...list.rows.map((row) => JSON.stringify(row)).sort()])
  return signature(a) === signature(b)
}

interface Bundle {
  person: TalanaHrPerson
  contracts: TalanaHrContract[]
  vacations: TalanaHrVacation[]
  absences: TalanaHrAbsence[]
  balances: TalanaHrBalance[]
  unreadable: Array<{ key: TransferKey; externalId: string | null }>
}

type Standing =
  | { kind: "current"; workerId: string }
  | { kind: "archived"; workerId: string | null }
  /** `workerId`: ya se había trasladado, así que se sabe quién es. */
  | { kind: "rejected"; reason: TransferReason; workerId?: string }

const LISTS = [
  { list: "contracts", key: "contratos", entity: "contrato", prefix: "con" },
  { list: "vacations", key: "vacaciones", entity: "vacaciones", prefix: "vac" },
  { list: "absences", key: "ausencias", entity: "ausencia", prefix: "aus" },
  { list: "balances", key: "saldos", entity: "saldo", prefix: "per" },
] as const
const ENTITY = { personas: "persona", contratos: "contrato", saldos: "saldo", vacaciones: "vacaciones", ausencias: "ausencia" } as const

/** Todo lo de una ficha pasa a otra de la misma persona. El saldo no: cada ficha tiene el suyo. */
function moveRows(from: Bundle, to: Bundle) {
  to.contracts.push(...from.contracts.splice(0))
  to.vacations.push(...from.vacations.splice(0))
  to.absences.push(...from.absences.splice(0))
  to.unreadable.push(...from.unreadable.filter((row) => row.key !== "saldos"))
  from.unreadable = from.unreadable.filter((row) => row.key === "saldos")
}

const emptyRows = (): Record<TransferKey, number> => ({ personas: 0, contratos: 0, saldos: 0, vacaciones: 0, ausencias: 0 })

/** Alguien del módulo que Talana ya no tiene: la borraron. Es como quien ya no trabaja, sin nada que leer. */
export function removedPerson(workerId: string, personId: number): TalanaPersonData {
  return {
    workerId, personId, current: false, values: null, manager: { workerId: null, named: false }, hiredOn: null,
    contracts: [], absences: [], balance: null, rejected: [], rows: emptyRows(),
  }
}

function rejection(entity: TransferEntity, reasonCode: TransferReason, externalId: string | null, workerId: string | null = null): TransferItem {
  return { entity, outcome: "rechazado", reasonCode, workerId, externalId, detail: {}, fingerprint: fingerprintOf([reasonCode, externalId]) }
}

export function groupSnapshot(snapshot: HrSnapshot, directory: Directory): GroupedSnapshot {
  const counts = Object.fromEntries(
    TRANSFER_KEYS.map((key) => [key, { received: 0, current: 0, archived: 0, rejected: 0 }]),
  ) as SnapshotCounts
  const items: TransferItem[] = []
  const unreadable = new Set<string>()
  const uncertain = new Set<string>()

  /* De quién es cada fila: por el id de la persona o, si no viene, por su RUT. */
  const bundles = new Map<number, Bundle>()
  const byRut = new Map<string, number[]>()
  for (const person of snapshot.people.rows) {
    bundles.set(person.id, { person, contracts: [], vacations: [], absences: [], balances: [], unreadable: [] })
    if (person.rut) byRut.set(person.rut, [...(byRut.get(person.rut) ?? []), person.id])
  }
  const unreadablePeople = new Set(snapshot.people.unreadable.flatMap((row) => row.id ?? []))
  /** Las nombran otras listas, pero la de personas no las trajo. */
  const missingPeople = new Set<number>()
  counts.personas.received = snapshot.people.rows.length + snapshot.people.rejected
  counts.personas.rejected = snapshot.people.rejected
  for (const row of snapshot.people.unreadable) items.push(rejection("persona", "dato_ilegible", row.id === null ? null : `per:${row.id}`))
  const bundleOf = ({ personId, rut }: TalanaPersonRef): Bundle | undefined => {
    if (personId !== null) return bundles.get(personId)
    const ids = (rut && byRut.get(rut)) || []
    return ids.length === 1 ? bundles.get(ids[0]!) : undefined
  }

  for (const { list, key, entity, prefix } of LISTS) {
    const source = snapshot[list]
    counts[key].received = source.rows.length + source.rejected
    const nobody = ({ personId }: TalanaPersonRef, reason: TransferReason, externalId: string | null) => {
      counts[key].rejected++
      if (externalId) unreadable.add(externalId)
      // De una persona se avisa una vez, sea ilegible o no haya venido: sus filas no se repiten una por una.
      if (personId === null) items.push(rejection(entity, reason, externalId))
      else if (!unreadablePeople.has(personId)) missingPeople.add(personId)
    }
    for (const row of source.rows) {
      const bundle = bundleOf(row)
      if (bundle) (bundle[list] as typeof row[]).push(row)
      else nobody(row, "persona_desconocida", "id" in row ? `${prefix}:${row.id}` : row.personId === null ? null : `per:${row.personId}`)
    }
    for (const row of source.unreadable) {
      const id = list === "balances" ? row.personId : row.id
      const externalId = id === null ? null : `${prefix}:${id}`
      if (externalId) unreadable.add(externalId)
      else uncertain.add(prefix)
      const bundle = bundleOf(row)
      if (bundle) bundle.unreadable.push({ key, externalId })
      else nobody(row, "dato_ilegible", externalId)
    }
  }
  for (const personId of missingPeople) {
    items.push(rejection("persona", "persona_desconocida", `per:${personId}`, directory.workerIdByPerson.get(personId)))
  }

  /* Quién pasa, quién queda fuera y quién no se puede reconocer. */
  const isActive = (id: number) => bundles.get(id)!.contracts.some((contract) => contract.active)
  const workersWith = (rut: string | null) => (rut ? directory.workerIdsByRut.get(rut) ?? [] : [])
  // De quién es una ficha sin mirar su RUT, que pudo quedar mal escrito: ya se trasladó, o trae un contrato que está en Chome.
  const owners = new Map([...bundles].flatMap(([id, { contracts }]) => {
    const owner = directory.workerIdByPerson.get(id)
      ?? contracts.map((contract) => directory.workerIdByContract.get(`con:${contract.id}`)).find((workerId) => workerId !== undefined)
    return owner ? [[id, owner] as const] : []
  }))
  const workerOf = (id: number): string | undefined => {
    const workerIds = workersWith(bundles.get(id)!.person.rut)
    return owners.get(id) ?? (workerIds.length === 1 ? workerIds[0] : undefined)
  }
  const active = new Set([...bundles.keys()].flatMap((id) => (isActive(id) && workerOf(id)) || []))
  const inModule = new Set([...directory.workerIdByPerson.values(), ...active])

  const standingOf = (id: number): Standing => {
    const { rut } = bundles.get(id)!.person
    const owner = owners.get(id)
    const workerIds = workersWith(rut)
    if (!isActive(id)) {
      // Lleva el RUT de alguien que está en el módulo, y nada más dice que sea suya: puede ser de otra persona.
      if (!owner && workerIds.some((workerId) => inModule.has(workerId))) return { kind: "rejected", reason: "rut_repetido" }
      return { kind: "archived", workerId: workerOf(id) ?? null }
    }
    if (!rut) return { kind: "rejected", reason: "rut_invalido", workerId: owner }
    if (byRut.get(rut)!.filter(isActive).length > 1 || workerIds.length > 1) return { kind: "rejected", reason: "rut_repetido", workerId: owner }
    // Es la misma persona con otro RUT: seguir la dejaría dos veces en Chome, o la mezclaría con otra.
    if (owner && owner !== workerIds[0]) return { kind: "rejected", reason: "rut_cambiado", workerId: owner }
    return workerIds.length === 1 ? { kind: "current", workerId: workerIds[0]! } : { kind: "rejected", reason: "sin_trabajador" }
  }
  const standings = new Map([...bundles.keys()].map((id) => [id, standingOf(id)] as const))

  // Si alguien tiene varias fichas manda la que pasa, luego otra con contrato y luego la que ya está en Chome. Lo de las demás
  // se junta ahí, salvo que sólo compartan el RUT: las licencias de una persona no pueden quedar en la ficha de otra.
  const mains = new Map<string, number>()
  const priority = (id: number) =>
    [owners.has(id), directory.workerIdByPerson.has(id), isActive(id), standings.get(id)!.kind === "current"].lastIndexOf(true)
  for (const id of bundles.keys()) {
    const workerId = workerOf(id)
    if (!workerId) continue
    const main = mains.get(workerId)
    if (main === undefined || priority(id) > priority(main)) mains.set(workerId, id)
  }
  for (const [id, workerId] of owners) {
    const main = mains.get(workerId)!
    if (id !== main && !isActive(id)) moveRows(bundles.get(id)!, bundles.get(main)!)
  }

  const current: TalanaPersonData[] = []
  const former = new Map<string, TalanaPersonData>()
  for (const [personId, bundle] of bundles) {
    const standing = standings.get(personId)!
    const total: Record<TransferKey, number> = {
      personas: 1, contratos: bundle.contracts.length, saldos: bundle.balances.length,
      vacaciones: bundle.vacations.length, ausencias: bundle.absences.length,
    }
    for (const row of bundle.unreadable) total[row.key]++
    if (standing.kind !== "current") {
      for (const key of TRANSFER_KEYS) counts[key][standing.kind] += total[key]
      if (standing.kind === "rejected") {
        items.push(rejection("persona", standing.reason, `per:${personId}`, standing.workerId))
        // Talana la sigue trayendo: lo que ya esté en Chome no ha desaparecido.
        for (const { id } of bundle.contracts) unreadable.add(`con:${id}`)
        for (const { id } of bundle.vacations) unreadable.add(`vac:${id}`)
        for (const { id } of bundle.absences) unreadable.add(`aus:${id}`)
        continue
      }
      const balance = bundle.balances[0]
      if (balance && balance.normal + balance.progressive !== 0) {
        const days = { normal: balance.normal, progresivo: balance.progressive }
        items.push({
          entity: "saldo", outcome: "por_resolver", reasonCode: "saldo_sin_contrato", workerId: standing.workerId,
          externalId: `per:${personId}`, detail: days, fingerprint: fingerprintOf(days),
        })
      }
      if (standing.workerId && mains.get(standing.workerId) === personId) former.set(standing.workerId, toPersonData(personId, bundle, standing.workerId, false))
      continue
    }
    const data = toPersonData(personId, bundle, standing.workerId, true)
    for (const key of TRANSFER_KEYS) {
      counts[key].current += data.rows[key]
      counts[key].rejected += total[key] - data.rows[key]
    }
    current.push(data)
  }
  const knows = (personId: number) =>
    bundles.has(personId) || unreadablePeople.has(personId) || missingPeople.has(personId) || snapshot.people.unreadable.some((row) => row.id === null)
  return { current, active, former, items, counts, unreadable, uncertain, knows }

  function toPersonData(personId: number, bundle: Bundle, workerId: string, isCurrent: boolean): TalanaPersonData {
    const rejected = bundle.unreadable.map((row) => rejection(ENTITY[row.key], "dato_ilegible", row.externalId, workerId))
    const absences: MappedAbsence[] = []
    const keep = (entity: "vacaciones" | "ausencia", externalId: string, mapped: MappedAbsence | AbsenceProblem) => {
      if (typeof mapped !== "string") return absences.push(mapped)
      unreadable.add(externalId)
      return rejected.push(rejection(entity, mapped, externalId, workerId))
    }
    for (const row of bundle.vacations) keep("vacaciones", `vac:${row.id}`, mapVacation(row))
    const vacations = absences.length
    for (const row of bundle.absences) keep("ausencia", `aus:${row.id}`, mapAbsence(row))
    if (bundle.balances.length > 1) rejected.push(rejection("saldo", "saldo_repetido", `per:${personId}`, workerId))
    const balance = bundle.balances.length === 1 ? bundle.balances[0]! : null

    const active = primaryActiveContract(bundle.contracts.map((contract) => ({ ...contract, listedActive: contract.active })))
    // Hay quien figura como su propia jefatura: es no tener.
    const managerRut = active && active.managerRut !== bundle.person.rut ? active.managerRut : null
    const managers = managerRut ? directory.workerIdsByRut.get(managerRut) ?? [] : []
    return {
      workerId, personId, current: isCurrent,
      values: active && mapPerson(bundle.person, active),
      manager: { workerId: managers.length === 1 ? managers[0]! : null, named: managerRut !== null },
      hiredOn: active?.hiredOn ?? active?.startsOn ?? null,
      contracts: bundle.contracts.map((contract) => {
        const values = mapContract(contract, directory.worksiteIdFor)
        return { externalId: `con:${contract.id}`, values, fingerprint: fingerprintOf(values) }
      }),
      absences, balance,
      // De quien ya no trabaja no pasa nada: sus filas quedan fuera, no rechazadas.
      rejected: isCurrent ? rejected : [],
      rows: {
        ...emptyRows(), personas: 1, contratos: bundle.contracts.length, saldos: balance ? 1 : 0,
        vacaciones: vacations, ausencias: absences.length - vacations,
      },
    }
  }
}
