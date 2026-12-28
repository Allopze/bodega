/** Avisos diarios de RR. HH. Los llama la tarea `rrhh-diario`. */
import { createHash } from "node:crypto"
import { eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { hrContracts, hrPeople, workers } from "@/db/schema"
import { HR_CONTRACT_TYPE_LABELS } from "@/lib/hr/catalog"
import { calendarDaysBetween } from "@/lib/hr/days"
import { createNotifications, notifyManyUser } from "@/lib/services/notification-create"
import { addDaysToPlainDate, formatDate, pluralize, todayInChile } from "@/lib/utils"
import { getHrRecipientIds } from "./actor"
import { getVacationBalances } from "./balances"
import { listContractsEnding } from "./contracts"

/** Plazos de aviso, del más cercano al más lejano. */
const THRESHOLDS = [5, 15, 30] as const
/** Cuántas personas nombra un aviso; el resto se cuenta. */
const MAX_NAMED = 10

/**
 * Un solo aviso con todos los contratos que hoy entran en un plazo. Cuál fue el último queda en cada contrato: un día sin
 * correr no pierde ninguno, y uno con otra fecha de término vuelve a avisar.
 */
async function announceContractEndings(recipients: string[], today: string): Promise<number> {
  const ending = await listContractsEnding({ from: today, to: addDaysToPlainDate(today, THRESHOLDS[2]) })
  if (ending.length === 0 || recipients.length === 0) return ending.length
  const rows = await db.select({ id: hrContracts.id, notice: hrContracts.endingNotice }).from(hrContracts)
    .where(inArray(hrContracts.id, ending.map((contract) => contract.id)))
  const announced = new Map(rows.map((row) => [row.id, row.notice]))
  const due = ending.flatMap((contract) => {
    const daysLeft = calendarDaysBetween(today, contract.endsOn!) - 1
    // El plazo menor que cubre lo que falta: uno que aparece tarde se avisa una sola vez.
    const notice = `${contract.endsOn}:${THRESHOLDS.find((limit) => daysLeft <= limit)}`
    return announced.get(contract.id) === notice ? [] : [{ ...contract, daysLeft, notice }]
  })
  const [first] = due
  if (!first) return ending.length

  const text = due.length === 1 ? {
    title: `Contrato por terminar: ${first.workerName}`,
    body: `Su contrato (${HR_CONTRACT_TYPE_LABELS[first.contractType].toLowerCase()}) termina `
      + `${first.daysLeft === 0 ? "hoy" : `en ${first.daysLeft} ${pluralize(first.daysLeft, "día")}`}, el ${formatDate(first.endsOn!)}.`,
    entityHref: `/rrhh/personas/${first.workerId}`,
  } : {
    title: `${due.length} contratos por terminar`,
    body: due.slice(0, MAX_NAMED).map((contract) => `${contract.workerName}, el ${formatDate(contract.endsOn!)}`).join("; ")
      + (due.length > MAX_NAMED ? `; y ${due.length - MAX_NAMED} más.` : "."),
    entityHref: "/rrhh?ver=por-terminar",
  }
  const content = due.map((contract) => `${contract.id}:${contract.notice}`).sort().join()
  // Lanza si falla: sin avisar, no se anotan. La clave evita repetirlo si lo que falló fue anotarlos.
  await createNotifications(recipients, {
    type: "hr_contract_ending", ...text, dedupeKey: `hr-contract-ending:${createHash("sha256").update(content).digest("hex").slice(0, 32)}`,
  })
  for (const { id, notice } of due) await db.update(hrContracts).set({ endingNotice: notice }).where(eq(hrContracts.id, id))
  return ending.length
}

/** Contratos que terminan en 30, 15 y 5 días y vacaciones acumuladas (art. 70). Repetirla el mismo día no repite avisos. */
export async function runHrDailyAlerts(now: Date = new Date()): Promise<{ contractEndings: number; accumulated: number }> {
  const today = todayInChile(now)
  const recipients = await getHrRecipientIds("rrhh:people:manage")
  const contractEndings = await announceContractEndings(recipients, today)

  const people = await db.select({ workerId: workers.id }).from(hrPeople)
    .innerJoin(workers, eq(workers.id, hrPeople.workerId))
    .where(eq(workers.isActive, true))
  const balances = await getVacationBalances(people.map((person) => person.workerId), { asOf: today })
  const accumulated = [...balances.values()].filter((balance) => balance.known && balance.overTwoPeriods).length
  if (accumulated > 0) {
    await notifyManyUser(recipients, {
      type: "hr_vacation_accumulated",
      title: "Vacaciones acumuladas",
      body: `${accumulated} ${pluralize(accumulated, "persona tiene", "personas tienen")} más de dos períodos de vacaciones sin tomar.`,
      entityHref: "/rrhh?vacaciones=acumuladas",
      dedupeKey: `hr-vacation-accumulated:${today.slice(0, 7)}`,
    })
  }
  return { contractEndings, accumulated }
}
