"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  acceptPartsNoteAction, holdPartsNoteAction, rejectPartsNoteAction, reopenPartsNoteAction, voidPartsNoteAction,
} from "@/app/(app)/mantencion/notas-pedido/actions"
import { Button } from "@/components/ui/button"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import type { NoteActionKey } from "@/lib/services/mantencion/parts-notes/transitions"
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
    // Rechazar y anular se parecen y no son lo mismo: cada diálogo dice qué hace y remite al otro (crítica de UI, 2026-12-01).
    description: "No se aprueba lo que sigue pendiente: esas líneas quedan rechazadas con tu motivo, que ve quien pidió la nota, y se pueden reabrir. Si la nota se cargó por error, anúlala.",
    label: "Motivo del rechazo",
    destructive: true,
    run: (noteId, reason) => rejectPartsNoteAction({ noteId, reason }),
    success: "Nota rechazada",
  },
  anular: {
    title: (code) => `Anular ${code}`,
    description: "Para una nota cargada por error: queda anulada, con su motivo, y deja de esperar repuestos y de contar como pendiente. No se puede deshacer. Si sólo no apruebas lo pedido, recházala.",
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
 * Acciones de cabecera de la nota en el encabezado de la página (acciones de toda la nota: regla 5 de `app/AGENTS.md`).
 * Muestra sólo las que el servidor dijo que valen para quien mira (`actions`, de `allowedNoteActions`; la página ya quitó «Anular
 * nota» si algo lo impide y lo dice bajo el encabezado, UI-NP-1). «Aceptar y enviar a compra» no pide confirmación ni motivo y
 * deja a la vista el enlace a la solicitud que salió; las demás piden un motivo escrito en un diálogo. El servidor vuelve a
 * validar estado, permiso y alcance en cada una: esto es presentación, no autorización.
 *
 * El encabezado comparte fila con la miga de pan: sólo lleva botones y, tras aceptar, la frase corta de la solicitud. Una oración
 * larga aquí corta la miga («Control op… / Mant… / Notas de pedido»).
 */
export function NoteHeaderActions({ noteId, code, actions }: {
  noteId: string
  code: string
  actions: readonly NoteActionKey[]
}) {
  const router = useRouter()
  const op = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  const [dialog, setDialog] = React.useState<ReasonAction | null>(null)
  const [sent, setSent] = React.useState<SentRequest | null>(null)
  // El botón que abrió el diálogo: al cerrarlo, el foco vuelve ahí (UI-TRV-17).
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  if (actions.length === 0 && !sent) return null
  const spec = dialog ? REASON_ACTIONS[dialog] : null

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {actions.map((key) => key === "aceptar" ? (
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
