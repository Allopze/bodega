import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { can, requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { listScopedWorksites } from "@/lib/services/ppa"
import {
  getGrdStructureStatus,
  listGrdAgreements,
  listGrdCommittees,
  listGrdMatrices,
  listGrdMeetings,
  suggestGrdSlotNotApplicableReason,
  listGrdMembers,
  listGrdThreats,
  listGrdWorkers,
} from "@/lib/services/prevention-cgrd"
import type { CgrdAccess } from "@/lib/services/prevention-cgrd-access"
import { db } from "@/db"
import { listGrdMeetingSlots, resolveProgramActivationPeriod } from "@/lib/services/prevention-program-slots"
import { resolveProgramSlotYear } from "@/lib/prevention/program-slots-2026"
import { getPdtpOperationalYears } from "@/lib/services/prevention-pdtp"
import { loadProgramSlotCalendar } from "@/lib/services/prevention-program-calendar"
import { DEFAULT_SLOT_CALENDAR_WORDING, parseCalendarMonth, type SlotCalendarWording } from "@/lib/prevention/slot-compliance-calendar"
import { ProgramComplianceSection } from "@/components/prevention/program-compliance-section"
import { CgrdWorkbench } from "./cgrd-workbench"
import { PdtpScheduledActivityPanelServer } from "@/components/prevention/pdtp-scheduled-activity-panel-server"

export const metadata: Metadata = { title: "CGRD" }

/** RIE-31: el vacío dice por qué y qué paso lo resuelve. */
const CGRD_CALENDAR_WORDING: SlotCalendarWording = {
  ...DEFAULT_SLOT_CALENDAR_WORDING,
  noneDue: "Todavía no hay sesiones del comité exigibles: el programa de trabajo no está activado para estas faenas o aún no llega la primera sesión. Activa el programa en Programa de trabajo; después, cada sesión se registra aquí como acta.",
}

const one = (value?: string | string[]) => Array.isArray(value) ? value[0] : value

export default async function CgrdPage({
  searchParams,
}: {
  searchParams: Promise<{ faena?: string | string[]; anio?: string | string[]; mes?: string | string[] }>
}) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:cgrd:view")) redirect("/forbidden")

  const query = await searchParams
  const resolved = resolveWorksiteScope(session)
  const scope: string[] | "all" = resolved.mode === "all" ? "all" : resolved.mode === "some" ? resolved.ids : []
  const access: CgrdAccess = { userId: session.user.id, scope: resolved, permissions: session.user.permissions }

  const worksites = await listScopedWorksites(scope)
  const worksiteId = worksites.some((item) => item.id === one(query.faena)) ? one(query.faena)! : worksites[0]?.id

  const [committees, workerCandidates, structure] = await Promise.all([
    listGrdCommittees(access),
    listGrdWorkers(access),
    worksiteId ? getGrdStructureStatus(worksiteId, access) : Promise.resolve(null),
  ])
  const committee = worksiteId ? committees.find((item) => item.worksiteId === worksiteId && item.status === "active") ?? null : null

  // La matriz GRD cuelga de la **faena**, no del comité: la N°80 le aplica
  // igual a una faena de hasta 25 personas, que tiene coordinador y no comité.
  // Cargarla junto al resto dejaba la matriz inalcanzable desde la UI en esas
  // faenas, aunque el servicio siempre la permitió.
  const matrices = worksiteId ? await listGrdMatrices(access, worksiteId) : []

  // Integrantes, actas y acuerdos sí son del comité: sin comité no existen.
  const [members, meetings, agreements] = committee
    ? await Promise.all([
        listGrdMembers(committee.id, access),
        listGrdMeetings(access, committee.id),
        listGrdAgreements(committee.id, access),
      ])
    : [[], [], []]

  /* Las casillas cuelgan de la FAENA y no del comité, igual que la matriz: la
   * N°81 se espera aunque el comité todavía no esté constituido, y ésa es
   * justamente la brecha que el checklist tiene que mostrar. */
  // PREV-C03.4/C03.7: el año de las casillas viene de ?anio o, si falta, del
  // año operativo (en enero puede seguir siendo el anterior).
  const slotYear = resolveProgramSlotYear(one(query.anio), (await getPdtpOperationalYears()).primary)
  const meetingSlots = worksiteId ? await listGrdMeetingSlots(db, worksiteId, slotYear) : []
  const notApplicableSuggestion = worksiteId
    ? await suggestGrdSlotNotApplicableReason(worksiteId)
    : null
  const activationPeriod = await resolveProgramActivationPeriod(worksiteId || undefined, slotYear)

  // CHART-008: el calendario mide TODAS las faenas del alcance, no sólo la elegida. `?mes=` es el mes
  // que el usuario eligió en él y filtra el checklist de abajo.
  const month = parseCalendarMonth(query.mes)
  const calendar = await loadProgramSlotCalendar("grd", scope, slotYear)
  const viewHref = (view: { faena?: string; mes?: number | null }) => {
    const params = new URLSearchParams()
    if (view.faena) params.set("faena", view.faena)
    params.set("anio", String(slotYear))
    if (view.mes) params.set("mes", String(view.mes))
    return `/prevencion/cgrd?${params.toString()}`
  }

  const latestMatrix = matrices.length > 0
    ? [...matrices].sort((a, b) => b.matrixVersion - a.matrixVersion)[0]!
    : null
  const threats = latestMatrix ? await listGrdThreats(latestMatrix.id, access) : []

  return (
    <CgrdWorkbench
      worksites={worksites}
      selectedWorksiteId={worksiteId ?? null}
      committee={committee}
      structure={structure}
      members={members}
      matrices={matrices}
      latestMatrixThreats={threats}
      meetings={meetings}
      meetingSlots={meetingSlots.map((slot) => ({
        id: slot.id,
        version: slot.version,
        slotKey: slot.slotKey,
        scheduledMonth: slot.scheduledMonth,
        scheduledWeek: slot.scheduledWeek,
        status: slot.status as "pending" | "completed" | "not_completed" | "not_applicable",
        observation: slot.observation,
        notApplicableReason: slot.notApplicableReason,
        fulfilledLabel: slot.meetingId
          ? (meetings.find((meeting) => meeting.id === slot.meetingId)?.code ?? "Acta registrada")
          : null,
      }))}
      slotYear={slotYear}
      selectedMonth={month}
      complianceCalendar={(
        <ProgramComplianceSection
          title={`Sesiones del CGRD ${slotYear}`}
          caption={`Cumplimiento mensual de las actas del CGRD ${slotYear}, por faena`}
          calendar={calendar}
          noun={{ singular: "faena", plural: "faenas" }}
          wording={CGRD_CALENDAR_WORDING}
          hrefFor={(rowId, cellMonth) => viewHref({ faena: rowId, mes: cellMonth })}
          clearHref={viewHref({ faena: worksiteId, mes: null })}
          selected={worksiteId && month ? { rowId: worksiteId, month } : null}
          // «Exportar Excel» de «Ver datos»: permiso propio, no el de ver (decisión 2026-11-16).
          excel={can(session, "prevention:cgrd:export") ? {
            permission: "prevention:cgrd:export",
            notes: [`Actas de ${slotYear} de todas las faenas del alcance de quien exporta, no sólo la faena elegida.`],
          } : undefined}
          className="mt-4"
        />
      )}
      notApplicableSuggestion={notApplicableSuggestion}
      activationPeriod={activationPeriod}
      agreements={agreements}
      workerCandidates={workerCandidates.filter((worker) => worker.worksiteId === worksiteId)}
      canManageCommittee={can(session, "prevention:cgrd:committee:manage")}
      canEditMatrix={can(session, "prevention:cgrd:matrix:edit")}
      canPublishMatrix={can(session, "prevention:cgrd:matrix:publish")}
      canManageMeetings={can(session, "prevention:cgrd:meeting:manage")}
      scheduledPanel={<PdtpScheduledActivityPanelServer connectorKey="cgrd" />}
    />
  )
}
