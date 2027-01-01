import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Info } from "@phosphor-icons/react/dist/ssr"
import { Callout } from "@/components/ui/callout"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { AddEquipmentButton } from "@/components/mantencion/jefatura/equipos/add-equipment-button"
import { MechanicAppInstallDialog } from "@/components/mantencion/jefatura/shared/mechanic-app-install-dialog"
import { EquipmentExportButton } from "@/components/mantencion/jefatura/equipos/equipment-export-button"
import { EquipmentFilters } from "@/components/mantencion/jefatura/equipos/equipment-filters"
import { EquipmentTable, type EquipmentOrderActions } from "@/components/mantencion/jefatura/equipos/equipment-table"
import { can, requireAnyPermission } from "@/lib/auth/can"
import { EQUIPMENT_STATE_LABEL, plural } from "@/lib/mantencion/format"
import { allWorksitesLabel } from "@/lib/auth/worksite-label"
import { equipmentScope, viewerFromSession } from "@/lib/services/mantencion/access"
import {
  NO_SCHEDULE, dueWithinLabel, filterFleet, hasEquipmentListFilters, matchesEquipmentSearch, offersWorkOrderAction, parseEquipmentListFilters, sortFleetByState,
  toEquipmentListRow, type EquipmentListRow, type RawSearchParams,
} from "@/lib/services/mantencion/equipment-list"
import { loadOpenWorkOrdersByVehicle } from "@/lib/services/mantencion/equipment"
import { listAssignableMechanics, listExecutionWorksiteOptions, listWorkOrderEquipmentOptions, listWorksiteMechanics } from "@/lib/services/mantencion/work-orders/query"
import { getOperationalSettings } from "@/lib/services/system-settings"
import type { MantViewer } from "@/lib/services/mantencion/access"
import { loadFleet } from "@/lib/services/mantencion/fleet"
import { todayInChile } from "@/lib/utils"
import { loadDueVehicleIds } from "@/lib/services/mantencion/indicators/pautas"
import { loadTelematicsAlertVehicleIds } from "@/lib/services/mantencion/equipment-telematics"
import { listIncorporationCandidates } from "@/lib/services/mantencion/fleet-incorporation"
import { INCORPORATE_FROM_FLEET_HINT } from "@/components/mantencion/jefatura/equipos/incorporation-copy"

export const metadata: Metadata = { title: "Equipos" }
export const dynamic = "force-dynamic"

/** Los enlaces de acción del aviso: con alto táctil de 44 px en el teléfono (UIUX-236). */
const CALLOUT_LINK = "inline-flex min-h-11 items-center font-semibold underline underline-offset-2 sm:min-h-0"

export default async function EquipmentPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  let session
  try {
    session = await requireAnyPermission(["mant:records:view_worksite", "mant:records:view_all", "mant:equipment:manage"])
  } catch {
    redirect("/forbidden")
  }
  const viewer = viewerFromSession(session)
  const filters = parseEquipmentListFilters(await searchParams)
  // La estimación GPS es un dato de Flota. Sin `flota:view` no se carga ni se
  // ofrece el filtro: un enlace con ?estimacionGps= no debe dejar la lista vacía.
  const canViewFleet = can(session, "flota:view")
  if (!canViewFleet) filters.gpsEstimate = undefined

  // Toda la flota del alcance (con bajas): de ahí salen las opciones de los filtros y los conteos.
  // `?vence=7` (la cifra «Vencen en 7 días» del Panel): el conjunto sale de la misma cuenta de la cifra, que estima la
  // fecha con todas las lecturas y sin GPS. Esta lista lee una lectura por equipo, así que no se recalcula aquí.
  // `?telemetria=alerta` (la celda «Equipos Cat» del Panel): el conjunto sale de la misma regla de las cifras de la celda.
  const [fleet, dueVehicleIds, telematicsAlertVehicleIds] = await Promise.all([
    loadFleet({
      scope: equipmentScope(viewer),
      includeRetired: true,
      readingsPerEquipment: 1,
      includeGpsEstimate: canViewFleet,
    }),
    filters.dueWithinDays !== undefined ? loadDueVehicleIds(viewer, todayInChile(), filters.dueWithinDays) : Promise.resolve(undefined),
    filters.telematicsAlert ? loadTelematicsAlertVehicleIds(equipmentScope(viewer)) : Promise.resolve(undefined),
  ])
  // La búsqueda (`?q=`) es del servidor: el campo va junto a los filtros y el término viaja en la URL.
  const rows = sortFleetByState(filterFleet(fleet, filters, { dueVehicleIds, telematicsAlertVehicleIds })).map(toEquipmentListRow)
    .filter((row) => !filters.q || matchesEquipmentSearch(row, filters.q))
  // «Requiere tu atención (N)»: el mismo criterio de la OT de la fila, contado sin el propio filtro para que la cifra no
  // cambie al pulsarlo, y con los demás filtros puestos para que diga cuántos de los equipos de la vista lo necesitan.
  const attentionCount = filterFleet(fleet, { ...filters, attention: undefined }, { dueVehicleIds, telematicsAlertVehicleIds })
    .map(toEquipmentListRow)
    .filter((row) => offersWorkOrderAction(row) && (!filters.q || matchesEquipmentSearch(row, filters.q)))
    .length
  const withoutSchedule = fleet.filter((row) => !row.retired && row.scheduleId === null).length

  type Choice = { value: string; label: string }
  const unique = (pick: (row: (typeof fleet)[number]) => [string, string]): Choice[] =>
    [...new Map(fleet.map(pick)).entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "es"))
  const options = {
    worksites: unique((row) => [row.worksiteId, row.worksiteName]),
    types: unique((row) => [row.typeId, row.typeName]),
    schedules: unique((row) => (row.scheduleId ? [row.scheduleId, row.scheduleName ?? ""] : ["", ""])).filter((option) => option.value),
  }
  const labelOf = (list: Choice[], value?: string) => list.find((item) => item.value === value)?.label ?? ""
  const filterLabels: Record<string, string> = {}
  if (filters.worksiteId) filterLabels.faena = labelOf(options.worksites, filters.worksiteId)
  if (filters.typeId) filterLabels.tipo = labelOf(options.types, filters.typeId)
  if (filters.scheduleId) filterLabels.pauta = filters.scheduleId === NO_SCHEDULE ? "Sin pauta" : labelOf(options.schedules, filters.scheduleId)
  if (filters.state) filterLabels.estado = EQUIPMENT_STATE_LABEL[filters.state]
  if (filters.gpsEstimate) filterLabels.estimacionGps = filters.gpsEstimate === "vencida" ? "Vencida (estimación GPS)" : "Próxima (estimación GPS)"
  if (filters.inWorkshop) filterLabels.situacion = "En taller"
  if (filters.dueWithinDays !== undefined) filterLabels.preventiva = dueWithinLabel(filters.dueWithinDays)
  if (filters.telematicsAlert) filterLabels["telemetría"] = "Cat con alerta"
  if (filters.attention) filterLabels["vista"] = "Requiere tu atención"
  if (filters.q) filterLabels["búsqueda"] = filters.q

  const canManage = can(session, "mant:equipment:manage")
  // Vehículos de la flota sin ficha de mantención: se incorporan sin volver a escribirlos. Los que tienen un bloqueo
  // (sin código o con patente no válida) no pueden incorporarse hasta arreglarlos en Flota: se cuentan aparte (UI-EQ-5).
  const candidates = canManage ? await listIncorporationCandidates(equipmentScope(viewer)) : []
  const pendingFleet = candidates.filter((item) => !item.blocker).length
  const blockedFleet = candidates.length - pendingFleet
  const withoutReadings = fleet.filter((row) => !row.retired && row.status.state === "sin_lecturas").length
  const showNoSchedule = withoutSchedule > 0 && filters.scheduleId !== NO_SCHEDULE
  // Con la lista vacía, «Incorporar los N vehículos de la flota» ya es el llamado del estado vacío: dos iguales no suman.
  const showPendingFleet = pendingFleet > 0 && !(rows.length === 0 && !hasEquipmentListFilters(filters))
  const showBlockedFleet = blockedFleet > 0
  const showWithoutReadings = withoutReadings > 0 && filters.state !== "sin_lecturas"
  const canExport = can(session, "mant:export")
  // «Crear OT» en la fila de un equipo vencido o próximo (crítica de UI 2026-12-01, P1): el mismo formulario de la
  // ficha, con el equipo elegido. Sólo con permiso de crear; las opciones se cargan una vez para toda la página.
  const orderActions = can(session, "mant:ot:create")
    ? await loadOrderActions(viewer, rows, { canManageOrders: can(session, "mant:ot:manage"), requesterName: session.user.name ?? "" })
    : null
  // La app se reparte por QR. Quien administra los dispositivos lo hace desde «App del mecánico» (ítem del menú, con su
  // propio botón «Instalar app»); la supervisión de faena, que no entra ahí, la reparte desde esta cabecera.
  const canDevices = can(session, "mant:devices:manage")
  const canShareApp = !canDevices && can(session, "mant:records:view_worksite")

  return (
    <PageContainer>
      <PageHeader
        title="Equipos"
        breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Equipos" }]}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {canShareApp && <MechanicAppInstallDialog />}
            {canExport && <EquipmentExportButton rows={rows} includeRetired={filters.includeRetired} filterLabels={filterLabels} />}
            {canManage && <AddEquipmentButton pendingFleet={pendingFleet} />}
          </div>
        )}
      />
      <div className="flex flex-col gap-4">
        {(showNoSchedule || showWithoutReadings || showPendingFleet || showBlockedFleet) && (
          // Una sola tira con lo que falta completar (antes eran dos avisos que empujaban la lista). El ícono sólo va en el aviso informativo.
          <Callout tone={showNoSchedule ? "warning" : "info"} icon={showNoSchedule ? undefined : <Info size={16} />} title="Falta completar">
            <ul className="flex flex-col gap-1">
              {showNoSchedule && (
                <li>
                  {plural(withoutSchedule, "equipo activo no tiene", "equipos activos no tienen")} pauta. El mecánico no podrá registrarles una mantención preventiva.{" "}
                  <Link href={`/mantencion/equipos?pauta=${NO_SCHEDULE}`} className={CALLOUT_LINK}>Ver equipos sin pauta</Link>
                </li>
              )}
              {showWithoutReadings && (
                <li>
                  {plural(withoutReadings, "equipo sin lecturas", "equipos sin lecturas")}. {canManage ? "Falta su lectura inicial: cárgala en su ficha o espera la primera firma." : "Falta la lectura inicial. La carga el administrador de contrato."}{" "}
                  <Link href="/mantencion/equipos?estado=sin_lecturas" className={CALLOUT_LINK}>Ver equipos sin lecturas</Link>
                </li>
              )}
              {/* Las dos líneas de la flota llevan al mismo /incorporar: una sola, con los bloqueados entre paréntesis (SIM-EQ-1). */}
              {showPendingFleet && (
                <li>
                  {plural(pendingFleet, "vehículo de la flota aún no está", "vehículos de la flota aún no están")} en Mantención
                  {showBlockedFleet && ` (${plural(blockedFleet, "necesita", "necesitan")} un arreglo en Flota)`}. {INCORPORATE_FROM_FLEET_HINT}{" "}
                  <Link href="/mantencion/equipos/incorporar" className={CALLOUT_LINK}>Incorporar desde la flota</Link>
                </li>
              )}
              {showBlockedFleet && !showPendingFleet && (
                <li>
                  {plural(blockedFleet, "vehículo necesita", "vehículos necesitan")} arreglo en Flota (código o patente) antes de incorporarse.{" "}
                  <Link href="/mantencion/equipos/incorporar" className={CALLOUT_LINK}>Ver cuáles</Link>
                </li>
              )}
            </ul>
          </Callout>
        )}
        <EquipmentFilters options={options} canViewGps={canViewFleet} attentionCount={attentionCount} allWorksitesLabel={allWorksitesLabel(equipmentScope(viewer) === "all")} />
        <EquipmentTable rows={rows} canManage={canManage} canViewGps={canViewFleet} filtered={hasEquipmentListFilters(filters)} pendingFleet={pendingFleet} orderActions={orderActions} />
      </div>
    </PageContainer>
  )
}

/**
 * Lo que necesita la acción de OT de la fila: el formulario de nueva OT (mismas reglas que la lista de órdenes y la
 * ficha: quien gestiona asigna a cualquier mecánico y, si no es global, parte con el de la faena del equipo) y la OT
 * abierta de cada equipo, para mostrar «Ver OT-XXX» en vez de duplicarla. `createWorkOrder` vuelve a validar permiso
 * y alcance; ocultar el botón no autoriza nada. Sin filas vencidas o próximas no se consulta nada.
 */
async function loadOrderActions(
  viewer: MantViewer,
  rows: readonly EquipmentListRow[],
  { canManageOrders, requesterName }: { canManageOrders: boolean; requesterName: string },
): Promise<EquipmentOrderActions | null> {
  const actionable = rows.filter(offersWorkOrderAction).map((row) => row.id)
  if (actionable.length === 0) return null
  const [equipment, mechanics, worksiteMechanics, worksites, settings, openByVehicle] = await Promise.all([
    // Los equipos a los que se les puede pedir una OT (activos, del alcance): una fila fuera de esta lista no la ofrece.
    listWorkOrderEquipmentOptions(viewer),
    canManageOrders ? listAssignableMechanics() : Promise.resolve(null),
    canManageOrders && viewer.isGlobal ? Promise.resolve(null) : listWorksiteMechanics(viewer),
    listExecutionWorksiteOptions(),
    getOperationalSettings(),
    loadOpenWorkOrdersByVehicle(viewer, actionable),
  ])
  return {
    newOrder: {
      equipment, mechanics, worksiteMechanics, worksites,
      actionTypeRequired: settings.mantencionActionTypeRequired === 1,
      today: todayInChile(),
      defaultRequesterName: requesterName,
    },
    openByVehicle,
  }
}
