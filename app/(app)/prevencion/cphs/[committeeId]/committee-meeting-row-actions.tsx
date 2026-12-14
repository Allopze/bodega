"use client"

import * as React from "react"
import { Prohibit, UserPlus, EnvelopeSimple } from "@phosphor-icons/react"
import { RowActions } from "@/components/ui/row-actions"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { markAgendaSentAction } from "../actions"
import { CancelMeetingDialog } from "./committee-lifecycle-dialogs"
import { AddGuestDialog, MarkMinutesSentButton } from "./committee-maturity-dialogs"
import { CloseMeetingDialog, type MinutesAssignee, type MinutesMember, type MinutesMeeting } from "./committee-minutes-dialog"

interface WorkerOption {
  id: string
  name: string
  position: string | null
}

export interface RowMeeting extends MinutesMeeting {
  status: string
  agendaSentAt: string | null
  sentToManagementAt: string | null
}

/**
 * Acciones de la fila de una sesión (CPHS-3, F56, TB4): UNA acción principal según el estado —«Cerrar acta» en la convocada,
 * «Entregar acta a gerencia» en la cerrada que aún no se entregó— y lo demás en el menú «⋯». Antes eran cuatro botones del
 * mismo peso y quien entra una vez al mes no sabía cuál seguía.
 *
 * Los cuadros del menú viven aquí, fuera de él: un cuadro dentro de un ítem se desmonta cuando el menú se cierra.
 */
export function MeetingRowActions({ meeting, members, eligibleWorkers, assignees, userId }: {
  meeting: RowMeeting
  members: MinutesMember[]
  eligibleWorkers: WorkerOption[]
  assignees: MinutesAssignee[]
  userId?: string | null
}) {
  const [dialog, setDialog] = React.useState<"guest" | "cancel" | null>(null)
  const agenda = useOperation()

  if (meeting.status === "closed") {
    return meeting.sentToManagementAt ? null : <MarkMinutesSentButton meetingId={meeting.id} />
  }
  if (meeting.status !== "scheduled") return null

  function markAgendaSent() {
    agenda.run(
      () => markAgendaSentAction({ meetingId: meeting.id }),
      () => toast.success("Tabla marcada como enviada."),
      (result) => toast.error(result.message ?? "No se pudo marcar la tabla como enviada."),
    )
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <CloseMeetingDialog meeting={meeting} members={members} assignees={assignees} userId={userId} />
      <RowActions
        label={`sesión ${meeting.code}`}
        actions={[
          { label: "Marcar tabla enviada", icon: <EnvelopeSimple size={15} />, hidden: Boolean(meeting.agendaSentAt), disabled: agenda.pending, onSelect: markAgendaSent },
          { label: "Agregar invitado", icon: <UserPlus size={15} />, onSelect: () => setDialog("guest") },
          { label: "Cancelar sesión", icon: <Prohibit size={15} />, tone: "danger", onSelect: () => setDialog("cancel") },
        ]}
      />
      <AddGuestDialog meetingId={meeting.id} eligibleWorkers={eligibleWorkers} open={dialog === "guest"} onOpenChange={(open) => setDialog(open ? "guest" : null)} />
      <CancelMeetingDialog meetingId={meeting.id} code={meeting.code} version={meeting.version} open={dialog === "cancel"} onOpenChange={(open) => setDialog(open ? "cancel" : null)} />
    </div>
  )
}
