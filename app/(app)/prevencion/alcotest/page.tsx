import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { listScopedWorksites } from "@/lib/services/ppa"
import {
  listAlcoholTestDispatches,
  listAlcoholTests,
  listAlcotestEquipment,
  listAlcotestWorkers,
  listCurrentRiohsByWorksite,
  listRiohsVersionNumbers,
  summarizeAlcoholTestsByMonth,
} from "@/lib/services/prevention-alcotest"
import { listAlcotestSlotsForCalendar, listAlcotestSlotsForWorksite, resolveAlcotestSlotFacts } from "@/lib/services/prevention-alcotest-slots"
import { resolveProgramActivationPeriod, resolveProgramActivationPeriods } from "@/lib/services/prevention-program-slots"
import { currentPdtpPeriod } from "@/lib/services/pdtp/period"
import { buildSlotCalendar, parseCalendarMonth } from "@/lib/prevention/slot-compliance-calendar"
import { ProgramComplianceSection } from "@/components/prevention/program-compliance-section"
import { resolveProgramSlotYear } from "@/lib/prevention/program-slots-2026"
import { getPdtpOperationalYears } from "@/lib/services/prevention-pdtp"
import { shapeAlcotestTrend } from "@/lib/prevention/alcotest-trend"
import { windowStartDay } from "@/lib/prevention/monthly-series"
import { formatDateTime, todayInChile } from "@/lib/utils"
import { AlcotestTrendSection } from "./alcotest-trend-section"
import { AlcotestWorkbench } from "./alcotest-workbench"
import { buildAlcotestRows } from "./alcotest-rows"
import { PdtpScheduledActivityPanelServer } from "@/components/prevention/pdtp-scheduled-activity-panel-server"

export const metadata: Metadata = { title: "Alcotest" }

/** Cuántos controles recientes lista la pantalla (el workbench también corta en 30). */
const ALCOTEST_RECENT_LIMIT = 30

function one(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : Array.isArray(value) ? value[0]?.trim() : undefined
}

export default async function AlcotestPage({
  searchParams,
}: {
  searchParams: Promise<{ faena?: string | string[]; anio?: string | string[]; mes?: string | string[] }>
}) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:alcotest:view")) redirect("/forbidden")

  const resolved = resolveWorksiteScope(session)
  const scope: string[] | "all" = resolved.mode === "all" ? "all" : resolved.mode === "some" ? resolved.ids : []
  const today = todayInChile()
  const [worksites, tests, trendRows, dispatches, workers, equipment] = await Promise.all([
    listScopedWorksites(scope),
    // La pantalla muestra los 30 últimos: el tope viaja al SQL en vez de traer la tabla entera.
    listAlcoholTests(scope, undefined, { limit: ALCOTEST_RECENT_LIMIT }),
    // CHART-010: la serie mensual sale agregada de la base (sólo conteos), no de las filas de arriba.
    summarizeAlcoholTestsByMonth(scope, { since: windowStartDay(today) }),
    listAlcoholTestDispatches(scope),
    listAlcotestWorkers(scope),
    listAlcotestEquipment(scope),
  ])

  /* Las casillas cuelgan de UNA faena: sin una elegida no hay checklist que
   * mostrar. Se cae a la primera del alcance, igual que CGRD. */
  const query = await searchParams
  const requested = one(query.faena)
  const worksiteId = worksites.some((item) => item.id === requested) ? requested! : worksites[0]?.id
  // PREV-C03.4/C03.7: el año de las casillas viene de ?anio o, si falta, del
  // año operativo (en enero puede seguir siendo el anterior).
  const slotYear = resolveProgramSlotYear(one(query.anio), (await getPdtpOperationalYears()).primary)

  // `?mes=` es el mes que el usuario eligió en el calendario de cumplimiento.
  const month = parseCalendarMonth(query.mes)

  // PRG-09: el RIOHS vigente de cada faena y la versión con que se hizo cada control.
  const [riohsByWorksite, riohsVersions] = await Promise.all([
    listCurrentRiohsByWorksite(worksites.map((item) => item.id)),
    listRiohsVersionNumbers(tests.flatMap((test) => (test.riohsVersionId ? [test.riohsVersionId] : []))),
  ])
  const canRegister = can(session, "prevention:alcotest:register")
  // La lista lleva iniciales e ID corto; el nombre y el valor medido sólo llegan a quien registra.
  const testRows = buildAlcotestRows({ tests, workers, riohsVersions, canSeeIdentity: canRegister })

  const slots = worksiteId
    ? await listAlcotestSlotsForWorksite(scope, worksiteId, slotYear)
    : []
  const facts = await resolveAlcotestSlotFacts(slots)
  const activationPeriod = await resolveProgramActivationPeriod(worksiteId, slotYear)

  // El calendario mide TODAS las faenas del alcance, no sólo la elegida: por eso
  // trae sus propias casillas, en forma mínima y sin evidencia.
  const [calendarSlots, activationByWorksite] = await Promise.all([
    listAlcotestSlotsForCalendar(scope, slotYear),
    resolveProgramActivationPeriods(worksites.map((item) => item.id), slotYear),
  ])
  const calendar = buildSlotCalendar({
    year: slotYear,
    today: currentPdtpPeriod(),
    rows: worksites.map((item) => ({ id: item.id, label: item.name })),
    slots: calendarSlots.map((slot) => ({
      rowId: slot.worksiteId,
      month: slot.scheduledMonth,
      week: slot.scheduledWeek,
      status: slot.status,
      group: slot.kind === "control" ? "Controles" : "Envíos",
    })),
    activationByRow: activationByWorksite,
  })
  const viewHref = (view: { faena?: string; mes?: number | null }) => {
    const params = new URLSearchParams()
    if (view.faena) params.set("faena", view.faena)
    params.set("anio", String(slotYear))
    if (view.mes) params.set("mes", String(view.mes))
    return `/prevencion/alcotest?${params.toString()}`
  }

  const slotRows = slots.map((slot) => ({
    id: slot.id,
    version: slot.version,
    slotKey: slot.slotKey,
    kind: slot.kind as "control" | "envio",
    scheduledMonth: slot.scheduledMonth,
    scheduledWeek: slot.scheduledWeek,
    status: slot.status as "pending" | "completed" | "not_completed" | "not_applicable",
    observation: slot.observation,
    notApplicableReason: slot.notApplicableReason,
    activeEvidenceCount: slot.activeEvidenceCount,
    fulfilledLabel: slot.testId
      ? (() => {
          const test = facts.tests.get(slot.testId)
          return test ? `Control del ${formatDateTime(test.performedAt)} · ${test.result}` : "Control registrado"
        })()
      : slot.dispatchId
        ? (() => {
            const dispatch = facts.dispatches.get(slot.dispatchId!)
            return dispatch ? `Envío del ${formatDateTime(dispatch.sentAt)} a ${dispatch.recipient}` : "Envío registrado"
          })()
        : null,
  }))

  return (
    <AlcotestWorkbench
      worksites={worksites}
      selectedWorksiteId={worksiteId ?? null}
      slotRows={slotRows}
      slotYear={slotYear}
      selectedMonth={month}
      activationPeriod={activationPeriod}
      initialTests={testRows}
      riohsByWorksite={Object.fromEntries(Object.entries(riohsByWorksite).map(([id, riohs]) => [id, riohs?.version ?? null]))}
      canOpenInvestigation={can(session, "prevention:reserved_case:investigate")}
      trend={<AlcotestTrendSection points={shapeAlcotestTrend(trendRows, today)} />}
      initialDispatches={dispatches}
      workers={workers}
      equipment={equipment}
      canRegister={canRegister}
      canDispatch={can(session, "prevention:alcotest:dispatch")}
      complianceCalendar={(
        <ProgramComplianceSection
          title={`Cumplimiento del programa ${slotYear}`}
          caption={`Cumplimiento mensual de controles de alcotest y envíos de registros ${slotYear}, por faena`}
          calendar={calendar}
          noun={{ singular: "faena", plural: "faenas" }}
          hrefFor={(rowId, cellMonth) => viewHref({ faena: rowId, mes: cellMonth })}
          clearHref={viewHref({ faena: worksiteId, mes: null })}
          selected={worksiteId && month ? { rowId: worksiteId, month } : null}
          className="mt-6"
        />
      )}
      scheduledPanel={<PdtpScheduledActivityPanelServer connectorKey="alcotest" />}
    />
  )
}
