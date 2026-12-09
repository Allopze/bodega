import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { DetailItem } from "@/components/ui/detail-item"
import { ExpiryStatus } from "@/components/ui/expiry-status"
import {
  EMPTY_LIFTING_PLAN_VALUES,
  LiftingPlanDialog,
  type LiftingPlanFormValues,
} from "@/components/prevention/lifting-plan-dialog"
import { expiryState } from "@/lib/expiry"
import {
  LIFTING_ACCESSORY_KIND_LABEL,
  LIFTING_ACCESSORY_STATUS_LABEL,
  LIFTING_ACCESSORY_STATUS_VARIANT,
  LIFTING_CERT_WARNING_DAYS,
  LIFTING_CRITICAL_NOTE,
  LIFTING_LEGAL_NOTE,
  liftingAccessoryBlockReason,
  type LiftingAccessoryKind,
  type LiftingAccessoryStatus,
} from "@/lib/prevention/lifting"
import {
  getCraneCertification,
  getLiftingPlanAccessories,
  getLiftingPlanForPermit,
  getLiftingPlanGaps,
  listLiftingAccessoriesForWorksite,
  listLiftingWorkers,
  liftingUtilizationPct,
} from "@/lib/services/prevention-lifting"
import { formatQty, todayInChile } from "@/lib/utils"

/**
 * Sección «Plan de izaje» de la ficha de un permiso de trabajo de categoría
 * `izaje` (Tanda 3, CTL-01). La línea de permisos la monta en la ficha con estas
 * props; el plan lo crea o edita quien tiene `prevention:lifting:manage` en la
 * faena del permiso, mientras el permiso no esté habilitado (`readOnly`).
 *
 * Fuera de la minería el plan de izaje es [MANDANTE]/[BP]: no hay una ley general
 * que lo exija (deber de fondo: art. 184 CT y art. 10 DS 44).
 *
 * Server Component asíncrono: carga su propio plan.
 */
export interface LiftingPlanSectionProps {
  permitId: string
  worksiteId: string | null
  /** `prevention:lifting:manage` en la faena del permiso. */
  canManage: boolean
  /** El permiso ya está habilitado o cerrado: el plan queda en solo lectura. */
  readOnly?: boolean
}

const fmt = (value: number | null | undefined, unit: string) => (value == null ? "Sin dato" : `${formatQty(value)} ${unit}`)

export async function LiftingPlanSection({ permitId, worksiteId, canManage, readOnly = false }: LiftingPlanSectionProps) {
  const today = todayInChile()
  const [plan, gaps] = await Promise.all([getLiftingPlanForPermit(permitId), getLiftingPlanGaps(permitId)])
  const editable = canManage && !readOnly && worksiteId !== null
  const [planAccessories, workers, available, crane] = await Promise.all([
    plan ? getLiftingPlanAccessories(plan.id) : Promise.resolve([]),
    worksiteId ? listLiftingWorkers(worksiteId) : Promise.resolve([]),
    editable && worksiteId ? listLiftingAccessoriesForWorksite(worksiteId) : Promise.resolve([]),
    plan ? getCraneCertification(plan.craneIdentifier) : Promise.resolve(null),
  ])
  const selectedIds = new Set(planAccessories.map((accessory) => accessory.id))
  const workerName = (id: string | null) => (id ? workers.find((worker) => worker.id === id)?.name ?? "Persona fuera de la dotación activa" : "Sin asignar")

  const initial: LiftingPlanFormValues = plan
    ? {
        craneDescription: plan.craneDescription,
        craneIdentifier: plan.craneIdentifier ?? "",
        loadWeightKg: String(plan.loadWeightKg),
        riggingWeightKg: String(plan.riggingWeightKg),
        radiusM: String(plan.radiusM),
        configuration: plan.configuration,
        chartCapacityKg: String(plan.chartCapacityKg),
        maxWindKmh: plan.maxWindKmh == null ? "" : String(plan.maxWindKmh),
        hasAnemometer: plan.hasAnemometer,
        powerLinesNearby: plan.powerLinesNearby,
        powerLineClearanceM: plan.powerLineClearanceM == null ? "" : String(plan.powerLineClearanceM),
        operatorWorkerId: plan.operatorWorkerId ?? "",
        riggerWorkerId: plan.riggerWorkerId ?? "",
        signalerWorkerId: plan.signalerWorkerId ?? "",
        notes: plan.notes ?? "",
      }
    : EMPTY_LIFTING_PLAN_VALUES

  const dialog = editable ? (
    <LiftingPlanDialog
      permitId={permitId}
      hasPlan={Boolean(plan)}
      initial={initial}
      workers={workers}
      accessories={available.map((accessory) => ({
        id: accessory.id,
        label: `${LIFTING_ACCESSORY_KIND_LABEL[accessory.kind as LiftingAccessoryKind] ?? accessory.kind} ${accessory.identifier} · ${formatQty(accessory.workingLoadLimitKg)} kg`,
        blockReason: liftingAccessoryBlockReason(accessory, today),
        selected: selectedIds.has(accessory.id),
      }))}
    />
  ) : null

  if (!plan) {
    return (
      <section aria-label="Plan de izaje" className="space-y-3 text-sm">
        <Callout tone="warning" title="Falta el plan de izaje">
          Sin plan de izaje el permiso no se puede habilitar.{" "}
          {canManage && !readOnly ? "Créalo con el peso, el radio, la tabla de carga, el operador y el rigger." : "Pídelo a quien administra el izaje de la faena."}
        </Callout>
        {dialog}
        <p className="text-xs text-[var(--color-text-muted)]">{LIFTING_LEGAL_NOTE}</p>
      </section>
    )
  }

  const utilization = liftingUtilizationPct(plan)
  const craneExpiry = crane?.hasDocument ? expiryState(crane.expiresOn, today, LIFTING_CERT_WARNING_DAYS) : null

  return (
    <section aria-label="Plan de izaje" className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{plan.craneDescription}</span>
          {plan.craneIdentifier && <span className="font-mono text-xs text-[var(--color-text-muted)]">{plan.craneIdentifier}</span>}
          {utilization !== null && (
            <MetaBadge meta={{ label: `Utilización ${utilization} %`, variant: utilization > 100 ? "danger" : "info" }} className="font-mono tabular-nums" />
          )}
        </p>
        {dialog}
      </div>

      {gaps.length > 0 && (
        <Callout tone="danger" role="alert" title={readOnly ? "Hoy el plan de izaje tiene bloqueos" : "El plan de izaje no permite habilitar el permiso"}>
          <ul className="list-disc pl-5">
            {gaps.map((gap) => <li key={gap}>{gap.charAt(0).toUpperCase() + gap.slice(1)}.</li>)}
          </ul>
        </Callout>
      )}

      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <DetailItem layout="stacked" label="Peso de la carga" value={fmt(plan.loadWeightKg, "kg")} mono />
        <DetailItem layout="stacked" label="Peso de los accesorios" value={fmt(plan.riggingWeightKg, "kg")} mono />
        <DetailItem layout="stacked" label="Capacidad según la tabla" value={fmt(plan.chartCapacityKg, "kg")} mono />
        <DetailItem layout="stacked" label="Radio de trabajo" value={fmt(plan.radiusM, "m")} mono />
        <DetailItem layout="stacked" label="Configuración" value={plan.configuration} />
        <DetailItem layout="stacked" label="Viento máximo" value={plan.maxWindKmh == null ? "Sin límite declarado" : `${formatQty(plan.maxWindKmh)} km/h${plan.hasAnemometer ? " · con anemómetro" : " · sin anemómetro"}`} />
        <DetailItem layout="stacked" label="Líneas eléctricas" value={plan.powerLinesNearby ? `Hay líneas cerca: se respetan ${fmt(plan.powerLineClearanceM, "m")}` : "No hay líneas cerca"} />
        <DetailItem layout="stacked" label="Operador" value={workerName(plan.operatorWorkerId)} />
        <DetailItem layout="stacked" label="Rigger" value={workerName(plan.riggerWorkerId)} />
        <DetailItem layout="stacked" label="Señalero" value={workerName(plan.signalerWorkerId)} />
        {plan.notes && <DetailItem layout="stacked" label="Notas" value={plan.notes} className="sm:col-span-2 lg:col-span-3" />}
      </dl>

      <div className="space-y-1">
        <p className="text-eyebrow text-[var(--color-text-muted)]">Certificación del equipo</p>
        {!plan.craneIdentifier ? (
          <p className="text-[var(--color-text-muted)]">Sin patente o N° interno: no se puede comprobar la certificación del equipo contra la flota. Verifícala a mano.</p>
        ) : !crane ? (
          <p className="text-[var(--color-text-muted)]">«{plan.craneIdentifier}» no calza con ningún equipo activo de la flota: verifica a mano su certificación.</p>
        ) : !crane.hasDocument ? (
          <p className="text-[var(--color-warning-ink)]">{crane.vehicleLabel} no tiene cargado el documento «Certificación de grúa» en su ficha de flota.</p>
        ) : (
          <ExpiryStatus status={craneExpiry!} warningDays={LIFTING_CERT_WARNING_DAYS} subject={`${crane.vehicleLabel} · certificación`} layout="compact" />
        )}
      </div>

      <div className="space-y-1">
        <p className="text-eyebrow text-[var(--color-text-muted)]">Accesorios del plan</p>
        {planAccessories.length === 0 ? (
          <p className="text-[var(--color-text-muted)]">El plan no tiene accesorios asociados.</p>
        ) : (
          <ul className="space-y-1">
            {planAccessories.map((accessory) => {
              const reason = liftingAccessoryBlockReason(accessory, today)
              return (
                <li key={accessory.id} className="flex flex-wrap items-center gap-2">
                  <span>{LIFTING_ACCESSORY_KIND_LABEL[accessory.kind as LiftingAccessoryKind] ?? accessory.kind} <span className="font-mono">{accessory.identifier}</span> · {formatQty(accessory.workingLoadLimitKg)} kg</span>
                  <MetaBadge meta={{ label: LIFTING_ACCESSORY_STATUS_LABEL[accessory.status as LiftingAccessoryStatus] ?? accessory.status, variant: LIFTING_ACCESSORY_STATUS_VARIANT[accessory.status as LiftingAccessoryStatus] ?? "neutral" }} />
                  {reason && <span className="text-xs text-[var(--color-danger-ink)]">Bloquea el permiso: {reason}</span>}
                </li>
              )
            })}
          </ul>
        )}
        <p className="text-xs">
          <Link href="/prevencion/permisos/izaje" className="text-[var(--color-primary-ink)] hover:underline">Ver el catálogo de accesorios de izaje</Link>
        </p>
      </div>

      <p className="text-xs text-[var(--color-text-muted)]">{LIFTING_CRITICAL_NOTE} {LIFTING_LEGAL_NOTE}</p>
    </section>
  )
}
