"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { CaretDown, CheckCircle, NotePencil, Truck, UserPlus } from "@phosphor-icons/react"
import { assignWorkOrderAction, unassignWorkOrderAction, voidWorkOrderAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PdfDownloadButton, usePdfDownload } from "@/components/ui/pdf-download-button"
import { useOperation } from "@/lib/hooks/use-operation"
import { recordOptions } from "@/lib/mantencion/record-options"
import type { MantUnit } from "@/lib/mantencion/types"
import type { MechanicOption } from "./ot-action-dialogs/mechanic-picker"
import type { OtStatus, OtTransition } from "@/lib/mantencion/work-order-states"
import type { WorkOrderRecordForm } from "@/lib/services/mantencion/web-record"
import type { WorkOrderDetail, WorkOrderEntryCatalogs, WorkOrderItemDetail } from "@/lib/services/mantencion/work-orders/types"
import type { WorkOrderAvailablePart } from "@/lib/services/mantencion/parts/types"
import { toast } from "@/lib/toast"
import { reservedUnusedText, type ReservedUnusedNotice } from "../notas-pedido/reserved-unused"
import type { ClosureBlockerItem } from "@/lib/mantencion/parts-notes-closure"
import { EditOtSheet, type OtRequestSnapshot } from "./edit-ot-sheet"
import {
  AssignDialog, EntryDialog, EstimateDialog, FinishDialog, ItemsDialog, ReasonDialog, ReceiptDialog, ReclassifyDialog, type OtBase,
} from "./ot-action-dialogs"
import type { EntryReadings } from "./ot-entry-reading"
import { RECORD_KIND_LABELS } from "./ot-labels"
import { OtRecordSheet, type RecordKind } from "./record/ot-record-sheet"

/**
 * Lo que las acciones necesitan de la OT. Es un subconjunto de `WorkOrderDetail`
 * a propósito: al cliente no viaja el historial ni los datos que sólo se leen.
 */
export interface OtActionsProps {
  workOrderId: string
  folio: string
  version: number
  status: OtStatus
  allowedTransitions: OtTransition[]
  canEditExecution: boolean
  unit: MantUnit
  entry: WorkOrderDetail["entry"]
  estimatedDeliveryDate: string | null
  items: WorkOrderItemDetail[]
  assignedToUserId: string | null
  /** Quien pidió la OT desde la app (MEC-OT-REQ, D26): «Asignar» lo trae elegido. Sin él, el diálogo parte sin elegir. */
  suggestedMechanicId?: string | null
  /** Sólo se carga cuando `assign` está permitida. */
  mechanics: MechanicOption[] | null
  /** Faena actual del equipo: en «Asignar», sus mecánicos van primero. Sin ella, la faena de la OT. */
  equipmentWorksite?: { id: string; name: string }
  /**
   * Faena donde se ejecuta la OT (la de ejecución si la hay, si no la de la OT): «Registrar ingreso» preselecciona su taller
   * propio y avisa si el elegido es de otra faena. Sin ella, la faena de la OT. No confundir con `executionWorksites`, la lista.
   */
  executionWorksite?: { id: string; name: string }
  /** Sólo se carga cuando se puede registrar o corregir el ingreso: talleres externos y propios (con su faena) y conductores. */
  entryCatalogs: WorkOrderEntryCatalogs | null
  /**
   * Las lecturas del equipo, para que «Registrar ingreso» diga la última y valide la que se escribe como la app. Se
   * carga con `entryCatalogs`; `null` si no se pudo cargar (el diálogo igual lee bien el número, sin compararlo).
   */
  entryReadings?: EntryReadings | null
  /** Quien actúa: «Recibió» por defecto al recibir el equipo. */
  actorName: string
  pdfHref: string
  /**
   * El PDF exige `mant:ot:view_worksite|view_all` (la hoja imprimible expone el
   * trabajo enlazado), así que el botón se dibuja sólo para quien puede pedirlo.
   */
  canDownloadPdf: boolean
  /** Tipo de la OT: qué registro se ofrece (reparación → correctiva, mantención → preventiva). */
  repair: boolean
  maintenance: boolean
  /** En taller y sin el registro que exige la salida: «Registrar trabajo» pasa a ser la acción de la etapa. */
  needsLinkedRecord: boolean
  /** Equipo y catálogos del formulario de registro; sólo se carga si quien mira puede registrar (`canRegisterRecord`). */
  recordForm: WorkOrderRecordForm | null
  actorUserId: string
  /** «Editar orden»: estados «Por asignar» y «Asignada», jefatura o quien creó la OT (`detail.canEditRequest`). */
  canEditRequest: boolean
  /** «Corregir tipo de acción»: jefatura, cualquier estado menos anulada, sólo cuando no aplica «Editar orden» (`detail.canReclassify`). */
  canReclassify: boolean
  /** Lo guardado de la solicitud y la clasificación: precarga «Editar orden», «Corregir tipo de acción» y la salida. */
  request: OtRequestSnapshot
  /** Faenas elegibles como «Faena de ejecución»; sólo se cargan si se puede editar o corregir (`null` si no). */
  executionWorksites: Array<{ id: string; name: string }> | null
  /** `ops.mantencion.ot_action_type_required` encendido: marca el tipo de acción como obligatorio. */
  actionTypeRequired: boolean
  /**
   * Repuestos reservados para la OT y sin usar: «Dar conformidad» y «Anular» avisan que pasan a stock libre de la
   * faena. `null` o ausente = nada reservado (o quien mira no ve las notas de pedido).
   */
  reservedUnused?: ReservedUnusedNotice | null
  /**
   * La OT nació de un hallazgo de inspección con una acción correctiva (CAPA) enlazada: «Anular» avisa que esa acción
   * se cancela y el hallazgo vuelve a quedar abierto (OT-1), y «Dar conformidad» avisa que la acredita (UI-OT-4).
   * Presentación; lo hace el servicio al anular o al conformar.
   */
  hasInspectionCapa?: boolean
  /** Salida de taller (ISO): la recepción no puede ser anterior (UI-OT-14). */
  exitAt?: string | null
  /** Recepción del equipo (ISO): la conformidad no puede ser anterior (UI-OT-14). */
  receivedAt?: string | null
  /** Repuestos reservados disponibles: los chips «Disponibles para esta OT» del registro web. */
  availableParts?: WorkOrderAvailablePart[]
  /**
   * Lo que falta para cerrar y quién lo resuelve (F36, `closureBlockerItems`): «Dar conformidad» lo lista y queda deshabilitado
   * mientras falte. Presentación; el servidor vuelve a exigirlo al cerrar.
   */
  closureBlockers?: ClosureBlockerItem[]
  /**
   * Lo que proponen los registros vigentes enlazados para la salida (SIM-OT-5, `summarizeLinkedWork`): descripciones unidas y
   * suma de horas. Precarga «Registrar salida» donde la OT no trae lo guardado de una salida anterior; es editable.
   */
  exitSuggestion?: { workPerformed: string | null; laborHours: number | null } | null
}

// La regla vive en `lib/` para que la app del mecánico ofrezca lo mismo que esta ficha.
export { recordOptions }

/** Cuánto dura el aviso con «Deshacer» tras desasignar: lo justo para alcanzarlo sin volver a abrir la OT. */
const UNDO_TOAST_DURATION = 8000

/** Qué más pasa al anular una OT que nació de un hallazgo de inspección (OT-1). */
export const INSPECTION_CAPA_VOID_NOTICE = "Nació de un hallazgo de inspección: si su acción correctiva (CAPA) sigue en curso, se cancela con este motivo y el hallazgo queda abierto para que Prevención lo derive de nuevo."

type DialogName = "edit" | "reclassify" | "assign" | "entry" | "estimate" | "items" | "finish" | "receive" | "conform" | "reject" | "reopen" | "void" | null

/**
 * Acciones del detalle de la OT. Van en `PageHeader.actions` (regla 5 de
 * AGENTS.md) y SÓLO se dibujan las que `allowedTransitions` permite (el servicio
 * las calcula con permiso, alcance y estado); el servidor vuelve a validar en
 * cada acción, así que esto es presentación, no control de acceso. Cada acción
 * lleva `expectedVersion`: si otra sesión cambió la OT, el diálogo muestra el
 * conflicto y la página se refresca.
 *
 * Es rutina: no pide confirmación. Sólo «Anular» usa `ConfirmDialog` (destructiva);
 * rechazar, reabrir y los cambios de fecha piden un motivo escrito porque quedan
 * en el historial.
 *
 * A la vista quedan la acción de la etapa (ingreso, salida, recepción, conformidad,
 * asignar una OT por asignar), su salida contraria «Rechazar» (SIM-OT-3: recibir o devolver,
 * conformar o devolver, son la misma decisión) y «Descargar PDF». Lo demás va en «Más acciones», como
 * manda UI-TRV-16: con todo a la vista, una OT en taller llegaba a siete botones y
 * apretaba el título en la barra superior. En taller, mientras falta el registro que
 * exige la salida, la acción de la etapa es «Registrar trabajo» y «Registrar salida»
 * queda a su lado.
 */
export function OtActions(props: OtActionsProps) {
  const router = useRouter()
  const [dialog, setDialog] = React.useState<DialogName>(null)
  // Desasignar no tiene diálogo: su error va en un toast (UI-OT-21), no también en la barra.
  const unassignOp = useOperation()
  const undoOp = useOperation()
  const voidOp = useOperation()
  const moreRef = React.useRef<HTMLButtonElement>(null)
  const pdf = usePdfDownload(props.pdfHref)
  const allowed = new Set(props.allowedTransitions)
  const base: OtBase = { workOrderId: props.workOrderId, expectedVersion: props.version }
  const dialogProps = { open: true, onOpenChange: (open: boolean) => { if (!open) setDialog(null) }, base, folio: props.folio }
  const editExecution = props.canEditExecution && props.status === "en_ejecucion"
  const [recordKind, setRecordKind] = React.useState<RecordKind | null>(null)
  const recordForm = props.status === "en_ejecucion" ? props.recordForm : null
  const options = recordForm
    ? recordOptions({ repair: props.repair, maintenance: props.maintenance, hasSchedule: (recordForm.schedule?.intervals.length ?? 0) > 0 })
    : []
  const recordFirst = !!recordForm && props.needsLinkedRecord
  const direct = options.length === 1 && !options[0]?.disabled ? options[0] : null
  // «Más acciones» sólo existe si tiene algo: una OT cerrada de quien sólo puede descargar el PDF no lleva un menú vacío.
  const canAssignFromMenu = allowed.has("assign") && props.status !== "solicitada"
  const showReclassify = !props.canEditRequest && props.canReclassify
  const showCorrectEntry = editExecution && !!props.entry && !!props.entryCatalogs
  const moreRecordOptions = !!recordForm && !recordFirst ? options.filter((option) => !option.disabled) : []
  const pendingItems = props.items.filter((item) => item.done == null).length
  // SIM-OT-13: «Revisar trabajos realizados» (marcar los ítems) es la tarea frecuente del taller: botón a la vista, no ítem del menú.
  // SIM-OT-4: «Solicitud de compra» vive sólo en la tarjeta «Repuestos»; el menú ya no la repite.
  const menuEntries: Array<{ key: string; label: string; onSelect: () => void }> = []
  if (canAssignFromMenu) menuEntries.push({ key: "assign", label: props.assignedToUserId ? "Reasignar" : "Asignar", onSelect: () => setDialog("assign") })
  if (allowed.has("unassign")) menuEntries.push({ key: "unassign", label: "Desasignar", onSelect: unassign })
  if (props.canEditRequest) menuEntries.push({ key: "edit", label: "Editar orden", onSelect: () => setDialog("edit") })
  if (showReclassify) menuEntries.push({ key: "reclassify", label: "Corregir tipo de acción", onSelect: () => setDialog("reclassify") })
  if (editExecution) menuEntries.push({ key: "estimate", label: "Cambiar entrega estimada", onSelect: () => setDialog("estimate") })
  if (showCorrectEntry) menuEntries.push({ key: "entry", label: "Corregir ingreso", onSelect: () => setDialog("entry") })
  for (const option of moreRecordOptions) {
    menuEntries.push({ key: `record-${option.kind}`, label: `Registrar otra ${RECORD_KIND_LABELS[option.kind].toLowerCase()}`, onSelect: () => setRecordKind(option.kind) })
  }
  // En taller la cabecera ya lleva la etapa, la salida y «Revisar trabajos realizados»: con el PDF a la vista el título y la
  // miga se cortaban a 1440 px. Ahí el PDF va al menú, como en el detalle del registro; en los demás estados sigue a la vista.
  const pdfInMenu = props.canDownloadPdf && editExecution
  if (pdfInMenu) menuEntries.push({ key: "pdf", label: pdf.pending ? "Generando PDF…" : "Descargar PDF", onSelect: () => pdf.download() })
  if (allowed.has("reopen")) menuEntries.push({ key: "reopen", label: "Reabrir", onSelect: () => setDialog("reopen") })
  const hasRoutineItems = menuEntries.length > 0
  const voidEntry = allowed.has("void")
    ? { key: "void", label: "Anular", onSelect: () => { voidOp.setMessage(""); setDialog("void") } }
    : null
  const totalEntries = menuEntries.length + (voidEntry ? 1 : 0)
  // Un menú con un solo ítem cuesta un clic sin dar nada a cambio: se muestra como botón.
  const lone = totalEntries === 1 ? (menuEntries[0] ?? voidEntry) : null
  const hasMenu = totalEntries > 1

  /**
   * «Desasignar» con deshacer (crítica 2026-12-01, P13): el aviso ofrece volver a asignar a la misma persona, con la versión
   * que dejó la desasignación. Sin diálogo nuevo: la acción de asignar existente y su misma validación.
   */
  function unassign() {
    const previous = props.assignedToUserId
    unassignOp.run(
      () => unassignWorkOrderAction(base),
      (result) => {
        router.refresh()
        const version = typeof result.data?.version === "number" ? result.data.version : null
        toast.success(`${props.folio} vuelve a «Por asignar»`, {
          duration: UNDO_TOAST_DURATION,
          action: previous && version !== null ? { label: "Deshacer", onClick: () => undoUnassign(previous, version) } : undefined,
        })
      },
      (result) => {
        if (/otra sesi[oó]n/i.test(result.message ?? "")) router.refresh()
        toast.error(result.message ?? "No se pudo desasignar la orden.")
      },
    )
  }

  function undoUnassign(assignedToUserId: string, expectedVersion: number) {
    undoOp.run(
      () => assignWorkOrderAction({ workOrderId: props.workOrderId, expectedVersion, assignedToUserId }),
      () => {
        router.refresh()
        toast.success(`${props.folio} asignada de nuevo`)
      },
      (result) => {
        router.refresh()
        toast.error(result.message ?? "No se pudo volver a asignar la orden.")
      },
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {allowed.has("start") && (
        <Button variant="primary" size="sm" onClick={() => setDialog("entry")}>
          <Truck className="h-4 w-4 shrink-0" aria-hidden /> Registrar ingreso
        </Button>
      )}
      {recordFirst && (direct ? (
        <Button variant="primary" size="sm" onClick={() => setRecordKind(direct.kind)}>
          <NotePencil className="h-4 w-4 shrink-0" aria-hidden /> Registrar trabajo
        </Button>
      ) : (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="primary" size="sm">
              <NotePencil className="h-4 w-4 shrink-0" aria-hidden /> Registrar trabajo
              <CaretDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {options.map((option) => (
              <DropdownMenuItem key={option.kind} disabled={option.disabled} onSelect={() => setRecordKind(option.kind)}>
                {option.disabled ? `${RECORD_KIND_LABELS[option.kind]} · el equipo no tiene pauta` : RECORD_KIND_LABELS[option.kind]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ))}
      {allowed.has("finish") && (
        <Button variant={recordFirst ? "secondary" : "primary"} size="sm" onClick={() => setDialog("finish")}>
          <CheckCircle className="h-4 w-4 shrink-0" weight="bold" aria-hidden /> Registrar salida
        </Button>
      )}
      {allowed.has("receive") && (
        <Button variant="primary" size="sm" onClick={() => setDialog("receive")}>Recibir equipo</Button>
      )}
      {allowed.has("reject_receipt") && (
        <Button variant="secondary" size="sm" onClick={() => setDialog("reject")}>Rechazar</Button>
      )}
      {allowed.has("conform") && (
        <Button variant="primary" size="sm" onClick={() => setDialog("conform")}>
          <CheckCircle className="h-4 w-4 shrink-0" weight="bold" aria-hidden /> Dar conformidad
        </Button>
      )}
      {allowed.has("reject_conformity") && (
        <Button variant="secondary" size="sm" onClick={() => setDialog("reject")}>Rechazar</Button>
      )}

      {allowed.has("assign") && props.status === "solicitada" && (
        <Button variant="primary" size="sm" onClick={() => setDialog("assign")}>
          <UserPlus className="h-4 w-4 shrink-0" aria-hidden /> {props.assignedToUserId ? "Reasignar" : "Asignar"}
        </Button>
      )}

      {props.canDownloadPdf && !pdfInMenu && (
        <PdfDownloadButton href={props.pdfHref} label="Descargar PDF" pendingLabel="Generando…" />
      )}

      {editExecution && (
        <Button variant="secondary" size="sm" onClick={() => setDialog("items")}>Revisar trabajos realizados</Button>
      )}

      {lone && (
        <Button variant={lone.key === "void" ? "ghost-danger" : "secondary"} size="sm" loading={lone.key === "unassign" && unassignOp.pending} onClick={lone.onSelect}>{lone.label}</Button>
      )}

      {/* No modal: los ítems abren diálogos. Un menú modal deja `pointer-events: none`
          en el body justo cuando monta el diálogo, y la página quedaba sin responder. */}
      {hasMenu && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button ref={moreRef} variant="ghost" size="sm" loading={unassignOp.pending}>
              Más acciones
              <CaretDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          {/* Mientras el menú termina su salida sigue montado y escucha los clics fuera: un clic en «Más acciones» lo
              abriría y, en el mismo gesto, ese cierre lo cerraba de nuevo. Lo decide el disparador (mismo arreglo que la ficha). */}
          <DropdownMenuContent
            align="end"
            onPointerDownOutside={(event) => {
              if (event.target instanceof Node && moreRef.current?.contains(event.target)) event.preventDefault()
            }}
          >
            {menuEntries.map((entry) => <DropdownMenuItem key={entry.key} onSelect={entry.onSelect}>{entry.label}</DropdownMenuItem>)}
            {voidEntry && (
              <>
                {hasRoutineItems && <DropdownMenuSeparator />}
                <DropdownMenuItem className="text-[var(--color-danger-ink)]" onSelect={voidEntry.onSelect}>{voidEntry.label}</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {dialog === "edit" && props.canEditRequest && (
        <EditOtSheet
          open
          onOpenChange={(open) => { if (!open) setDialog(null) }}
          workOrderId={props.workOrderId}
          folio={props.folio}
          version={props.version}
          request={props.request}
          executionWorksites={props.executionWorksites ?? []}
          actionTypeRequired={props.actionTypeRequired}
        />
      )}
      {dialog === "reclassify" && !props.canEditRequest && props.canReclassify && (
        <ReclassifyDialog
          {...dialogProps}
          classification={{
            actionType: props.request.actionType,
            specialties: props.request.specialties,
            executionWorksiteId: props.request.executionWorksiteId,
            laborHours: props.request.laborHours,
            hasExit: props.request.hasExit,
            diagnosis: props.request.diagnosis,
            workPerformed: props.request.workPerformed,
            repair: props.request.repair,
            affectedSystems: props.request.affectedSystems,
            canKeepWorking: props.request.canKeepWorking,
            equipment: props.request.equipment,
          }}
          executionWorksites={(props.executionWorksites ?? []).filter((worksite) => worksite.id !== props.request.worksiteId)}
          actionTypeRequired={props.actionTypeRequired}
        />
      )}
      {dialog === "assign" && props.mechanics && (
        <AssignDialog
          {...dialogProps}
          mechanics={props.mechanics}
          currentUserId={props.assignedToUserId}
          suggestedMechanicId={props.suggestedMechanicId}
          worksite={props.equipmentWorksite ?? { id: props.request.worksiteId, name: props.request.worksiteName }}
        />
      )}
      {dialog === "entry" && props.entryCatalogs && (
        <EntryDialog
          {...dialogProps}
          unit={props.unit}
          entry={props.entry}
          catalogs={props.entryCatalogs}
          executionWorksite={props.executionWorksite ?? { id: props.request.worksiteId, name: props.request.worksiteName }}
          correcting={!!props.entry}
          readings={props.entryReadings ?? null}
        />
      )}
      {dialog === "estimate" && <EstimateDialog {...dialogProps} current={props.estimatedDeliveryDate} />}
      {dialog === "items" && <ItemsDialog {...dialogProps} items={props.items} />}
      {dialog === "finish" && (
        <FinishDialog
          {...dialogProps}
          entryAt={props.entry?.entryAt ?? null}
          savedWorkPerformed={props.request.workPerformed}
          savedLaborHours={props.request.laborHours}
          savedDiagnosis={props.request.diagnosis}
          suggestedWorkPerformed={props.exitSuggestion?.workPerformed ?? null}
          suggestedLaborHours={props.exitSuggestion?.laborHours ?? null}
          pendingItems={pendingItems}
          needsLinkedRecord={props.needsLinkedRecord}
        />
      )}
      {dialog === "receive" && <ReceiptDialog {...dialogProps} mode="receive" defaultName={props.actorName} exitAt={props.exitAt ?? null} />}
      {dialog === "conform" && (
        <ReceiptDialog
          {...dialogProps}
          mode="conform"
          defaultName={props.actorName}
          reservedUnused={props.reservedUnused ?? null}
          hasInspectionCapa={!!props.hasInspectionCapa}
          receivedAt={props.receivedAt ?? null}
          blockers={props.closureBlockers ?? []}
        />
      )}
      {dialog === "reject" && <ReasonDialog {...dialogProps} mode="reject" />}
      {dialog === "reopen" && <ReasonDialog {...dialogProps} mode="reopen" />}
      {recordKind && recordForm && (
        <OtRecordSheet
          kind={recordKind}
          workOrderId={props.workOrderId}
          folio={props.folio}
          userId={props.actorUserId}
          userName={props.actorName}
          form={recordForm}
          availableParts={props.availableParts}
          onClose={() => setRecordKind(null)}
        />
      )}

      <ConfirmDialog
        open={dialog === "void"}
        // UI-OT-20: mientras la anulación va en vuelo, Esc o un clic fuera no cierran el diálogo (la orden se anula igual).
        onOpenChange={(open) => { if (!open && !voidOp.pending) setDialog(null) }}
        title={`Anular ${props.folio}`}
        description={`Queda visible como anulada, con su motivo. Si el equipo estaba en taller, vuelve a su estado anterior. No se puede deshacer.${props.hasInspectionCapa ? ` ${INSPECTION_CAPA_VOID_NOTICE}` : ""}${props.reservedUnused ? ` ${reservedUnusedText(props.reservedUnused)}` : ""}`}
        variant="destructive"
        confirmLabel="Anular orden"
        reasonLabel="Motivo de la anulación"
        reasonPlaceholder="Por ejemplo: se pidió para el equipo equivocado."
        loading={voidOp.pending}
        error={voidOp.message}
        onConfirm={(reason) => voidOp.run(
          () => voidWorkOrderAction({ ...base, reason }),
          (result) => { toast.success(result.message ?? "Orden anulada"); setDialog(null); router.refresh() },
          (result) => { if (/otra sesi[oó]n/i.test(result.message ?? "")) router.refresh() },
        )}
      />
    </div>
  )
}
