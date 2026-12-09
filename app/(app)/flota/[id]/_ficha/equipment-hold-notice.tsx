import Link from "next/link"
import type { Session } from "next-auth"
import { Callout } from "@/components/ui/callout"
import { ReleaseHoldDialog } from "@/app/(app)/prevencion/inspecciones/[runId]/_components/release-hold-dialog"
import { can } from "@/lib/auth/can"
import { EQUIPMENT_HOLD_SOURCE_LABEL, getEquipmentHoldView, type EquipmentHoldSource } from "@/lib/services/prevention-equipment-holds"
import { formatDateTime } from "@/lib/utils"

/**
 * «No operar» en la ficha del equipo (CTL-02). El paro lo abre Prevención, por una
 * falla vital en una inspección o por un riesgo grave e inminente, y se libera con
 * firma. Quien mira el equipo desde Flota, Mantención o Combustible tiene que saber
 * que está detenido, y quien tiene permiso puede liberarlo desde aquí.
 *
 * El enlace a la inspección de origen se muestra sólo a quien puede verla
 * (`prevention:inspections:view`). La página de la inspección exige el permiso de nuevo.
 */
export async function VehicleFichaEquipmentHold({ vehicleId, session }: { vehicleId: string; session: Session }) {
  const view = await getEquipmentHoldView(vehicleId)
  if (!view) return null
  const canViewInspection = can(session, "prevention:inspections:view")
  const { hold, vehicleLabel, runId, runCode, openWorkOrders } = view
  const canReview = can(session, "prevention:inspections:review")
  // Revisión T3 (8): un paro por riesgo inminente o manual no tiene inspección de
  // origen; se libera con firma desde aquí. El servidor vuelve a exigir el permiso
  // y las condiciones (OT, quien abrió el paro).
  const canRelease = canReview || can(session, "prevention:inspections:execute")
  const source = EQUIPMENT_HOLD_SOURCE_LABEL[hold.source as EquipmentHoldSource] ?? "Prevención"
  return (
    <Callout tone="danger" role="alert" className="mb-3" title="No operar este equipo">
      <p>
        Detenido desde el {formatDateTime(hold.heldAt)} · {source}. {hold.reason}
      </p>
      {openWorkOrders.length > 0 && (
        <p className="mt-1">
          {openWorkOrders.length === 1 ? "Tiene 1 OT correctiva abierta." : `Tiene ${openWorkOrders.length} OT correctivas abiertas.`}
        </p>
      )}
      {canViewInspection && runId ? (
        <p className="mt-1">
          <Link href={`/prevencion/inspecciones/${encodeURIComponent(runId)}`} className="font-medium underline underline-offset-2">
            Ver inspección {runCode ?? ""}
          </Link>{" "}
          · se libera con firma desde ahí.
        </p>
      ) : (
        <p className="mt-1">Se libera con firma desde aquí o desde la inspección que lo originó.</p>
      )}
      {canRelease && (
        <div className="mt-3">
          <ReleaseHoldDialog
            holdId={hold.id}
            vehicleLabel={vehicleLabel}
            openWorkOrders={openWorkOrders}
            canReview={canReview}
            signerName={session.user.name ?? ""}
          />
        </div>
      )}
    </Callout>
  )
}
