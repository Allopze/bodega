"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  acceptPartsNoteAction, holdPartsNoteAction, rejectPartsNoteAction, reopenPartsNoteAction, voidPartsNoteAction,
} from "@/app/(app)/mantencion/notas-pedido/actions"
import { Button } from "@/components/ui/button"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import type { NoteActionKey, VoidBlocker } from "@/lib/services/mantencion/parts-notes/transitions"
import { NoteReasonDialog } from "./note-reason-dialog"
import { isStaleNoteMessage, NOTE_ACTION_LABELS } from "./parts-notes-format"

type ReasonAction = Exclude<NoteActionKey, "aceptar">

/** Aceptar la nota es aprobar su compra (ADR 0001, D30): el botón lo dice, y el enlace a la solicitud que salió se queda a la vista. */
const ACCEPT_LABEL = "Aceptar y enviar a compra"
const REQUEST_LINK = "font-mono font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline"

interface SentRequest { requestId: string; requestCode: string; approved: boolean }

/** La solicitud que devolvió «Aceptar», si salió alguna (el servidor la manda en `data`). */
function sentRequestOf(data: Record<string, unknown> | undefined): SentRequest | null {
  if (typeof data?.requestId !== "string" || typeof data.requestCode !== "string") return null
  return { requestId: data.requestId, requestCode: data.requestCode, approved: data.approved === true }
}

/** Lo que pide el diálogo de cada acción con motivo, y la acción de servidor que llama con el motivo ya recortado. */
const REASON_ACTIONS: Record<ReasonAction, {
  title: (code: string) => string
  description: string
  label: string
  destructive: boolean
  run: (noteId: string, reason: string) => Promise<OperationResult>
  success: string
}> = {
  en_espera: {
    title: (code) => `Poner ${code} en espera`,
    description: "Mientras esté en espera no se resuelven sus líneas. El motivo queda en el historial y se muestra en la nota; con «Aceptar» sigue su curso.",
    label: "Motivo de la espera",
    destructive: false,
    run: (noteId, reason) => holdPartsNoteAction({ noteId, reason }),
    success: "Nota en espera",
  },
  rechazar: {
    title: (code) => `Rechazar ${code}`,
    description: "Se rechazan todas las líneas que siguen pendientes, con este motivo, y quien la pidió lo ve. Después se puede reabrir.",
    label: "Motivo del rechazo",
    destructive: true,
    run: (noteId, reason) => rejectPartsNoteAction({ noteId, reason }),
    success: "Nota rechazada",
  },
  anular: {
    title: (code) => `Anular ${code}`,
    description: "Queda visible como anulada, con su motivo, y deja de esperar repuestos. No se puede deshacer.",
    label: "Motivo de la anulación",
    destructive: true,
    run: (noteId, reason) => voidPartsNoteAction({ noteId, reason }),
    success: "Nota anulada",
  },
  reabrir: {
    title: (code) => `Reabrir ${code}`,
    description: "Las líneas que se rechazaron vuelven a pendiente para resolverlas de nuevo. El motivo queda en el historial.",
    label: "Motivo de la reapertura",
    destructive: false,
    run: (noteId, reason) => reopenPartsNoteAction({ noteId, reason }),
    success: "Nota reabierta",
  },
}

/**
 * Lo que impide anular, dicho antes del enlace (UI-NP-1, opción B): «Anula primero la solicitud» + el folio, o la OT donde se
 * libera. El enlace sólo va si quien mira puede abrir ese destino (M1): si no, el folio queda como texto, igual que `CodeLink`.
 */
function VoidBlockerNote({ blocker, canOpenRequests, canOpenWorkOrder }: { blocker: VoidBlocker; canOpenRequests: boolean; canOpenWorkOrder: boolean }) {
  const canOpen = blocker.target === "solicitud" ? canOpenRequests : blocker.target === "ot" ? canOpenWorkOrder : false
  const href = canOpen ? blocker.href : null
  return (
    <p className="text-sm text-[var(--color-text-muted)]">
      {blocker.text}{" "}
      {href && blocker.linkLabel
        ? <Link href={href} className={REQUEST_LINK}>{blocker.linkLabel}</Link>
        : blocker.linkLabel && <span className="font-mono font-semibold">{blocker.linkLabel}</span>}
    </p>
  )
}

/**
 * Acciones de cabecera de la nota en el encabezado de la página (acciones de toda la nota: regla 5 de `app/AGENTS.md`).
 * Muestra sólo las que el servidor dijo que valen para quien mira (`actions`, de `allowedNoteActions`). «Aceptar y enviar a
 * compra» no pide confirmación ni motivo y deja a la vista el enlace a la solicitud que salió; las demás piden un motivo
 * escrito en un diálogo. Con un impedimento para anular (`voidBlocker`), «Anular nota» no se ofrece: se dice qué falta
 * (UI-NP-1). El servidor vuelve a validar estado, permiso y alcance en cada una: esto es presentación, no autorización.
 */
export function NoteHeaderActions({ noteId, code, actions, voidBlocker = null, canOpenRequests = false, canOpenWorkOrder = false }: {
  noteId: string
  code: string
  actions: readonly NoteActionKey[]
  voidBlocker?: VoidBlocker | null
  /** Quien mira puede abrir las solicitudes y las OT: sólo entonces el impedimento para anular las enlaza (M1). */
  canOpenRequests?: boolean
  canOpenWorkOrder?: boolean
}) {
  const router = useRouter()
  const op = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  const [dialog, setDialog] = React.useState<ReasonAction | null>(null)
  const [sent, setSent] = React.useState<SentRequest | null>(null)
  // El botón que abrió el diálogo: al cerrarlo, el foco vuelve ahí (UI-TRV-17).
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  const shown = voidBlocker ? actions.filter((key) => key !== "anular") : actions
  if (shown.length === 0 && !sent && !voidBlocker) return null
  const spec = dialog ? REASON_ACTIONS[dialog] : null

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {shown.map((key) => key === "aceptar" ? (
          <Button
            key={key}
            size="sm"
            loading={op.pending}
            onClick={() => op.run(
              () => acceptPartsNoteAction({ noteId }),
              (result) => setSent(sentRequestOf(result.data)),
              // Una nota que cambió mientras se veía (ya cerrada, ya anulada): la pantalla se refresca para mostrar lo vigente (M4).
              (result) => { if (isStaleNoteMessage(result.message)) router.refresh() },
            )}
          >
            {ACCEPT_LABEL}
          </Button>
        ) : (
          <Button
            key={key}
            variant="secondary"
            size="sm"
            disabled={op.pending}
            onClick={(event) => { triggerRef.current = event.currentTarget; setDialog(key) }}
          >
            {NOTE_ACTION_LABELS[key]}
          </Button>
        ))}
        {sent && (
          <p className="text-sm text-[var(--color-text-muted)]">
            {sent.approved ? "Quedó en Compras con la solicitud " : "Quedó esperando aprobación en la solicitud "}
            <Link href={`/solicitudes/${sent.requestId}`} className={REQUEST_LINK}>{sent.requestCode}</Link>.
          </p>
        )}
        {voidBlocker && <VoidBlockerNote blocker={voidBlocker} canOpenRequests={canOpenRequests} canOpenWorkOrder={canOpenWorkOrder} />}
      </div>
      {dialog && spec && (
        <NoteReasonDialog
          onOpenChange={(open) => { if (!open) setDialog(null) }}
          title={spec.title(code)}
          description={spec.description}
          label={spec.label}
          submitLabel={NOTE_ACTION_LABELS[dialog]}
          destructive={spec.destructive}
          action={(reason) => spec.run(noteId, reason)}
          successMessage={spec.success}
          returnFocusRef={triggerRef}
        />
      )}
    </>
  )
}
