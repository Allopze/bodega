/** Avisos diarios de RR. HH. Los llama la tarea `rrhh-diario`. */
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { hrPeople, workers } from "@/db/schema"
import { HR_CONTRACT_TYPE_LABELS } from "@/lib/hr/catalog"
import { calendarDaysBetween } from "@/lib/hr/days"
import { notifyManyUser } from "@/lib/services/notification-create"
import { addDaysToPlainDate, formatDate, pluralize, todayInChile } from "@/lib/utils"
import { getHrRecipientIds } from "./actor"
import { getVacationBalances } from "./balances"
import { listContractsEnding } from "./contracts"

/** Plazos de aviso, del más cercano al más lejano. */
const THRESHOLDS = [5, 15, 30] as const

/** Contratos que terminan en 30, 15 y 5 días y vacaciones acumuladas (art. 70). Repetirla el mismo día no repite avisos. */
export async function runHrDailyAlerts(now: Date = new Date()): Promise<{ contractEndings: number; accumulated: number }> {
  const today = todayInChile(now)
  const recipients = await getHrRecipientIds("rrhh:people:manage")

  const ending = await listContractsEnding({ from: today, to: addDaysToPlainDate(today, THRESHOLDS[2]) })
  for (const contract of ending) {
    const daysLeft = calendarDaysBetween(today, contract.endsOn!) - 1
    // El plazo menor que cubre lo que falta: un contrato que aparece tarde recibe un solo aviso y un día saltado no pierde ninguno.
    const threshold = THRESHOLDS.find((limit) => daysLeft <= limit)!
    const when = daysLeft === 0 ? "hoy" : `en ${daysLeft} ${pluralize(daysLeft, "día")}`
    await notifyManyUser(recipients, {
      type: "hr_contract_ending",
      title: `Contrato por terminar: ${contract.workerName}`,
      body: `Su contrato (${HR_CONTRACT_TYPE_LABELS[contract.contractType].toLowerCase()}) termina ${when}, el ${formatDate(contract.endsOn!)}.`,
      entityType: "hr_contract",
      entityId: contract.id,
      entityHref: `/rrhh/personas/${contract.workerId}`,
      // Con la fecha en la clave, un contrato prorrogado vuelve a avisar.
      dedupeKey: `hr-contract-ending:${contract.id}:${contract.endsOn}:${threshold}`,
    })
  }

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
  return { contractEndings: ending.length, accumulated }
}
